import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { SearchFilesTool } from "./searchFiles.js";
import type { ToolContext } from "@fecode/models";

describe("SearchFilesTool", () => {
  let tmpDir: string;
  let tool: SearchFilesTool;
  let context: ToolContext;
  const controller = new AbortController();

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-search-files-test-"));
    tool = new SearchFilesTool();
    context = { cwd: tmpDir, signal: controller.signal };

    // Setup project directory structure
    await fs.mkdir(path.join(tmpDir, "src"));
    await fs.mkdir(path.join(tmpDir, "src", "pages"));
    await fs.mkdir(path.join(tmpDir, "node_modules"));
    await fs.mkdir(path.join(tmpDir, "dist"));

    await fs.writeFile(
      path.join(tmpDir, "src", "pages", "Dashboard.tsx"),
      "import React from 'react';\n\nexport function Dashboard() {\n  return <div>Dashboard View</div>;\n}\n"
    );

    await fs.writeFile(
      path.join(tmpDir, "src", "index.ts"),
      "import { Dashboard } from './pages/Dashboard.js';\nconsole.log('App ready');\n"
    );

    // File inside ignored node_modules
    await fs.writeFile(
      path.join(tmpDir, "node_modules", "package.json"),
      '{"name": "Dashboard"}'
    );

    // Ignored binary file
    await fs.writeFile(
      path.join(tmpDir, "src", "logo.png"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00])
    );
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("finds text recursively in files with case-insensitive matching", async () => {
    const result = await tool.execute({ query: "dashboard" }, context);
    expect(result.success).toBe(true);
    expect(result.output?.query).toBe("dashboard");

    const matches = result.output?.matches || [];
    expect(matches.length).toBeGreaterThanOrEqual(2);

    const dashboardMatch = matches.find((m) =>
      m.path.includes("Dashboard.tsx") && m.text.includes("export function Dashboard")
    );
    expect(dashboardMatch).toBeDefined();
    expect(dashboardMatch?.line).toBe(3);
    expect(dashboardMatch?.column).toBe(17);
  });

  it("restricts search to a specific relative subpath", async () => {
    const result = await tool.execute({ query: "Dashboard", path: "src/pages" }, context);
    expect(result.success).toBe(true);
    expect(result.output?.matches).toHaveLength(2);
    expect(result.output?.matches[0].path).toContain("Dashboard.tsx");
  });

  it("skips ignored directories like node_modules, dist, and binary files", async () => {
    const result = await tool.execute({ query: "Dashboard" }, context);
    expect(result.success).toBe(true);

    const paths = result.output?.matches.map((m) => m.path) || [];
    expect(paths.some((p) => p.includes("node_modules"))).toBe(false);
    expect(paths.some((p) => p.includes("logo.png"))).toBe(false);
  });

  it("rejects path traversal outside project root", async () => {
    const result = await tool.execute({ query: "test", path: "../../" }, context);
    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("PATH_OUT_OF_BOUNDS");
  });

  it("returns error INVALID_ARGUMENT when query is empty", async () => {
    const result = await tool.execute({ query: "   " }, context);
    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("INVALID_ARGUMENT");
  });

  it("truncates matches when maxResults limit is reached", async () => {
    const result = await tool.execute({ query: "Dashboard", maxResults: 1 }, context);
    expect(result.success).toBe(true);
    expect(result.output?.matches).toHaveLength(1);
    expect(result.output?.truncated).toBe(true);
  });

  it("returns matches in deterministic sorted order (by path, then line, then column)", async () => {
    const result = await tool.execute({ query: "Dashboard" }, context);
    expect(result.success).toBe(true);

    const matches = result.output?.matches || [];
    for (let i = 1; i < matches.length; i++) {
      const prev = matches[i - 1];
      const curr = matches[i];
      const pathCmp = prev.path.localeCompare(curr.path);
      if (pathCmp === 0) {
        if (prev.line === curr.line) {
          expect(prev.column).toBeLessThanOrEqual(curr.column);
        } else {
          expect(prev.line).toBeLessThan(curr.line);
        }
      } else {
        expect(pathCmp).toBeLessThan(0);
      }
    }
  });

  it("bounds memory by capping match collection on high-frequency queries", async () => {
    // Create a large file with 2500 matching lines
    const bigLines = Array.from({ length: 2500 }, (_, i) => `Line ${i}: target query match keyword`).join("\n");
    await fs.writeFile(path.join(tmpDir, "src", "bigMatches.txt"), bigLines);

    const result = await tool.execute({ query: "keyword", maxResults: 50 }, context);
    expect(result.success).toBe(true);
    expect(result.output?.matches).toHaveLength(50);
    expect(result.output?.truncated).toBe(true);
    expect(result.output?.totalMatches).toBeDefined();
    // Total matches should be bounded by collection cap (<= 1000), not full 2500
    expect(result.output!.totalMatches!).toBeLessThanOrEqual(1000);
  });

  it("ignores files and directories specified in project .gitignore", async () => {
    await fs.mkdir(path.join(tmpDir, "custom_logs"));
    await fs.writeFile(
      path.join(tmpDir, "custom_logs", "error.log"),
      "error: Dashboard failed to load"
    );
    await fs.writeFile(
      path.join(tmpDir, "src", "temporary.log"),
      "temporary Dashboard log entry"
    );

    await fs.writeFile(
      path.join(tmpDir, ".gitignore"),
      "custom_logs/\n*.log\n"
    );

    const result = await tool.execute({ query: "Dashboard" }, context);
    expect(result.success).toBe(true);

    const matches = result.output?.matches || [];
    expect(matches.some((m) => m.path.includes("custom_logs"))).toBe(false);
    expect(matches.some((m) => m.path.includes("temporary.log"))).toBe(false);
    expect(matches.some((m) => m.path.includes("Dashboard.tsx"))).toBe(true);
  });

  it("respects custom maxDepth and maxFileSize options", () => {
    const customTool = new SearchFilesTool({
      maxResults: 50,
      maxDepth: 5,
      maxFileSize: 1024 * 1024
    });
    expect(customTool.maxDepth).toBe(5);
    expect(customTool.maxFileSize).toBe(1024 * 1024);
  });

  it("terminates without infinite loop when encountering cyclic directory symlinks", async () => {
    const cyclicDir = path.join(tmpDir, "src", "cyclic");
    await fs.mkdir(cyclicDir, { recursive: true });
    await fs.writeFile(path.join(cyclicDir, "target.txt"), "found cyclic keyword");

    // Create symlink loop: src/cyclic/loop -> src/cyclic
    try {
      await fs.symlink(cyclicDir, path.join(cyclicDir, "loop"), "dir");
    } catch {
      // On systems where directory symlinks require elevated permissions, skip
      return;
    }

    const result = await tool.execute({ query: "cyclic" }, context);
    expect(result.success).toBe(true);
    expect(result.output?.matches.length).toBeGreaterThanOrEqual(1);
  });

  it("respects maxDepth and does not blow call stack on deeply nested directories", async () => {
    // Create a 25-level deep directory tree
    let currentPath = path.join(tmpDir, "deep");
    for (let i = 1; i <= 25; i++) {
      currentPath = path.join(currentPath, `level${i}`);
      await fs.mkdir(currentPath, { recursive: true });
      await fs.writeFile(path.join(currentPath, "file.txt"), `deep keyword at level ${i}`);
    }

    const shallowTool = new SearchFilesTool({ maxDepth: 5 });
    const result = await shallowTool.execute({ query: "keyword", path: "deep" }, context);

    expect(result.success).toBe(true);
    // Files at depth > 5 should not be visited
    const depths = result.output?.matches.map((m) => {
      const parts = m.path.split(/[/\\]/);
      return parts.filter((p) => p.startsWith("level")).length;
    }) || [];

    expect(depths.length).toBeGreaterThan(0);
    expect(depths.every((d) => d <= 5)).toBe(true);
  });

  it("skips files exceeding maxFileSize limit to protect heap memory", async () => {
    // Create a 50KB file
    const largeContent = "match_token\n" + "x".repeat(50 * 1024);
    await fs.writeFile(path.join(tmpDir, "src", "large.txt"), largeContent);

    // Create a 1KB small file
    const smallContent = "match_token small\n";
    await fs.writeFile(path.join(tmpDir, "src", "small.txt"), smallContent);

    // Tool with 20KB maxFileSize limit
    const cappedTool = new SearchFilesTool({ maxFileSize: 20 * 1024 });
    const result = await cappedTool.execute({ query: "match_token" }, context);

    expect(result.success).toBe(true);
    const paths = result.output?.matches.map((m) => m.path) || [];
    expect(paths.some((p) => p.includes("small.txt"))).toBe(true);
    expect(paths.some((p) => p.includes("large.txt"))).toBe(false);
  });

  it("skips polyglot binary files with >1KB ASCII header followed by binary bytes", async () => {
    const polyglotPath = path.join(tmpDir, "src", "polyglot.txt");
    const asciiPreamble = Buffer.from("search_target_token\n" + "A".repeat(1500) + "\n");
    const binaryData = Buffer.concat([asciiPreamble, Buffer.from([0x00, 0xff, 0xfe])]);
    await fs.writeFile(polyglotPath, binaryData);

    const result = await tool.execute({ query: "search_target_token" }, context);
    expect(result.success).toBe(true);
    const paths = result.output?.matches.map((m) => m.path) || [];
    expect(paths.some((p) => p.includes("polyglot.txt"))).toBe(false);
  });

  it("blocks direct searches on secret files and skips secret files in directory scans", async () => {
    await fs.writeFile(path.join(tmpDir, ".env"), "SECRET_TOKEN=supersecret123\n");
    await fs.writeFile(path.join(tmpDir, ".npmrc"), "//registry/:_authToken=supersecret123\n");

    const directResult = await tool.execute(
      { query: "supersecret123", path: ".env" },
      context
    );
    expect(directResult.success).toBe(false);
    expect(directResult.error?.code).toBe("SECRET_FILE");

    const recursiveResult = await tool.execute({ query: "supersecret123" }, context);
    expect(recursiveResult.success).toBe(true);
    expect(recursiveResult.output?.matches).toHaveLength(0);
  });
});



