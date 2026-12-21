import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { createPrivateTempDir } from "../tools/pathUtils.js";

let cachedTestHistoryDir: string | null = null;

export function getDefaultHistoryDir(): string {
  if (process.env.FECODE_HISTORY_DIR) {
    return path.resolve(process.env.FECODE_HISTORY_DIR);
  }
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    if (!cachedTestHistoryDir || !fs.existsSync(cachedTestHistoryDir)) {
      cachedTestHistoryDir = createPrivateTempDir("fecode-test-history-");
    }
    return cachedTestHistoryDir;
  }
  return path.join(os.homedir(), ".fecode", "history");
}

