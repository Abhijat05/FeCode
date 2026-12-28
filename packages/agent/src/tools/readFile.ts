import * as fs from "fs/promises";
import * as fsSync from "fs";
import * as path from "path";
import * as readline from "readline";
import type { Tool, ToolContext, ToolResult } from "@fecode/models";
import { resolveSafePath } from "./pathUtils.js";
import { isBinaryPath, isBinaryBuffer } from "./binaryUtils.js";
import { isResolvedSecretPath } from "../editing/validator.js";

export interface ReadFileInput {
  path: string;
  startLine?: number;
  endLine?: number;
}

export interface ReadFileOutput {
  path: string;
  content: string;
  startLine: number;
  endLine: number;
  truncated: boolean;
}

export interface ReadFileToolOptions {
  maxBytes?: number;
  maxDefaultLines?: number;
  statFn?: (path: string) => Promise<fsSync.Stats>;
  allowedExternalReadDirs?: string[] | (() => string[]);
}

export class ReadFileTool
  implements Tool<ReadFileInput, ReadFileOutput> {
  public readonly name = "read_file";
  public readonly permissionCategory = "read";
  public readonly description =
    "Read the text contents of a file within the project workspace. Use startLine and endLine to inspect specific sections of large files.";
  public readonly inputSchema = {
    type: "object",
    properties: {
      path: {
        type: "string",
        description:
          "Relative or absolute file path to read within the project workspace."
      },
      startLine: {
        type: "number",
        description:
          "Optional 1-indexed line number to start reading from."
      },
      endLine: {
        type: "number",
        description:
          "Optional 1-indexed line number to end reading at (inclusive)."
      }
    },
    required: ["path"]
  };

  private readonly maxBytes: number;
  private readonly maxDefaultLines: number;
  private readonly statFn: (path: string) => Promise<fsSync.Stats>;
  private readonly allowedExternalReadDirs?: string[] | (() => string[]);

  constructor(options: ReadFileToolOptions = {}) {
    this.maxBytes = options.maxBytes ?? 100 * 1024; // 100 KB default
    this.maxDefaultLines = options.maxDefaultLines ?? 400;
    this.statFn = options.statFn ?? fs.stat;
    this.allowedExternalReadDirs = options.allowedExternalReadDirs;
  }

  async execute(
    input: ReadFileInput,
    context: ToolContext
  ): Promise<ToolResult<ReadFileOutput>> {
    if (!input || !input.path) {
      return {
        success: false,
        error: {
          message: "The 'path' argument is required for read_file.",
          code: "INVALID_ARGUMENT"
        }
      };
    }

    let pathRes = resolveSafePath(context.cwd, input.path);
    if (
      "error" in pathRes &&
      pathRes.error.code === "PATH_OUT_OF_BOUNDS" &&
      path.isAbsolute(input.path)
    ) {
      const externalDirs =
        typeof this.allowedExternalReadDirs === "function"
          ? this.allowedExternalReadDirs()
          : this.allowedExternalReadDirs || [];
      for (const dir of externalDirs) {
        if (!dir) continue;
        const candidateRes = resolveSafePath(dir, input.path);
        if (!("error" in candidateRes) && !isResolvedSecretPath(candidateRes)) {
          pathRes = candidateRes;
          break;
        }
      }
    }
    if ("error" in pathRes) {
      return {
        success: false,
        error: pathRes.error
      };
    }

    const { targetPath, displayPath, canonicalTarget } = pathRes;

    if (isBinaryPath(canonicalTarget ?? targetPath)) {
      return {
        success: false,
        error: {
          message: `Cannot read binary file as source text (${input.path}).`,
          code: "BINARY_FILE"
        }
      };
    }

    try {
      const stats = await this.statFn(targetPath);
      if (!stats.isFile()) {
        const typeStr = stats.isDirectory()
          ? "directory"
          : stats.isFIFO?.()
            ? "FIFO pipe"
            : stats.isSocket?.()
              ? "socket"
              : stats.isCharacterDevice?.() || stats.isBlockDevice?.()
                ? "device"
                : "special file";
        return {
          success: false,
          error: {
            message: `Path is a ${typeStr}, not a regular file: ${input.path}`,
            code: "NOT_A_FILE"
          }
        };
      }

      const openFlags =
        process.platform === "win32"
          ? fsSync.constants.O_RDONLY
          : fsSync.constants.O_RDONLY | (fsSync.constants.O_NONBLOCK || 0);

      const handle = await fs.open(targetPath, openFlags);
      try {
        const fstats = await handle.stat();
        if (!fstats.isFile()) {
          const typeStr = fstats.isDirectory()
            ? "directory"
            : fstats.isFIFO?.()
              ? "FIFO pipe"
              : fstats.isSocket?.()
                ? "socket"
                : fstats.isCharacterDevice?.() || fstats.isBlockDevice?.()
                  ? "device"
                  : "special file";
          return {
            success: false,
            error: {
              message: `Path is a ${typeStr}, not a regular file: ${input.path}`,
              code: "NOT_A_FILE"
            }
          };
        }

        const sampleSize = Math.min(fstats.size, 4096);
        const sampleBuf = Buffer.alloc(sampleSize);
        if (sampleSize > 0) {
          const { bytesRead } = await handle.read(sampleBuf, 0, sampleSize, 0);
          if (isBinaryBuffer(sampleBuf.subarray(0, bytesRead))) {
            return {
              success: false,
              error: {
                message: `Cannot read binary file as source text (${input.path}).`,
                code: "BINARY_FILE"
              }
            };
          }
        }

        const hasLineRange =
          typeof input.startLine === "number" || typeof input.endLine === "number";

        if (hasLineRange) {
          const reqStart = Math.max(1, input.startLine ?? 1);
          const reqEnd =
            input.endLine !== undefined
              ? Math.max(reqStart, input.endLine)
              : reqStart + this.maxDefaultLines - 1;

          const fileStream = handle.createReadStream({
            encoding: "utf-8"
          });
          fileStream.on("error", () => {
            // Suppress unhandled stream error to prevent process crash
          });
          const rl = readline.createInterface({
            input: fileStream,
            crlfDelay: Infinity
          });

          const collected: string[] = [];
          let currentLine = 0;
          let bytesCollected = 0;
          let byteTruncated = false;

          try {
            for await (const line of rl) {
              if (context.signal?.aborted) {
                rl.close();
                fileStream.destroy();
                throw new Error("Read file aborted");
              }
              currentLine++;
              if (currentLine >= reqStart && currentLine <= reqEnd) {
                const lineBytes = Buffer.byteLength(line, "utf-8") + 1;
                if (bytesCollected + lineBytes > this.maxBytes && collected.length > 0) {
                  byteTruncated = true;
                  break;
                }
                collected.push(line);
                bytesCollected += lineBytes;
              }
              if (currentLine >= reqEnd) {
                break;
              }
            }
          } finally {
            rl.close();
            fileStream.destroy();
          }

          const content = collected.join("\n");
          const startLine = reqStart;
          const endLine =
            collected.length > 0 ? reqStart + collected.length - 1 : reqStart;
          const truncated =
            byteTruncated ||
            (input.endLine !== undefined && currentLine >= reqEnd) ||
            (input.startLine !== undefined && reqStart > 1);

          return {
            success: true,
            output: {
              path: displayPath,
              content,
              startLine,
              endLine,
              truncated
            }
          };
        }

        // No line range requested: read up to maxBytes and clamp to maxDefaultLines
        const bytesToRead = Math.min(fstats.size, this.maxBytes);
        const isByteTruncated = fstats.size > this.maxBytes;
        const contentBuf = Buffer.alloc(bytesToRead);

        if (bytesToRead > 0) {
          await handle.read(contentBuf, 0, bytesToRead, 0);
        }

        const rawContent = contentBuf.toString("utf-8");
        const lines = rawContent.split(/\r?\n/);
        const totalLines = lines.length;

        let content = rawContent;
        let startLine = 1;
        let endLine = totalLines > 0 ? totalLines : 1;
        let truncated = isByteTruncated;

        if (totalLines > this.maxDefaultLines) {
          const sliced = lines.slice(0, this.maxDefaultLines);
          const notice = `\n\n... [File has ${totalLines} lines. Showing lines 1-${this.maxDefaultLines}. To view other sections, specify startLine and endLine (e.g. { path: "${input.path}", startLine: ${this.maxDefaultLines + 1}, endLine: ${Math.min(totalLines, this.maxDefaultLines * 2)} }) or use search_files.]`;
          content = sliced.join("\n") + notice;
          startLine = 1;
          endLine = this.maxDefaultLines;
          truncated = true;
        }

        return {
          success: true,
          output: {
            path: displayPath,
            content,
            startLine,
            endLine,
            truncated
          }
        };
      } finally {
        await handle.close();
      }
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;

      if (error.code === "ENOENT") {
        return {
          success: false,
          error: {
            message: `File does not exist: ${input.path}`,
            code: "NOT_FOUND"
          }
        };
      }

      if (error.code === "EACCES" || error.code === "EPERM") {
        return {
          success: false,
          error: {
            message: `Permission denied reading file: ${input.path}`,
            code: "PERMISSION_DENIED"
          }
        };
      }

      return {
        success: false,
        error: {
          message: `Failed to read file: ${error.message}`,
          code: error.code || "FILESYSTEM_ERROR"
        }
      };
    }
  }
}
