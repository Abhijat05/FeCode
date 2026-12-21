import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { createPrivateTempDir } from "../tools/pathUtils.js";

let cachedTestRecoverySnapshotsDir: string | null = null;

export function getDefaultRecoverySnapshotsDir(): string {
  if (process.env.FECODE_RECOVERY_SNAPSHOTS_DIR) {
    return path.resolve(process.env.FECODE_RECOVERY_SNAPSHOTS_DIR);
  }
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    if (
      !cachedTestRecoverySnapshotsDir ||
      !fs.existsSync(cachedTestRecoverySnapshotsDir)
    ) {
      cachedTestRecoverySnapshotsDir = createPrivateTempDir(
        "fecode-test-recovery-snapshots-"
      );
    }
    return cachedTestRecoverySnapshotsDir;
  }
  if (process.platform === "win32" && process.env.APPDATA) {
    return path.join(process.env.APPDATA, "fecode", "recovery-snapshots");
  }
  return path.join(os.homedir(), ".fecode", "recovery-snapshots");
}
