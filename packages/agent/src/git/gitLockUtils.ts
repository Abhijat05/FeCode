import * as fs from "fs/promises";
import * as path from "path";
import { isSubpath, resolveCanonicalPath } from "../tools/pathUtils.js";

export interface GitLockStatus {
  hasLock: boolean;
  lockPath: string;
  isStale: boolean;
  ageMs: number;
}

function isConfinedGitDir(canonicalCwd: string, canonicalGitDir: string): boolean {
  if (isSubpath(canonicalCwd, canonicalGitDir)) {
    return true;
  }
  // Allow legitimate worktree/submodule gitdirs when they point inside a .git/worktrees or .git/modules directory
  const normalized = canonicalGitDir.replace(/\\/g, "/");
  return /\/\.git\/(worktrees|modules)\/[^/]+$/.test(normalized);
}

/**
 * Resolves the path to .git/index.lock for a given directory,
 * correctly handling both standard git repositories and git worktrees
 * (where .git is a file containing `gitdir: ...`).
 */
export async function resolveGitIndexLockPath(cwd: string): Promise<string | null> {
  const dotGit = path.join(cwd, ".git");
  try {
    const canonicalCwd = resolveCanonicalPath(cwd);
    const stats = await fs.lstat(dotGit);
    if (stats.isSymbolicLink()) {
      return null;
    }

    let candidateGitDir: string | null = null;
    if (stats.isDirectory()) {
      candidateGitDir = dotGit;
    } else if (stats.isFile()) {
      // It's a worktree; read gitdir reference
      const content = await fs.readFile(dotGit, "utf-8");
      const match = content.match(/^gitdir:\s*(.+)$/m);
      if (match) {
        candidateGitDir = path.resolve(cwd, match[1].trim());
      }
    }

    if (!candidateGitDir) {
      return null;
    }

    const gitDirLstat = await fs.lstat(candidateGitDir).catch(() => null);
    if (!gitDirLstat || gitDirLstat.isSymbolicLink() || !gitDirLstat.isDirectory()) {
      return null;
    }

    const canonicalGitDir = resolveCanonicalPath(candidateGitDir);
    if (!isConfinedGitDir(canonicalCwd, canonicalGitDir)) {
      return null;
    }

    const canonicalLockPath = path.join(canonicalGitDir, "index.lock");
    const canonicalLockLstat = await fs.lstat(canonicalLockPath).catch(() => null);
    if (canonicalLockLstat?.isSymbolicLink()) {
      return null;
    }

    const lockPath = path.join(candidateGitDir, "index.lock");
    const lockLstat = await fs.lstat(lockPath).catch(() => null);
    if (lockLstat?.isSymbolicLink()) {
      return null;
    }
    return lockPath;
  } catch {
    // Not a git repository or unreadable
  }
  return null;
}

/**
 * Checks if .git/index.lock exists and determines whether it is stale.
 * A lock is considered stale if its mtime is older than staleThresholdMs (default 5000ms),
 * or if forceStale is set (e.g. after a process timeout or abrupt termination).
 */
export async function checkGitLockStatus(
  cwd: string,
  staleThresholdMs: number = 5000
): Promise<GitLockStatus | null> {
  const lockPath = await resolveGitIndexLockPath(cwd);
  if (!lockPath) return null;

  try {
    const stat = await fs.lstat(lockPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return null;
    }
    const ageMs = Date.now() - stat.mtimeMs;
    const isStale = ageMs >= staleThresholdMs;
    return {
      hasLock: true,
      lockPath,
      isStale,
      ageMs
    };
  } catch {
    return null;
  }
}

/**
 * Removes a stale .git/index.lock file if it exists and is stale.
 * Returns true if a lock was successfully removed, false otherwise.
 */
export async function cleanStaleGitLock(
  cwd: string,
  force: boolean = false,
  staleThresholdMs: number = 5000
): Promise<{ removed: boolean; lockPath?: string; ageMs?: number }> {
  const status = await checkGitLockStatus(cwd, staleThresholdMs);
  if (!status || (!status.isStale && !force)) {
    return { removed: false };
  }

  try {
    await fs.unlink(status.lockPath);
    return {
      removed: true,
      lockPath: status.lockPath,
      ageMs: status.ageMs
    };
  } catch {
    return { removed: false };
  }
}
