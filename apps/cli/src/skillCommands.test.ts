import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { DefaultSkillRegistry, SkillLoader } from "@fecode/agent";
import { COMMANDS, filterCommands } from "./commands.js";
import {
  buildDynamicSkillCommands,
  executeSkillSlashCommand,
  type SkillCommandAgentHandle
} from "./skillCommands.js";

describe("CLI Skill Slash Commands (/skill, /<skill-name>, /learn)", () => {
  let registry: DefaultSkillRegistry;
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-cli-skill-cmd-"));
    registry = new DefaultSkillRegistry();
    const loader = new SkillLoader();
    const builtinSkills = await loader.discoverSkills(loader.getBuiltinSkillsDir());
    for (const s of builtinSkills) {
      registry.register(s);
    }
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("registers /skill and /learn in COMMANDS and builds user-invocable skill autocomplete suggestions", () => {
    const names = COMMANDS.map((c) => c.command);
    expect(names).toContain("/skill");
    expect(names).toContain("/learn");

    const dynamic = buildDynamicSkillCommands(registry);
    const dynamicCmds = dynamic.map((d) => d.command);
    expect(dynamicCmds).toContain("/ui-review");
    expect(dynamicCmds).toContain("/browser-verification");
    expect(dynamicCmds).toContain("/skill-creator");
    // user-invocable: false excluded from slash invocation suggestions
    expect(dynamicCmds).not.toContain("/typescript-frontend");

    const filtered = filterCommands("/ui-", dynamic);
    expect(filtered.map((c) => c.command)).toEqual(["/ui-review"]);
  });

  it("handles /skill list, inspect, activate, deactivate, and validate cleanly", async () => {
    const activeSet = new Set<string>();
    const agentHandle: SkillCommandAgentHandle = {
      getSkillRegistry: () => registry,
      getActiveSkills: () => Array.from(activeSet),
      activateSkillManually: vi.fn((name: string) => {
        const skill = registry.get(name);
        if (!skill) return { ok: false, error: `Unknown skill '${name}'.` };
        if (activeSet.has(skill.name)) return { ok: true, skill, alreadyActive: true };
        activeSet.add(skill.name);
        return { ok: true, skill, alreadyActive: false };
      }),
      deactivateSkill: vi.fn((name: string) => activeSet.delete(name))
    };

    // activate
    const actRes = await executeSkillSlashCommand({
      cmd: "/skill",
      arg: "activate react",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(actRes.handled).toBe(true);
    if (actRes.handled && "response" in actRes) {
      expect(actRes.response).toContain("Activated skill 'react'");
    }

    // list marks active react with ●
    const listRes = await executeSkillSlashCommand({
      cmd: "/skill",
      arg: "list",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(listRes.handled).toBe(true);
    if (listRes.handled && "response" in listRes) {
      expect(listRes.response).toContain("● react");
      expect(listRes.response).toContain("18 discovered, 1 active");
    }

    // inspect shows fork/resources metadata
    const inspectRes = await executeSkillSlashCommand({
      cmd: "/skill",
      arg: "inspect ui-review",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(inspectRes.handled).toBe(true);
    if (inspectRes.handled && "response" in inspectRes) {
      expect(inspectRes.response).toContain("Context Mode:           fork");
      expect(inspectRes.response).toContain("references/review-rubric.md");
    }

    // deactivate
    const deactRes = await executeSkillSlashCommand({
      cmd: "/skill",
      arg: "deactivate react",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(deactRes.handled).toBe(true);
    if (deactRes.handled && "response" in deactRes) {
      expect(deactRes.response).toContain("Deactivated skill 'react'");
    }

    // validate collection
    const valAllRes = await executeSkillSlashCommand({
      cmd: "/skill",
      arg: "validate",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(valAllRes.handled).toBe(true);
    if (valAllRes.handled && "response" in valAllRes) {
      expect(valAllRes.response).toContain("Validated 18 skill(s)");
    }

    // validate bad file path
    const badDir = path.join(tmpDir, "bad-skill");
    await fs.mkdir(badDir, { recursive: true });
    const badFile = path.join(badDir, "SKILL.md");
    await fs.writeFile(badFile, "---\nname: bad-skill\n---\nNo desc\n", "utf8");
    const valFileRes = await executeSkillSlashCommand({
      cmd: "/skill",
      arg: `validate ${badFile}`,
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(valFileRes.handled).toBe(true);
    if (valFileRes.handled && "response" in valFileRes) {
      expect(valFileRes.response).toContain("validation failed");
    }
  });

  it("handles /<skill-name> direct invocation and /learn forwarding cleanly", async () => {
    const activateMock = vi.fn((name: string) => ({ ok: true, skill: registry.get(name) }));
    const agentHandle: SkillCommandAgentHandle = {
      activateSkillManually: activateMock
    };

    const bareSkill = await executeSkillSlashCommand({
      cmd: "/ui-review",
      arg: "",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(bareSkill.handled).toBe(true);
    expect(activateMock).toHaveBeenCalledWith("ui-review");
    expect("response" in bareSkill).toBe(true);

    const taskSkill = await executeSkillSlashCommand({
      cmd: "/ui-review",
      arg: "Audit billing modal",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(taskSkill.handled).toBe(true);
    if (taskSkill.handled && "forwardPrompt" in taskSkill) {
      expect(taskSkill.forwardPrompt).toContain("/ui-review");
      expect(taskSkill.forwardPrompt).toContain("Audit billing modal");
    }

    // userInvocable: false skill cannot be triggered via /typescript-frontend
    const nonUserSkill = await executeSkillSlashCommand({
      cmd: "/typescript-frontend",
      arg: "Check types",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(nonUserSkill.handled).toBe(false);

    // /learn activates skill-creator and forwards structured prompt
    const learnRes = await executeSkillSlashCommand({
      cmd: "/learn",
      arg: "Use pnpm test --filter for web app",
      cwd: tmpDir,
      skillRegistry: registry,
      agent: agentHandle
    });
    expect(activateMock).toHaveBeenCalledWith("skill-creator");
    expect(learnRes.handled).toBe(true);
    if (learnRes.handled && "forwardPrompt" in learnRes) {
      expect(learnRes.forwardPrompt).toContain("skill-creator");
      expect(learnRes.forwardPrompt).toContain("pnpm test --filter");
    }
  });
});
