import * as fs from "fs/promises";
import * as path from "path";
import { getDefaultRecoverySnapshotsDir } from "./pathResolver.js";
import { isResolvedSecretPath } from "../editing/validator.js";
import {
  ensurePrivateStorageDir,
  isSubpath,
  resolveSafePath
} from "../tools/pathUtils.js";

function isValidCheckpointId(id: string): boolean {
  if (!id || typeof id !== "string") return false;
  return /^[a-zA-Z0-9_.-]+$/.test(id) && !id.includes("..");
}

export async function createEmergencySnapshot(
  files: string[],
  cwd: string,
  checkpointId: string
): Promise<string> {
  if (!isValidCheckpointId(checkpointId)) {
    throw new Error(`Invalid checkpointId for emergency snapshot: ${checkpointId}`);
  }

  const baseDir = getDefaultRecoverySnapshotsDir();
  await ensurePrivateStorageDir(baseDir, { createIfMissing: true });

  const rand = Math.random().toString(36).substring(2, 7);
  const snapshotDir = path.join(
    baseDir,
    `${checkpointId}-${Date.now()}-${rand}`
  );

  await ensurePrivateStorageDir(snapshotDir, { createIfMissing: true });

  for (const relPath of files) {
    const pathRes = resolveSafePath(cwd, relPath);
    if ("error" in pathRes || isResolvedSecretPath(pathRes)) continue;

    const relInsideCwd = path.relative(pathRes.rootDir, pathRes.targetPath);
    const destFile = path.resolve(snapshotDir, relInsideCwd);
    if (!isSubpath(snapshotDir, destFile)) continue;

    try {
      const stat = await fs.lstat(pathRes.targetPath);
      if (!stat.isSymbolicLink() && stat.isFile()) {
        await fs.mkdir(path.dirname(destFile), { recursive: true, mode: 0o700 });
        await fs.copyFile(pathRes.targetPath, destFile);
      }
    } catch {
      // File might not exist (e.g. was deleted), which is fine
    }
  }

  return snapshotDir;
}

export async function restoreEmergencySnapshot(
  snapshotDir: string,
  cwd: string
): Promise<void> {
  try {
    const exists = await ensurePrivateStorageDir(snapshotDir, {
      createIfMissing: false
    });
    if (!exists) return;

    const entries = await getAllFilesRecursive(snapshotDir);
    for (const file of entries) {
      const relPath = path.relative(snapshotDir, file);
      const pathRes = resolveSafePath(cwd, relPath);
      if ("error" in pathRes || isResolvedSecretPath(pathRes)) continue;

      const destLstat = await fs.lstat(pathRes.targetPath).catch(() => null);
      if (destLstat && (destLstat.isSymbolicLink() || destLstat.nlink > 1)) {
        continue;
      }

      await fs.mkdir(path.dirname(pathRes.targetPath), { recursive: true });
      await fs.copyFile(file, pathRes.targetPath);
    }
  } catch {
    // Ignore errors during emergency restore
  }
}

export async function cleanupEmergencySnapshot(
  snapshotDir: string
): Promise<void> {
  try {
    await fs.rm(snapshotDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup error
  }
}

async function getAllFilesRecursive(dir: string): Promise<string[]> {
  const results: string[] = [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const sub = await getAllFilesRecursive(fullPath);
        results.push(...sub);
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  } catch {
    // Ignore
  }
  return results;
}
