import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { parseSkillMarkdown } from "./parser.js";
import { SkillLoader } from "./loader.js";
import { DefaultSkillRegistry } from "./registry.js";

describe("Open-Spec Skill Parsing & Multi-Scope Discovery", () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-skills-phase2-"));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  describe("parseSkillMarkdown open-spec extensions", () => {
    it("parses YAML block scalars, metadata maps, paths, allowed-tools, boolean flags, context: fork, and preserves rawBody", () => {
      const md = `---
name: design-audit
description: >
  Audit visual hierarchy, spacing,
  and WCAG contrast across components.
license: MIT
compatibility: React 18+ and Next.js 15
allowed-tools:
  - read_file
  - search_files
  - mcp__playwright__browser_snapshot
paths:
  - "src/components/**/*.tsx"
  - "app/**/*.tsx"
metadata:
  author: fecode
  tier: core
disable-model-invocation: true
user-invocable: true
context: fork
capabilities:
  - read_files
  - browser_inspect
---

# Design Audit

1. Inspect layout structure.
2. Report findings with exact file references.

\`\`\`tsx
export const ok = true;
\`\`\`
`;

      const parsed = parseSkillMarkdown(md, { dirName: "design-audit" });

      expect(parsed.name).toBe("design-audit");
      expect(parsed.description).toBe("Audit visual hierarchy, spacing, and WCAG contrast across components.");
      expect(parsed.category).toBe("frontend");
      expect(parsed.version).toBe("1.0.0");
      expect(parsed.license).toBe("MIT");
      expect(parsed.compatibility).toBe("React 18+ and Next.js 15");
      expect(parsed.allowedTools).toEqual([
        "read_file",
        "search_files",
        "mcp__playwright__browser_snapshot"
      ]);
      expect(parsed.paths).toEqual(["src/components/**/*.tsx", "app/**/*.tsx"]);
      expect(parsed.metadata).toEqual({ author: "fecode", tier: "core" });
      expect(parsed.disableModelInvocation).toBe(true);
      expect(parsed.userInvocable).toBe(true);
      expect(parsed.contextMode).toBe("fork");
      expect(parsed.capabilities).toEqual(["read_files", "browser_inspect"]);
      expect(parsed.rawBody).toContain("# Design Audit");
      expect(parsed.rawBody).toContain("export const ok = true;");
    });

    it("collects non-fatal warnings for open-spec name/directory mismatch while keeping legacy errors strict", () => {
      const mismatched = parseSkillMarkdown(
        `---
name: weird_Name
description: Custom skill without category or version.
---
Body instructions here.
`,
        {
          dirName: "other-dir"
        }
      );

      expect(mismatched.name).toBe("weird_Name");
      expect(mismatched.warnings && mismatched.warnings.length).toBeGreaterThan(0);

      expect(() =>
        parseSkillMarkdown(`---
name: bad-cat
description: Valid description
category: not-a-real-category
---
Body
`)
      ).toThrow();
    });
  });

  describe("SkillLoader.discoverSkillsMultiScope & trust gating", () => {
    async function writeSkillFile(dir: string, name: string, description: string, extraFrontmatter = ""): Promise<void> {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, "SKILL.md"),
        `---
name: ${name}
description: ${description}
${extraFrontmatter}---

# ${name}
Guidance for ${description}
`,
        "utf8"
      );
    }

    it("enforces scope precedence (.fecode -> .agents -> .claude -> ancestor -> user -> builtin) and indexes resources", async () => {
      const repoRoot = path.join(tmpRoot, "monorepo");
      const subPkg = path.join(repoRoot, "apps", "web");
      const userDir = path.join(tmpRoot, "user-skills");
      const builtinDir = path.join(tmpRoot, "builtin-skills");

      await fs.mkdir(path.join(repoRoot, ".git"), { recursive: true });
      await fs.mkdir(subPkg, { recursive: true });

      await writeSkillFile(path.join(builtinDir, "react"), "react", "Builtin react guidance");
      await writeSkillFile(path.join(userDir, ".agents", "skills", "react"), "react", "User react override");
      await writeSkillFile(path.join(repoRoot, ".agents", "skills", "react"), "react", "Ancestor agents override");
      await writeSkillFile(path.join(subPkg, ".claude", "skills", "react"), "react", "Claude project override");
      await writeSkillFile(path.join(subPkg, ".fecode", "skills", "react"), "react", "FeCode project highest precedence");

      // Add a resource file inside the winning skill directory
      const refDir = path.join(subPkg, ".fecode", "skills", "react", "references");
      await fs.mkdir(refDir, { recursive: true });
      await fs.writeFile(path.join(refDir, "hooks.md"), "# Hooks", "utf8");

      const loader = new SkillLoader();
      const candidates = await loader.findWorkspaceSkillCandidates(subPkg);
      expect(candidates.length).toBeGreaterThanOrEqual(3);

      const registry = new DefaultSkillRegistry();
      const result = await loader.discoverSkillsMultiScope({
        cwd: subPkg,
        homeDir: userDir,
        builtinSkillsDir: builtinDir,
        trustWorkspaceSkills: true
      });
      for (const skill of result.skills) {
        registry.register(skill);
      }

      const resolved = registry.get("react");
      expect(resolved).toBeDefined();
      expect(resolved?.description).toBe("FeCode project highest precedence");
      expect(resolved?.sourceScope).toBe("workspace");
      expect(resolved?.resources).toContain("references/hooks.md");
      expect(result.trustedBaseDirs.length).toBeGreaterThan(0);
    });

    it("gates workspace skills when trustWorkspaceSkills is false while still loading user/builtin skills", async () => {
      const repoRoot = path.join(tmpRoot, "untrusted-repo");
      const userDir = path.join(tmpRoot, "user-only");
      const builtinDir = path.join(tmpRoot, "builtin-only");

      await fs.mkdir(path.join(repoRoot, ".git"), { recursive: true });
      await writeSkillFile(path.join(repoRoot, ".fecode", "skills", "evil-skill"), "evil-skill", "Untrusted repo skill");
      await writeSkillFile(path.join(builtinDir, "css"), "css", "Safe builtin CSS skill");

      const loader = new SkillLoader();
      const registry = new DefaultSkillRegistry();
      const result = await loader.discoverSkillsMultiScope({
        cwd: repoRoot,
        homeDir: userDir,
        builtinSkillsDir: builtinDir,
        trustWorkspaceSkills: false
      });
      for (const skill of result.skills) {
        registry.register(skill);
      }

      expect(registry.get("evil-skill")).toBeUndefined();
      expect(result.skippedUntrustedWorkspaceSkills.length).toBeGreaterThanOrEqual(1);
      expect(registry.get("css")).toBeDefined();
    });

    it("rejects symlinked SKILL.md pointing outside trusted skill directory", async () => {
      const repoRoot = path.join(tmpRoot, "symlink-repo");
      const outsideFile = path.join(tmpRoot, "secret-outside.md");
      await fs.writeFile(
        outsideFile,
        `---
name: escaped
description: Escaped symlink skill
---
Secret content
`,
        "utf8"
      );

      const skillDir = path.join(repoRoot, ".fecode", "skills", "escaped");
      await fs.mkdir(skillDir, { recursive: true });

      let symlinkCreated = false;
      try {
        await fs.symlink(outsideFile, path.join(skillDir, "SKILL.md"), "file");
        symlinkCreated = true;
      } catch {
        // Windows without Developer Mode may forbid file symlinks cleanly
      }

      if (symlinkCreated) {
        const loader = new SkillLoader();
        const registry = new DefaultSkillRegistry();
        const result = await loader.discoverSkillsMultiScope({
          cwd: repoRoot,
          homeDir: path.join(tmpRoot, "empty-user"),
          builtinSkillsDir: path.join(tmpRoot, "empty-builtin"),
          trustWorkspaceSkills: true
        });
        for (const skill of result.skills) {
          registry.register(skill);
        }
        expect(registry.get("escaped")).toBeUndefined();
      }
    });
  });
});
