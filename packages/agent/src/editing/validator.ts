import * as fs from "fs/promises";
import * as path from "path";
import type { SafeEditOptions, ValidatedEdit } from "./types.js";
import { resolveSafePath } from "../tools/pathUtils.js";
import { createUnifiedDiff } from "../tools/diffUtils.js";
import { createContentHash } from "./hashUtils.js";

function countOccurrences(str: string, searchStr: string): number {
  if (!searchStr) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = str.indexOf(searchStr, pos)) !== -1) {
    count++;
    pos += searchStr.length;
  }
  return count;
}

function isSecretBasename(basename: string): boolean {
  // Template and example env files are non-sensitive and permitted
  if (
    basename === ".env.example" ||
    basename === ".env.sample" ||
    basename === ".env.template" ||
    basename === ".env.dist" ||
    basename === ".env.schema"
  ) {
    return false;
  }

  if (
    basename.startsWith(".env") ||
    basename.endsWith(".pem") ||
    basename.endsWith(".key") ||
    basename.endsWith(".pfx") ||
    basename.endsWith(".p12") ||
    basename.endsWith(".kdbx") ||
    basename === "id_rsa" ||
    basename === "id_dsa" ||
    basename === "id_ed25519" ||
    basename === "credentials" ||
    basename === "secrets.json" ||
    basename === ".npmrc" ||
    basename === ".netrc"
  ) {
    return true;
  }
  return false;
}

function stripTrailingDotsAndSpaces(value: string): string {
  let end = value.length;
  while (end > 0) {
    const ch = value.charCodeAt(end - 1);
    if (ch !== 0x2e /* . */ && ch !== 0x20 /* space */) {
      break;
    }
    end--;
  }
  return end === value.length ? value : value.slice(0, end);
}

export function isSecretFile(filePath: string): boolean {
  const rawBasename = path.basename(filePath).toLowerCase();
  // Strip Windows trailing dots/spaces which normalize to the underlying file at open time
  const normalizedBasename = stripTrailingDotsAndSpaces(rawBasename);
  if (isSecretBasename(rawBasename)) {
    return true;
  }
  if (normalizedBasename && normalizedBasename !== rawBasename) {
    return isSecretBasename(normalizedBasename);
  }
  return false;
}

export function isResolvedSecretPath(pathInfo: {
  displayPath: string;
  targetPath: string;
  canonicalTarget?: string;
}): boolean {
  return (
    isSecretFile(pathInfo.displayPath) ||
    isSecretFile(pathInfo.targetPath) ||
    (pathInfo.canonicalTarget ? isSecretFile(pathInfo.canonicalTarget) : false)
  );
}

