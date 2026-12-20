import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { McpConfig } from "./types.js";

function isOwnedRegularEntry(targetPath: string, expectedType: "file" | "dir"): boolean {
  try {
    const stat = fs.lstatSync(targetPath);
    if (stat.isSymbolicLink()) return false;
    if (expectedType === "file" && !stat.isFile()) return false;
    if (expectedType === "dir" && !stat.isDirectory()) return false;
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function findMcpConfigFile(startDir: string): string | undefined {
  let currentDir = path.resolve(startDir);
  const homeDir = path.resolve(os.homedir());
  const tmpRoot = path.resolve(os.tmpdir());

  while (true) {
    // Never auto-load shared temp-root configs (e.g. /tmp/.fecode/mcp.json)
    if (currentDir === tmpRoot) {
      break;
    }

    const fecodeDir = path.join(currentDir, ".fecode");
    const candidate = path.join(fecodeDir, "mcp.json");
    if (isOwnedRegularEntry(fecodeDir, "dir") && isOwnedRegularEntry(candidate, "file")) {
      return candidate;
    }

    // Stop upward traversal at git repository root or user home directory
    if (
      currentDir === homeDir ||
      fs.existsSync(path.join(currentDir, ".git"))
    ) {
      break;
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  return undefined;
}

export function loadMcpConfig(cwd: string): McpConfig {
  const configPath = findMcpConfigFile(cwd);
  if (!configPath) {
    return {};
  }

  try {
    const raw = fs.readFileSync(configPath, "utf-8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      console.error(
        `FeCode: MCP config at ${configPath} is not a JSON object. Ignoring MCP configuration.`
      );
      return {};
    }
    return parsed as McpConfig;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `FeCode: failed to parse MCP config at ${configPath}: ${message}. Ignoring MCP configuration.`
    );
    return {};
  }
}
