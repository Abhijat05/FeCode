import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { createPrivateTempDir } from "../tools/pathUtils.js";

let cachedTestCheckpointsDir: string | null = null;

export function getDefaultCheckpointsDir(): string {
  if (process.env.FECODE_CHECKPOINTS_DIR) {
    return path.resolve(process.env.FECODE_CHECKPOINTS_DIR);
  }
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    if (!cachedTestCheckpointsDir || !fs.existsSync(cachedTestCheckpointsDir)) {
      cachedTestCheckpointsDir = createPrivateTempDir("fecode-test-checkpoints-");
    }
    return cachedTestCheckpointsDir;
  }
  if (process.platform === "win32" && process.env.APPDATA) {
    return path.join(process.env.APPDATA, "fecode", "checkpoints");
  }
  return path.join(os.homedir(), ".fecode", "checkpoints");
}
