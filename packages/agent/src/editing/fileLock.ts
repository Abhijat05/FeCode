import * as fs from "fs";
import * as path from "path";

function resolveLockKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  const realpathFn = fs.realpathSync.native ?? fs.realpathSync;

  try {
    const stat = fs.statSync(resolved);
    if (stat.dev !== undefined && stat.ino && stat.ino > 0) {
      return `inode:${stat.dev}:${stat.ino}`;
    }
  } catch {
    // Target does not exist yet; canonicalize closest existing ancestor
  }

  let probe = resolved;
  while (probe && probe !== path.dirname(probe)) {
    try {
      const canonicalAncestor = realpathFn(probe);
      const rel = path.relative(probe, resolved);
      const fullCanonical = rel ? path.resolve(canonicalAncestor, rel) : canonicalAncestor;
      return process.platform === "win32" || process.platform === "darwin"
        ? fullCanonical.toLowerCase()
        : fullCanonical;
    } catch {
      probe = path.dirname(probe);
    }
  }

  return process.platform === "win32" || process.platform === "darwin"
    ? resolved.toLowerCase()
    : resolved;
}

/**
 * File-level concurrency lock / serialization mutex.
 * Guarantees that concurrent edit or write operations targeting the same file
 * are executed sequentially to prevent race conditions and lost updates.
 */
export class FileLockManager {
  private static instance: FileLockManager;
  private readonly locks = new Map<string, Promise<unknown>>();

  public static getInstance(): FileLockManager {
    if (!FileLockManager.instance) {
      FileLockManager.instance = new FileLockManager();
    }
    return FileLockManager.instance;
  }

  /**
   * Acquires an exclusive file write lock and executes the operation.
   */
  public async acquire<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
    const key = resolveLockKey(filePath);
    const currentLock = this.locks.get(key) || Promise.resolve();

    let opResolve!: (val: T) => void;
    let opReject!: (err: unknown) => void;
    const opPromise = new Promise<T>((resolve, reject) => {
      opResolve = resolve;
      opReject = reject;
    });

    const nextLock = currentLock
      .then(async () => {
        try {
          const result = await operation();
          opResolve(result);
        } catch (err: unknown) {
          opReject(err);
        }
      })
      .catch(() => {});

    this.locks.set(key, nextLock);

    nextLock.finally(() => {
      if (this.locks.get(key) === nextLock) {
        this.locks.delete(key);
      }
    });

    return opPromise;
  }

  /**
   * Clears all locks (for testing).
   */
  public clear(): void {
    this.locks.clear();
  }
}
