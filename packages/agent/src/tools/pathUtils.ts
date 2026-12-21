import * as path from "path";
import * as fs from "fs";
import * as os from "os";

export interface SafePathResult {
  rootDir: string;
  targetPath: string;
  displayPath: string;
  canonicalRoot?: string;
  canonicalTarget?: string;
}

export interface PathErrorResult {
  error: {
    message: string;
    code: string;
  };
}

export function createPrivateTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Ignore chmod errors on platforms without POSIX permission bits
  }
  return dir;
}

export async function ensurePrivateStorageDir(
  dirPath: string,
  options: { createIfMissing?: boolean } = {}
): Promise<boolean> {
  const createIfMissing = options.createIfMissing ?? true;
  let stat: fs.Stats;
  try {
    stat = await fs.promises.lstat(dirPath);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "ENOENT") {
      if (!createIfMissing) {
        return false;
      }
      await fs.promises.mkdir(dirPath, { recursive: true, mode: 0o700 });
      stat = await fs.promises.lstat(dirPath);
    } else {
      throw err;
    }
  }

  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`Unsafe storage directory (symlink or non-directory): ${dirPath}`);
  }

  if (process.platform !== "win32") {
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      throw new Error(
        `Unsafe storage directory owner for ${dirPath}: expected uid ${process.getuid()}, got ${stat.uid}`
      );
    }
    if ((stat.mode & 0o077) !== 0) {
      await fs.promises.chmod(dirPath, 0o700);
    }
  }

  return true;
}

export function isSubpath(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return (
    rel !== ".." &&
    !rel.startsWith(".." + path.sep) &&
    !rel.startsWith("../") &&
    !path.isAbsolute(rel)
  );
}

export function resolveCanonicalPath(target: string): string {
  return fs.realpathSync.native
    ? fs.realpathSync.native(target)
    : fs.realpathSync(target);
}

