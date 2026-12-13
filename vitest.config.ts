import * as os from "os";
import * as path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@fecode/tui-activity-indicator": path.resolve(
        __dirname,
        "packages/tui-activity-indicator/src/index.ts"
      )
    }
  },
  test: {
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    env: {
      FECODE_HISTORY_DIR: path.join(os.tmpdir(), "fecode-test-history")
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "lcov"],
      reportsDirectory: "./coverage"
    }
  }
});

