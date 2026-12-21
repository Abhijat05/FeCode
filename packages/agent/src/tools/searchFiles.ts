import * as fs from "fs/promises";
import * as fsSync from "fs";
import * as path from "path";
import * as readline from "readline";
import type { Tool, ToolContext, ToolResult } from "@fecode/models";
import { isSubpath, resolveCanonicalPath, resolveSafePath } from "./pathUtils.js";
import { isResolvedSecretPath } from "../editing/validator.js";
import {
  isIgnoredDirectory,
  isIgnoredFile,
  loadGitignore,
  type GitignoreMatcher
} from "./ignoreUtils.js";
import { isBinaryPath, isBinaryBuffer } from "./binaryUtils.js";

export interface SearchFilesInput {
  query: string;
  path?: string;
  maxResults?: number;
}

export interface SearchMatch {
  path: string;
  line: number;
  column: number;
  text: string;
}

export interface SearchFilesOutput {
  query: string;
  matches: SearchMatch[];
  truncated: boolean;
  totalMatches?: number;
}

export interface SearchFilesToolOptions {
  maxResults?: number;
  maxDepth?: number;
  maxFileSize?: number;
}

export class SearchFilesTool
  implements Tool<SearchFilesInput, SearchFilesOutput> {
  public readonly name = "search_files";
  public readonly permissionCategory = "read";
  public readonly description =
    "Search text or code matches recursively in the project workspace.";
  public readonly inputSchema = {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Text query string to search for in files."
      },
      path: {
        type: "string",
        description:
          "Relative or absolute directory path to search within. Defaults to project root if omitted."
      },
      maxResults: {
        type: "number",
        description: "Maximum number of matching lines to return. Defaults to 100."
      }
    },
    required: ["query"]
  };

  private readonly defaultMaxResults: number;
  public readonly maxDepth: number;
  public readonly maxFileSize: number;

  constructor(options: SearchFilesToolOptions = {}) {
    this.defaultMaxResults = options.maxResults ?? 100;
    this.maxDepth = options.maxDepth ?? 20;
    this.maxFileSize = options.maxFileSize ?? 2 * 1024 * 1024; // 2 MB default
  }

  async execute(
    input: SearchFilesInput,
    context: ToolContext
  ): Promise<ToolResult<SearchFilesOutput>> {
    if (!input || typeof input.query !== "string" || !input.query.trim()) {
      return {
        success: false,
        error: {
          message: "The 'query' argument is required and cannot be empty.",
          code: "INVALID_ARGUMENT"
        }
      };
    }

    const queryStr = input.query.trim();
    const queryLower = queryStr.toLowerCase();
    const maxResults = input.maxResults ?? this.defaultMaxResults;
    const maxCollect = Math.max(maxResults * 10, 1000);

    const pathRes = resolveSafePath(context.cwd, input.path);
    if ("error" in pathRes) {
      return {
        success: false,
        error: pathRes.error
      };
    }

    const { rootDir, targetPath, displayPath, canonicalRoot, canonicalTarget } = pathRes;
    const effectiveCanonicalRoot = canonicalRoot ?? rootDir;

    try {
      const stats = await fs.stat(targetPath);
      const allMatches: SearchMatch[] = [];

      const gitignoreMatcher = await loadGitignore(rootDir);

      if (stats.isFile()) {
        if (isResolvedSecretPath(pathRes)) {
          return {
            success: false,
            error: {
              message: `Searching secret files is prohibited (${displayPath}).`,
              code: "SECRET_FILE"
            }
          };
        }

        const targetBase = path.basename(canonicalTarget ?? targetPath);
        if (
          !isIgnoredFile(targetBase) &&
          !gitignoreMatcher?.isIgnored(displayPath, false) &&
          !isBinaryPath(targetBase)
        ) {
          await this.searchFile(
            targetPath,
            displayPath,
            queryLower,
            allMatches,
            context.signal,
            maxCollect
          );
        }
      } else if (stats.isDirectory()) {
        await this.searchDirectory(
          targetPath,
          rootDir,
          effectiveCanonicalRoot,
          queryLower,
          allMatches,
          context.signal,
          maxCollect,
          gitignoreMatcher
        );
      } else {
        return {
          success: false,
          error: {
            message: `Specified path is neither a file nor a directory: ${input.path || "."}`,
            code: "INVALID_PATH"
          }
        };
      }

      // Sort deterministically: path -> line -> column
      allMatches.sort((a, b) => {
        const pathCmp = a.path.localeCompare(b.path);
        if (pathCmp !== 0) return pathCmp;
        if (a.line !== b.line) return a.line - b.line;
        return a.column - b.column;
      });

      const truncated = allMatches.length > maxResults;
      const matches = truncated ? allMatches.slice(0, maxResults) : allMatches;

      return {
        success: true,
        output: {
          query: queryStr,
          matches,
          truncated,
          totalMatches: truncated ? allMatches.length : undefined
        }
      };
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;

      if (error.code === "ENOENT") {
        return {
          success: false,
          error: {
            message: `Path does not exist: ${input.path || "."}`,
            code: "NOT_FOUND"
          }
        };
      }

      if (error.code === "EACCES" || error.code === "EPERM") {
        return {
          success: false,
          error: {
            message: `Permission denied accessing path: ${input.path || "."}`,
            code: "PERMISSION_DENIED"
          }
        };
      }

      return {
        success: false,
        error: {
          message: `Failed to search files: ${error.message}`,
          code: error.code || "FILESYSTEM_ERROR"
        }
      };
    }
  }

  private async searchDirectory(
    startDirPath: string,
    rootDir: string,
    canonicalRoot: string,
    queryLower: string,
    matches: SearchMatch[],
    signal: AbortSignal,
    maxCollect: number,
    gitignoreMatcher?: GitignoreMatcher | null
  ): Promise<void> {
    const queue: Array<{ dirPath: string; depth: number }> = [
      { dirPath: startDirPath, depth: 0 }
    ];
    const visitedCanonicalDirs = new Set<string>();

    while (queue.length > 0) {
      if (signal.aborted || matches.length >= maxCollect) return;

      const current = queue.shift()!;

      let canonicalPath: string;
      try {
        canonicalPath = resolveCanonicalPath(current.dirPath);
      } catch {
        continue;
      }

      if (!isSubpath(canonicalRoot, canonicalPath)) {
        continue;
      }

      if (visitedCanonicalDirs.has(canonicalPath)) {
        continue;
      }
      visitedCanonicalDirs.add(canonicalPath);

      let entries: fsSync.Dirent[];
      try {
        entries = await fs.readdir(current.dirPath, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (signal.aborted || matches.length >= maxCollect) return;

        const fullPath = path.join(current.dirPath, entry.name);
        const relPath = path.relative(rootDir, fullPath);

        if (entry.isDirectory()) {
          if (
            isIgnoredDirectory(entry.name) ||
            gitignoreMatcher?.isIgnored(relPath, true)
          ) {
            continue;
          }

          if (current.depth < this.maxDepth) {
            queue.push({ dirPath: fullPath, depth: current.depth + 1 });
          }
        } else if (entry.isFile()) {
          if (
            isIgnoredFile(entry.name) ||
            gitignoreMatcher?.isIgnored(relPath, false)
          ) {
            continue;
          }
          if (isBinaryPath(entry.name)) {
            continue;
          }

          await this.searchFile(
            fullPath,
            relPath,
            queryLower,
            matches,
            signal,
            maxCollect
          );
        }
      }
    }
  }

  private async searchFile(
    filePath: string,
    displayPath: string,
    queryLower: string,
    matches: SearchMatch[],
    signal: AbortSignal,
    maxCollect: number
  ): Promise<void> {
    if (signal.aborted || matches.length >= maxCollect) return;

    let handle: fs.FileHandle | null = null;
    let rl: readline.Interface | null = null;
    let fileStream: fsSync.ReadStream | null = null;
    try {
      const openFlags =
        process.platform === "win32"
          ? fsSync.constants.O_RDONLY
          : fsSync.constants.O_RDONLY | (fsSync.constants.O_NONBLOCK || 0);
      handle = await fs.open(filePath, openFlags);
      const stats = await handle.stat();
      if (!stats.isFile() || stats.size > this.maxFileSize) {
        return;
      }

      const sampleBuf = Buffer.alloc(4096);
      const { bytesRead } = await handle.read(sampleBuf, 0, 4096, 0);
      if (bytesRead > 0 && isBinaryBuffer(sampleBuf.subarray(0, bytesRead))) {
        return;
      }

      fileStream = handle.createReadStream({
        start: 0,
        encoding: "utf-8",
        autoClose: false
      });
      fileStream.on("error", () => {
        // Suppress unhandled stream error if file unlinked or modified mid-read
      });

      rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
      });

      let lineNum = 0;
      for await (const line of rl) {
        if (signal.aborted || matches.length >= maxCollect) {
          rl.close();
          fileStream.destroy();
          return;
        }

        lineNum++;
        const lineLower = line.toLowerCase();
        let startIndex = 0;

        while (startIndex < lineLower.length) {
          if (matches.length >= maxCollect) {
            rl.close();
            fileStream.destroy();
            return;
          }

          const matchIndex = lineLower.indexOf(queryLower, startIndex);
          if (matchIndex === -1) break;

          matches.push({
            path: displayPath,
            line: lineNum,
            column: matchIndex + 1,
            text: line.trim()
          });

          // Move index past this match
          startIndex = matchIndex + queryLower.length;
        }
      }
    } catch {
      // Ignore unreadable individual files
    } finally {
      rl?.close();
      fileStream?.destroy();
      await handle?.close().catch(() => {});
    }
  }
}