function tryLstat(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

function resolveAncestorCanonical(
  candidatePath: string,
  canonicalRoot: string
): { canonicalPath?: string; error?: PathErrorResult } {
  let probeDir = candidatePath;
  while (probeDir && probeDir !== path.dirname(probeDir)) {
    const probeLstat = tryLstat(probeDir);
    if (probeLstat) {
      let canonicalAncestor: string;
      try {
        canonicalAncestor = resolveCanonicalPath(probeDir);
      } catch {
        return {
          error: {
            error: {
              message: `Access denied: broken or unreadable symbolic link ancestor is not permitted (${candidatePath}).`,
              code: "PATH_OUT_OF_BOUNDS"
            }
          }
        };
      }

      if (!isSubpath(canonicalRoot, canonicalAncestor)) {
        return {
          error: {
            error: {
              message: `Access denied: path traversal outside project root is not permitted via symbolic links (${candidatePath}).`,
              code: "PATH_OUT_OF_BOUNDS"
            }
          }
        };
      }

      const relSuffix = path.relative(probeDir, candidatePath);
      return {
        canonicalPath: relSuffix
          ? path.resolve(canonicalAncestor, relSuffix)
          : canonicalAncestor
      };
    }
    probeDir = path.dirname(probeDir);
  }

  return { canonicalPath: undefined };
}

export function resolveSafePath(
  cwd: string,
  requestedPath?: string
): SafePathResult | PathErrorResult {
  // 1. Check for Alternate Data Streams (colons in relative path components)
  if (requestedPath) {
    const strippedDrive = requestedPath.replace(/^[a-zA-Z]:[\\/]?/, "");
    if (strippedDrive.includes(":")) {
      return {
        error: {
          message: `Access denied: alternate data streams or stream delimiters are not permitted (${requestedPath}).`,
          code: "PATH_OUT_OF_BOUNDS"
        }
      };
    }
  }

  // 2. Check for reserved DOS device names on Windows
  if (process.platform === "win32" && requestedPath) {
    const segments = requestedPath.split(/[\\/]/);
    for (const segment of segments) {
      if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i.test(segment.trim())) {
        return {
          error: {
            message: `Access denied: reserved device name is not permitted (${requestedPath}).`,
            code: "PATH_OUT_OF_BOUNDS"
          }
        };
      }
    }
  }

  const rootDir = path.resolve(cwd);
  const targetPath = requestedPath
    ? path.resolve(rootDir, requestedPath)
    : rootDir;

  // 3. Lexical bounds check
  if (!isSubpath(rootDir, targetPath)) {
    return {
      error: {
        message: `Access denied: path traversal outside project root is not permitted (${requestedPath || ""}).`,
        code: "PATH_OUT_OF_BOUNDS"
      }
    };
  }

  let canonicalRoot: string | undefined;
  let canonicalTarget: string | undefined;

  // 4. Filesystem Canonical Realpath & Symlink / Junction Traversal Verification
  const rootLstat = tryLstat(rootDir);
  if (rootLstat) {
    canonicalRoot = resolveCanonicalPath(rootDir);
    const targetLstat = tryLstat(targetPath);

    if (targetLstat) {
      if (targetLstat.isSymbolicLink()) {
        try {
          canonicalTarget = resolveCanonicalPath(targetPath);
        } catch {
          // Dangling symlink: resolve link destination against link parent and verify bounds
          let resolvedLinkTarget: string;
          try {
            const rawLinkTarget = fs.readlinkSync(targetPath);
            resolvedLinkTarget = path.resolve(path.dirname(targetPath), rawLinkTarget);
          } catch {
            return {
              error: {
                message: `Access denied: unreadable symbolic link is not permitted (${requestedPath || ""}).`,
                code: "PATH_OUT_OF_BOUNDS"
              }
            };
          }

          if (!isSubpath(canonicalRoot, resolvedLinkTarget)) {
            return {
              error: {
                message: `Access denied: dangling symbolic link outside project root is not permitted (${requestedPath || ""}).`,
                code: "PATH_OUT_OF_BOUNDS"
              }
            };
          }

          const ancestorRes = resolveAncestorCanonical(resolvedLinkTarget, canonicalRoot);
          if (ancestorRes.error) {
            return {
              error: {
                message: `Access denied: dangling symbolic link outside project root is not permitted (${requestedPath || ""}).`,
                code: "PATH_OUT_OF_BOUNDS"
              }
            };
          }
          canonicalTarget = ancestorRes.canonicalPath ?? resolvedLinkTarget;
        }
      } else {
        try {
          canonicalTarget = resolveCanonicalPath(targetPath);
        } catch {
          return {
            error: {
              message: `Access denied: unable to canonicalize target path (${requestedPath || ""}).`,
              code: "PATH_OUT_OF_BOUNDS"
            }
          };
        }
      }

      if (!isSubpath(canonicalRoot, canonicalTarget)) {
        return {
          error: {
            message: `Access denied: path traversal outside project root is not permitted via symbolic links (${requestedPath || ""}).`,
            code: "PATH_OUT_OF_BOUNDS"
          }
        };
      }
    } else {
      // Target does not exist yet (and is not a dangling symlink):
      // verify its closest existing ancestor directory (rejecting dangling ancestor symlinks).
      const ancestorRes = resolveAncestorCanonical(path.dirname(targetPath), canonicalRoot);
      if (ancestorRes.error) {
        return {
          error: {
            message: `Access denied: path traversal outside project root is not permitted via symbolic links (${requestedPath || ""}).`,
            code: "PATH_OUT_OF_BOUNDS"
          }
        };
      }
      canonicalTarget = ancestorRes.canonicalPath
        ? path.resolve(ancestorRes.canonicalPath, path.basename(targetPath))
        : targetPath;
    }
  }

  const displayPath = requestedPath ? path.normalize(requestedPath) : ".";

  return {
    rootDir,
    targetPath,
    displayPath,
    canonicalRoot,
    canonicalTarget
  };
}