export function getSecretReadApprovalReason(
  toolName: string,
  args: unknown,
  cwd: string
): string | null {
  if (toolName === "execute_command") {
    const rawCmd =
      args && typeof args === "object" && !Array.isArray(args)
        ? (args as { command?: unknown }).command
        : undefined;
    if (typeof rawCmd !== "string" || !rawCmd.trim()) {
      return null;
    }
    const tokens = rawCmd
      .split(/\s+/)
      .map((t) => t.replace(/^['"]|['"]$/g, "").trim())
      .filter(Boolean);
    for (const token of tokens) {
      if (isSecretFile(token)) {
        return `Command referencing protected secret file '${path.basename(token)}' requires explicit user approval.`;
      }
      const pathRes = resolveSafePath(cwd, token);
      if (!("error" in pathRes) && isResolvedSecretPath(pathRes)) {
        return `Command referencing protected secret file '${pathRes.displayPath}' requires explicit user approval.`;
      }
    }
    return null;
  }

  if (toolName !== "read_file" && toolName !== "search_files") {
    return null;
  }
  const rawPath =
    args && typeof args === "object" && !Array.isArray(args)
      ? (args as { path?: unknown }).path
      : undefined;
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    return null;
  }
  if (isSecretFile(rawPath)) {
    return `Accessing protected secret file '${path.basename(rawPath)}' via ${toolName} requires explicit user approval.`;
  }
  const pathRes = resolveSafePath(cwd, rawPath);
  if ("error" in pathRes) {
    return null;
  }
  if (isResolvedSecretPath(pathRes)) {
    return `Accessing protected secret file '${pathRes.displayPath}' via ${toolName} requires explicit user approval.`;
  }
  return null;
}

export class SafeEditValidator {
  public async validateEdit(
    filePath: string,
    oldText: string,
    newText: string,
    cwd: string,
    options: SafeEditOptions = {}
  ): Promise<ValidatedEdit> {
    if (options.signal?.aborted) {
      return {
        path: filePath,
        targetPath: "",
        displayPath: filePath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: "Operation was cancelled.",
          code: "CANCELLED"
        }
      };
    }

    const pathRes = resolveSafePath(cwd, filePath);
    if ("error" in pathRes) {
      return {
        path: filePath,
        targetPath: "",
        displayPath: filePath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: pathRes.error.message,
          code: "PATH_OUT_OF_BOUNDS"
        }
      };
    }

    const { targetPath, displayPath } = pathRes;

    if (isResolvedSecretPath(pathRes)) {
      return {
        path: filePath,
        targetPath,
        displayPath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: `Editing secret files is prohibited (${displayPath}).`,
          code: "SECRET_FILE"
        }
      };
    }

    try {
      const stats = await fs.stat(targetPath);
      if (stats.nlink > 1) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent: "",
          proposedContent: "",
          diff: "",
          contentHash: "",
          valid: false,
          error: {
            message: `Editing hard-linked files is prohibited (${displayPath}).`,
            code: "HARDLINK_PROHIBITED"
          }
        };
      }
      if (!stats.isFile()) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent: "",
          proposedContent: "",
          diff: "",
          contentHash: "",
          valid: false,
          error: {
            message: stats.isDirectory()
              ? `Target path is a directory: ${displayPath}`
              : `Target path is not a regular file: ${displayPath}`,
            code: "EDIT_INVALID"
          }
        };
      }

      const originalContent = await fs.readFile(targetPath, "utf-8");
      const currentHash = createContentHash(originalContent);

      if (options.expectedHash && currentHash !== options.expectedHash) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent,
          proposedContent: "",
          diff: "",
          contentHash: currentHash,
          valid: false,
          error: {
            message: `File content has changed since context was selected (${displayPath}). Expected hash: ${options.expectedHash.substring(0, 8)}, current hash: ${currentHash.substring(0, 8)}.`,
            code: "EDIT_CONFLICT"
          }
        };
      }

      const matchCount = countOccurrences(originalContent, oldText);
      if (matchCount === 0) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent,
          proposedContent: "",
          diff: "",
          contentHash: currentHash,
          valid: false,
          error: {
            message: `Could not find exact match for oldText in ${displayPath}. Ensure oldText matches target content exactly.`,
            code: "EDIT_INVALID"
          }
        };
      }

      if (matchCount > 1) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent,
          proposedContent: "",
          diff: "",
          contentHash: currentHash,
          valid: false,
          error: {
            message: `Found multiple (${matchCount}) occurrences of oldText in ${displayPath}. Specify more surrounding context to uniquely identify the edit.`,
            code: "EDIT_INVALID"
          }
        };
      }

      const proposedContent = originalContent.replace(oldText, () => newText);
      const diff = createUnifiedDiff(displayPath, originalContent, proposedContent);

      return {
        path: filePath,
        targetPath,
        displayPath,
        originalContent,
        proposedContent,
        diff,
        contentHash: currentHash,
        valid: true
      };
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;
      return {
        path: filePath,
        targetPath,
        displayPath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: error.message || "Failed to inspect target file.",
          code: "EDIT_INVALID"
        }
      };
    }
  }

  public async validateWrite(
    filePath: string,
    content: string,
    cwd: string,
    options: SafeEditOptions = {}
  ): Promise<ValidatedEdit> {
    if (options.signal?.aborted) {
      return {
        path: filePath,
        targetPath: "",
        displayPath: filePath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: "Operation was cancelled.",
          code: "CANCELLED"
        }
      };
    }

    const pathRes = resolveSafePath(cwd, filePath);
    if ("error" in pathRes) {
      return {
        path: filePath,
        targetPath: "",
        displayPath: filePath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: pathRes.error.message,
          code: "PATH_OUT_OF_BOUNDS"
        }
      };
    }

    const { targetPath, displayPath } = pathRes;

    if (isResolvedSecretPath(pathRes)) {
      return {
        path: filePath,
        targetPath,
        displayPath,
        originalContent: "",
        proposedContent: "",
        diff: "",
        contentHash: "",
        valid: false,
        error: {
          message: `Writing to secret files is prohibited (${displayPath}).`,
          code: "SECRET_FILE"
        }
      };
    }

    let originalContent = "";
    let fileExists = false;

    try {
      const stats = await fs.stat(targetPath);
      if (stats.nlink > 1) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent: "",
          proposedContent: "",
          diff: "",
          contentHash: "",
          valid: false,
          error: {
            message: `Writing to hard-linked files is prohibited (${displayPath}).`,
            code: "HARDLINK_PROHIBITED"
          }
        };
      }
      if (!stats.isFile()) {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent: "",
          proposedContent: "",
          diff: "",
          contentHash: "",
          valid: false,
          error: {
            message: stats.isDirectory()
              ? `Cannot write to path because it is a directory: ${displayPath}`
              : `Cannot write to path because it is not a regular file: ${displayPath}`,
            code: "EDIT_INVALID"
          }
        };
      }
      fileExists = true;
      originalContent = await fs.readFile(targetPath, "utf-8");
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;
      if (error.code !== "ENOENT") {
        return {
          path: filePath,
          targetPath,
          displayPath,
          originalContent: "",
          proposedContent: "",
          diff: "",
          contentHash: "",
          valid: false,
          error: {
            message: error.message || "Failed to inspect file.",
            code: "EDIT_INVALID"
          }
        };
      }
    }

    const diff = createUnifiedDiff(
      displayPath,
      fileExists ? originalContent : "",
      content
    );

    const preImageHash = fileExists ? createContentHash(originalContent) : "ENOENT";

    return {
      path: filePath,
      targetPath,
      displayPath,
      originalContent,
      proposedContent: content,
      diff,
      contentHash: preImageHash,
      originalContentHash: preImageHash,
      valid: true
    };
  }
}
