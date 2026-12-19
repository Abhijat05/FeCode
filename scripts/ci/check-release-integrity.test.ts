import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  extractChangelogSection,
  validateReleaseIntegrity
} from "./check-release-integrity.mjs";

const repoRoot = path.resolve(__dirname, "../..");

describe("CI Release Integrity Verification", () => {
  it("extracts matching CHANGELOG section without bleeding into prior releases", () => {
    const sample = [
      "# Changelog",
      "",
      "## [1.2.1] - 2026-12-13",
      "### Added",
      "- Feature A",
      "",
      "## [1.2.0] - 2026-11-21",
      "### Added",
      "- Older feature"
    ].join("\n");

    const notes = extractChangelogSection(sample, "1.2.1");
    expect(notes).toContain("### Added");
    expect(notes).toContain("- Feature A");
    expect(notes).not.toContain("Older feature");
    expect(extractChangelogSection(sample, "9.9.9")).toBeNull();
  });

  it("validates current monorepo release integrity and detects tag mismatch", () => {
    const okResult = validateReleaseIntegrity(repoRoot, { checkBundle: true });
    expect(okResult.ok).toBe(true);
    expect(okResult.errors).toEqual([]);
    expect(okResult.changelogNotes).toBeTruthy();

    const mismatchResult = validateReleaseIntegrity(repoRoot, {
      expectedTag: "v0.0.0"
    });
    expect(mismatchResult.ok).toBe(false);
    expect(mismatchResult.errors.some((e: string) => e.includes("does not match"))).toBe(true);
  });

  it("reports workspace version drift cleanly", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fecode-rel-"));
    try {
      fs.mkdirSync(path.join(tmpDir, "apps/cli/src"), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, "packages/agent/src/mcp"), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, "packages/models"), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, "packages/shared"), { recursive: true });

      fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ version: "1.2.1" }));
      fs.writeFileSync(path.join(tmpDir, "apps/cli/package.json"), JSON.stringify({ version: "1.2.0" }));
      fs.writeFileSync(path.join(tmpDir, "packages/agent/package.json"), JSON.stringify({ version: "1.2.1" }));
      fs.writeFileSync(path.join(tmpDir, "packages/models/package.json"), JSON.stringify({ version: "1.2.1" }));
      fs.writeFileSync(path.join(tmpDir, "packages/shared/package.json"), JSON.stringify({ version: "1.2.1" }));
      fs.writeFileSync(path.join(tmpDir, "apps/cli/src/version.ts"), 'export const CLI_VERSION = "1.2.1";\n');
      fs.writeFileSync(path.join(tmpDir, "packages/agent/src/mcp/client.ts"), 'const FECODE_CLIENT_VERSION = "1.2.1";\n');
      fs.writeFileSync(path.join(tmpDir, "CHANGELOG.md"), "## [1.2.1] - 2026-12-13\n- Notes\n");

      const res = validateReleaseIntegrity(tmpDir);
      expect(res.ok).toBe(false);
      expect(res.errors).toContain('apps/cli/package.json version is "1.2.0", expected "1.2.1".');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
