import * as fs from "fs/promises";
import * as fsSync from "fs";
import type { Tool, ToolContext, ToolResult } from "@fecode/models";
import { resolveSafePath } from "./pathUtils.js";
import { writeAtomic } from "../editing/atomicWriter.js";
import { isResolvedSecretPath } from "../editing/validator.js";
import { createContentHash } from "../editing/hashUtils.js";
import { isReadOnlyStat, getWritePermissionDiagnostic } from "../editing/permissionDiagnostics.js";

export interface WriteFileInput {
  path: string;
  content: string;
  expectedHash?: string;
}

export interface WriteFileOutput {
  path: string;
  created: boolean;
  overwritten: boolean;
  bytesWritten: number;
}

export interface WriteFileToolOptions {
  maxBytes?: number;
  statFn?: (path: string) => Promise<fsSync.Stats>;
  writeAtomicFn?: (targetPath: string, content: string, signal?: AbortSignal) => Promise<void>;
}

export class WriteFileTool
  implements Tool<WriteFileInput, WriteFileOutput> {
  public readonly name = "write_file";
  public readonly permissionCategory = "write";
  public readonly description =
    "Create a new file or overwrite an existing file with specified text content within the project workspace.";
  public readonly inputSchema = {
    type: "object",
    properties: {
      path: {
        type: "string",
        description:
          "Relative or absolute file path to create or overwrite within the project workspace."
      },
      content: {
        type: "string",
        description: "The exact text content to write into the file."
      }
    },
    required: ["path", "content"]
  };

  private readonly maxBytes: number;
  private readonly statFn: (path: string) => Promise<fsSync.Stats>;
  private readonly writeAtomicFn: (targetPath: string, content: string, signal?: AbortSignal) => Promise<void>;

  constructor(options: WriteFileToolOptions = {}) {
    this.maxBytes = options.maxBytes ?? 10 * 1024 * 1024; // 10 MB default
    this.statFn = options.statFn ?? fs.stat;
    this.writeAtomicFn = options.writeAtomicFn ?? writeAtomic;
  }

  async execute(
    input: WriteFileInput,
    context: ToolContext
  ): Promise<ToolResult<WriteFileOutput>> {
    if (!input || !input.path || typeof input.content !== "string") {
      return {
        success: false,
        error: {
          message: "Both 'path' and 'content' arguments are required for write_file.",
          code: "INVALID_ARGUMENT"
        }
      };
    }

    const pathRes = resolveSafePath(context.cwd, input.path);
    if ("error" in pathRes) {
      return {
        success: false,
        error: pathRes.error
      };
    }

    const { targetPath, displayPath } = pathRes;

    if (isResolvedSecretPath(pathRes)) {
      return {
        success: false,
        error: {
          message: `Writing to secret files is prohibited (${displayPath}).`,
          code: "SECRET_FILE"
        }
      };
    }

    const bytesWritten = Buffer.byteLength(input.content, "utf-8");
    if (bytesWritten > this.maxBytes) {
      return {
        success: false,
        error: {
          message: `File content exceeds maximum allowed write size (${bytesWritten} > ${this.maxBytes} bytes).`,
          code: "FILE_TOO_LARGE"
        }
      };
    }

    try {
      let fileExists = false;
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
              message: `Cannot write to path because it is a ${typeStr}, not a regular file: ${input.path}`,
              code: "NOT_A_FILE"
            }
          };
        }

        if (isReadOnlyStat(stats)) {
          const diagnostic = await getWritePermissionDiagnostic(targetPath, displayPath, stats);
          return {
            success: false,
            error: {
              message: diagnostic,
              code: "PERMISSION_DENIED"
            }
          };
        }

        if (typeof stats.nlink === "number" && stats.nlink > 1) {
          return {
            success: false,
            error: {
              message: `Writing to hard-linked files is prohibited (${displayPath}).`,
              code: "HARDLINK_PROHIBITED"
            }
          };
        }

        fileExists = true;
      } catch (err: unknown) {
        const error = err as NodeJS.ErrnoException;
        if (error.code !== "ENOENT") {
          throw error;
        }
      }

      if (input.expectedHash !== undefined) {
        if (!fileExists) {
          if (input.expectedHash !== "ENOENT") {
            return {
              success: false,
              error: {
                message: `File conflict: '${displayPath}' was expected to exist with approved state but does not exist.`,
                code: "EDIT_CONFLICT"
              }
            };
          }
        } else {
          const currentContent = await fs.readFile(targetPath, "utf-8");
          const currentHash = createContentHash(currentContent);
          if (currentHash !== input.expectedHash) {
            return {
              success: false,
              error: {
                message: `File conflict: '${displayPath}' changed on disk after approval (hash mismatch).`,
                code: "EDIT_CONFLICT"
              }
            };
          }
        }
      }

      await this.writeAtomicFn(targetPath, input.content, context.signal);

      return {
        success: true,
        output: {
          path: displayPath,
          created: !fileExists,
          overwritten: fileExists,
          bytesWritten
        }
      };
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;

      if (error.code === "EROFS") {
        return {
          success: false,
          error: {
            message: `Cannot write file: filesystem is mounted read-only (${displayPath}).`,
            code: "READ_ONLY_FILESYSTEM"
          }
        };
      }

      if (error.code === "EACCES" || error.code === "EPERM") {
        const diagnostic = await getWritePermissionDiagnostic(targetPath, displayPath);
        return {
          success: false,
          error: {
            message: diagnostic,
            code: "PERMISSION_DENIED"
          }
        };
      }

      return {
        success: false,
        error: {
          message: `Failed to write file: ${error.message}`,
          code: error.code || "IO_ERROR"
        }
      };
    }
  }
}
