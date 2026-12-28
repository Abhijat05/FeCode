import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import type { ModelMessage, ToolContext } from "@fecode/models";
import { composeSystemPromptParts } from "./composer.js";
import { formatSkillCatalogBlock } from "./formatter.js";
import { DefaultSkillRegistry } from "./registry.js";
import { recommendSkillsFromRequest, matchesSkillPathGlob } from "./requestRecommender.js";
import { ReadFileTool } from "../tools/readFile.js";
import { optimizeModelMessages } from "../context/messageOptimizer.js";
import type { Skill } from "./types.js";

function makeSkill(overrides: Partial<Skill> & { name: string }): Skill {
  return {
    description: `${overrides.name} guidance`,
    category: "frontend",
    version: "1.0.0",
    instructions: [`Rule for ${overrides.name}`],
    ...overrides
  };
}

describe("Progressive Disclosure, Path Globs, Skill Resource Reading & Compaction Retention", () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-progressive-"));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  describe("formatSkillCatalogBlock & composeSystemPromptParts progressive mode", () => {
    it("emits <available_skills> and <recommended_skills> without inlining full bodies and excludes disableModelInvocation", () => {
      const nextjs = makeSkill({
        name: "nextjs",
        description: "Next.js routing and caching patterns",
        rawBody: "# VERY LONG SECRET BODY MUST NOT APPEAR INLINE"
      });
      const hidden = makeSkill({
        name: "deploy-prod",
        description: "Deploy checklist",
        disableModelInvocation: true
      });
      const react = makeSkill({
        name: "react",
        description: "React hooks & state"
      });

      const catalog = formatSkillCatalogBlock([nextjs, hidden, react], [nextjs]);
      expect(catalog).toContain("<available_skills>");
      expect(catalog).toContain('<skill name="nextjs"');
      expect(catalog).toContain('<skill name="react"');
      expect(catalog).not.toContain('name="deploy-prod"');
      expect(catalog).toContain("<recommended_skills>");
      expect(catalog).toContain("activate_skill");

      const composed = composeSystemPromptParts({
        baseSystemPrompt: "Base prompt",
        policies: [],
        skillDisclosureMode: "progressive",
        availableSkills: [nextjs, hidden, react],
        recommendedSkills: [nextjs]
      });

      expect(composed.system).toContain("<available_skills>");
      expect(composed.system).not.toContain("VERY LONG SECRET BODY MUST NOT APPEAR INLINE");
      expect(composed.system).not.toContain("deploy-prod");
    });

    it("caps catalog size under the 16000-character ceiling", () => {
      const manySkills: Skill[] = [];
      for (let i = 0; i < 150; i++) {
        manySkills.push(
          makeSkill({
            name: `skill-${i}`,
            description: `Detailed skill description ${"x".repeat(180)} #${i}`
          })
        );
      }

      const catalog = formatSkillCatalogBlock(manySkills, [], { maxChars: 16000 });
      expect(catalog.length).toBeLessThanOrEqual(16000);
      expect(catalog).toContain("<available_skills>");
    });
  });

  describe("matchesSkillPathGlob & recommendSkillsFromRequest", () => {
    it("matches ** glob patterns and boosts skills whose paths match activeFiles", () => {
      expect(matchesSkillPathGlob("apps/web/src/components/Card.tsx", "src/components/**/*.tsx")).toBe(
        false
      );
      expect(matchesSkillPathGlob("src/components/ui/Card.tsx", "src/components/**/*.tsx")).toBe(true);
      expect(matchesSkillPathGlob("app/dashboard/page.tsx", "app/**/page.tsx")).toBe(true);

      const registry = new DefaultSkillRegistry();
      registry.register(
        makeSkill({
          name: "next-app-router",
          description: "App router patterns",
          paths: ["app/**/*.tsx"],
          activation: { when: ["routing"] }
        })
      );
      registry.register(
        makeSkill({
          name: "hidden-skill",
          description: "Should never be model recommended",
          disableModelInvocation: true,
          paths: ["app/**/*.tsx"]
        })
      );

      const recs = recommendSkillsFromRequest({
        request: "Fix the padding on this component",
        registry,
        activeFiles: ["app/settings/page.tsx"]
      });

      expect(recs.some((r) => r.skill.name === "next-app-router")).toBe(true);
      expect(recs.some((r) => r.skill.name === "hidden-skill")).toBe(false);
    });
  });

  describe("ReadFileTool allowedExternalReadDirs containment", () => {
    it("allows absolute reads inside allowedExternalReadDirs while blocking escapes and secrets", async () => {
      const workspaceDir = path.join(tmpRoot, "workspace");
      const skillRoot = path.join(tmpRoot, "trusted-skill-root");
      const outsideSecret = path.join(tmpRoot, "outside.txt");
      const skillRef = path.join(skillRoot, "references", "guide.md");
      const skillDotEnv = path.join(skillRoot, ".env");

      await fs.mkdir(workspaceDir, { recursive: true });
      await fs.mkdir(path.dirname(skillRef), { recursive: true });
      await fs.writeFile(skillRef, "# Skill Guide", "utf8");
      await fs.writeFile(outsideSecret, "TOP SECRET", "utf8");
      await fs.writeFile(skillDotEnv, "API_KEY=123", "utf8");

      const tool = new ReadFileTool({
        allowedExternalReadDirs: [skillRoot]
      });
      const ctx: ToolContext = {
        cwd: workspaceDir,
        executionMode: "auto",
        signal: new AbortController().signal
      };

      const allowed = await tool.execute({ path: skillRef }, ctx);
      expect(allowed.success).toBe(true);
      expect(allowed.output?.content).toContain("# Skill Guide");

      const escapedTraversal = await tool.execute(
        { path: path.join(skillRoot, "..", "outside.txt") },
        ctx
      );
      expect(escapedTraversal.success).toBe(false);

      const envBlocked = await tool.execute({ path: skillDotEnv }, ctx);
      expect(envBlocked.success).toBe(false);
    });
  });

  describe("optimizeModelMessages <skill_content> retention", () => {
    it("exempts active <skill_content> from single-turn truncation and retains unique blocks across repeated compactions", () => {
      const bigFile = "x".repeat(4000);
      const messages: ModelMessage[] = [
        { role: "user", content: "Turn 1: read files and activate skill" },
        {
          role: "assistant",
          toolCalls: [
            { id: "c1", name: "activate_skill", arguments: { name: "react" } },
            { id: "c2", name: "activate_skill", arguments: { name: "react" } },
            { id: "c3", name: "read_file", arguments: { path: "big.ts" } }
          ]
        },
        {
          role: "tool",
          toolCallId: "c1",
          name: "activate_skill",
          content: '<skill_content name="react">\nAlways use keys in lists.\n</skill_content>'
        },
        {
          role: "tool",
          toolCallId: "c2",
          name: "activate_skill",
          content: '<skill_content name="react" status="already_active">Already active.</skill_content>'
        },
        { role: "tool", toolCallId: "c3", name: "read_file", content: bigFile },
        { role: "assistant", content: "Checked turn 1." },
        { role: "user", content: "Turn 2: follow up question" },
        { role: "assistant", content: "Answer 2." },
        { role: "user", content: "Turn 3: another request" },
        { role: "assistant", content: "Answer 3." },
        { role: "user", content: "Turn 4: final request with tight budget" }
      ];

      const firstPass = optimizeModelMessages(messages, 800);
      expect(firstPass.compacted).toBe(true);
      const combinedFirst = firstPass.messages.map((m) => m.content ?? "").join("\n");
      expect(combinedFirst).toContain("Always use keys in lists.");
      expect(combinedFirst).not.toContain("Already active.");

      // Add several more turns and re-compact so first notice sits in droppedTurns
      const extended: ModelMessage[] = [
        ...firstPass.messages,
        { role: "assistant", content: "Reply 4" },
        { role: "user", content: `Turn 5 ${"word ".repeat(80)}` },
        { role: "assistant", content: `Reply 5 ${"word ".repeat(80)}` },
        { role: "user", content: `Turn 6 ${"word ".repeat(80)}` },
        { role: "assistant", content: `Reply 6 ${"word ".repeat(80)}` },
        { role: "user", content: "Turn 7 latest question" }
      ];

      const secondPass = optimizeModelMessages(extended, 700);
      const combinedSecond = secondPass.messages.map((m) => m.content ?? "").join("\n");
      expect(combinedSecond).toContain("Always use keys in lists.");
    });
  });
});
