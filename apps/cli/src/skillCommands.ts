import * as path from "path";
import {
  validateSkillCollection,
  validateSkillFile,
  type Skill,
  type SkillRegistry
} from "@fecode/agent";
import type { CommandDef } from "./commands.js";

export interface SkillCommandAgentHandle {
  getSkillRegistry?: () => SkillRegistry | undefined;
  getActiveSkills?: () => string[];
  activateSkillManually?: (name: string) => {
    ok: boolean;
    skill?: Skill;
    alreadyActive?: boolean;
    error?: string;
  };
  deactivateSkill?: (name: string) => boolean;
}

export type SkillSlashCommandOutcome =
  | { handled: false }
  | { handled: true; response: string }
  | { handled: true; forwardPrompt: string; banner?: string };

export function buildDynamicSkillCommands(registry?: SkillRegistry): CommandDef[] {
  if (!registry) return [];
  return registry
    .list()
    .filter((s) => s.userInvocable !== false)
    .map((s) => ({
      command: `/${s.name}`,
      category: "System" as const,
      description:
        s.description.length > 72
          ? `${s.description.slice(0, 69)}...`
          : s.description
    }));
}

function formatSkillsList(registry: SkillRegistry, activeNames: Set<string>): string {
  const skills = registry.list().slice().sort((a, b) => a.name.localeCompare(b.name));
  if (skills.length === 0) {
    return "Skills\n\nNo skills discovered.\n";
  }

  const lines: string[] = [`Skills (${skills.length} discovered, ${activeNames.size} active)\n`];
  for (const s of skills) {
    const marker = activeNames.has(s.name) ? "●" : "○";
    const flags: string[] = [];
    if (s.sourceScope) flags.push(s.sourceScope);
    if (s.contextMode === "fork") flags.push("fork");
    if (s.disableModelInvocation) flags.push("manual-only");
    if (s.userInvocable === false) flags.push("model-only");
    const tagStr = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
    lines.push(`  ${marker} ${s.name.padEnd(24)} ${s.category.padEnd(13)}${tagStr}`);
  }
  lines.push("");
  lines.push("Commands: /skill inspect <name> | /skill activate <name> | /skill deactivate <name> | /skill validate [path]");
  lines.push("Invoke directly: /<skill-name> [prompt]  or capture new skills with /learn [topic]");
  return lines.join("\n") + "\n";
}

function formatSkillInspection(skill: Skill, isActive: boolean): string {
  const lines = [
    `Skill: ${skill.name}`,
    "",
    `Active:                 ${isActive ? "yes" : "no"}`,
    `Category:               ${skill.category}`,
    `Version:                ${skill.version}`,
    `Source Scope:           ${skill.sourceScope ?? "builtin"}`,
    `Context Mode:           ${skill.contextMode ?? "inline"}`,
    `User Invocable:         ${skill.userInvocable !== false ? "yes" : "no"}`,
    `Model Auto-Invocation:  ${skill.disableModelInvocation ? "disabled (explicit /skill only)" : "enabled"}`
  ];
  if (skill.baseDir) lines.push(`Base Directory:         ${skill.baseDir}`);
  if (skill.license) lines.push(`License:                ${skill.license}`);
  if (skill.compatibility) lines.push(`Compatibility:          ${skill.compatibility}`);
  if (skill.paths?.length) lines.push(`Paths:                  ${skill.paths.join(", ")}`);
  if (skill.allowedTools?.length) lines.push(`Allowed Tools:          ${skill.allowedTools.join(", ")}`);
  if (skill.capabilities?.length) lines.push(`Capabilities:           ${skill.capabilities.join(", ")}`);
  if (skill.resources?.length) lines.push(`Resources:              ${skill.resources.join(", ")}`);
  if (skill.warnings?.length) lines.push(`Warnings:               ${skill.warnings.join("; ")}`);
  lines.push("", "Description:", `  ${skill.description}`);
  return lines.join("\n") + "\n";
}

export async function executeSkillSlashCommand(options: {
  cmd: string;
  arg: string;
  cwd: string;
  skillRegistry?: SkillRegistry;
  agent?: SkillCommandAgentHandle;
}): Promise<SkillSlashCommandOutcome> {
  const { cmd, arg, cwd, agent } = options;
  const registry = options.skillRegistry ?? agent?.getSkillRegistry?.();
  const normalizedCmd = cmd.toLowerCase();

  if (normalizedCmd === "/learn") {
    if (!registry) {
      return {
        handled: true,
        response: "✗ Skill registry is not initialized.\n"
      };
    }
    agent?.activateSkillManually?.("skill-creator");
    const topic = arg.trim();
    const forwardPrompt = topic
      ? `Use the skill-creator skill to capture this reusable project insight under .fecode/skills/ or .fecode/rules/: ${topic}`
      : "Use the skill-creator skill to review what we just solved or discovered in this session and propose a clean, validated .fecode/skills/<name>/SKILL.md or .fecode/rules/<topic>.md file before writing.";
    return { handled: true, forwardPrompt };
  }

  if (normalizedCmd === "/skill") {
    const tokens = arg.trim().split(/\s+/).filter(Boolean);
    const sub = (tokens[0] || "list").toLowerCase();
    const target = tokens.slice(1).join(" ").trim();

    if (sub === "validate") {
      if (target) {
        const res = await validateSkillFile(path.resolve(cwd, target));
        const lines = [
          res.ok
            ? `✓ Valid skill package: ${res.skillName || target}`
            : `✗ Skill validation failed: ${target}`,
          ...res.errors.map((e) => `  Error: ${e}`),
          ...res.warnings.map((w) => `  Warning: ${w}`)
        ];
        return { handled: true, response: lines.join("\n") + "\n" };
      }

      if (!registry) {
        return { handled: true, response: "✗ Skill registry is not initialized.\n" };
      }

      const report = validateSkillCollection(registry.list());
      const lines = [
        report.ok
          ? `✓ Validated ${report.results.length} skill(s) (catalog size: ${report.catalogChars}/16000 chars)`
          : `✗ Skill validation errors detected across ${report.results.length} skill(s):`
      ];
      for (const e of report.errors) lines.push(`  Error: ${e}`);
      for (const w of report.warnings) lines.push(`  Warning: ${w}`);
      for (const item of report.results) {
        for (const e of item.errors) lines.push(`  [${item.skillName ?? "unknown"}] Error: ${e}`);
        for (const w of item.warnings) lines.push(`  [${item.skillName ?? "unknown"}] Warning: ${w}`);
      }
      return { handled: true, response: lines.join("\n") + "\n" };
    }

    if (!registry) {
      return { handled: true, response: "✗ Skill registry is not initialized.\n" };
    }

    const activeSet = new Set(agent?.getActiveSkills?.() ?? []);

    if (sub === "list") {
      return { handled: true, response: formatSkillsList(registry, activeSet) };
    }

    if (sub === "inspect") {
      if (!target) {
        return { handled: true, response: "✗ Usage: /skill inspect <skill-name>\n" };
      }
      const skill = registry.get(target);
      if (!skill) {
        return { handled: true, response: `✗ Unknown skill '${target}'.\n` };
      }
      return {
        handled: true,
        response: formatSkillInspection(skill, activeSet.has(skill.name))
      };
    }

    if (sub === "activate") {
      if (!target) {
        return { handled: true, response: "✗ Usage: /skill activate <skill-name>\n" };
      }
      if (!agent?.activateSkillManually) {
        return { handled: true, response: "✗ Active runtime does not support manual skill activation.\n" };
      }
      const res = agent.activateSkillManually(target);
      if (!res.ok) {
        return { handled: true, response: `✗ ${res.error || `Unable to activate '${target}'`}\n` };
      }
      return {
        handled: true,
        response: res.alreadyActive
          ? `ℹ Skill '${res.skill?.name ?? target}' is already active in this session.\n`
          : `✓ Activated skill '${res.skill?.name ?? target}' for this session.\n`
      };
    }

    if (sub === "deactivate") {
      if (!target) {
        return { handled: true, response: "✗ Usage: /skill deactivate <skill-name>\n" };
      }
      if (!agent?.deactivateSkill) {
        return { handled: true, response: "✗ Active runtime does not support skill deactivation.\n" };
      }
      const removed = agent.deactivateSkill(target);
      return {
        handled: true,
        response: removed
          ? `✓ Deactivated skill '${target}'.\n`
          : `ℹ Skill '${target}' is not currently active.\n`
      };
    }

    return {
      handled: true,
      response:
        "✗ Unknown /skill subcommand. Usage: /skill [list | inspect <name> | activate <name> | deactivate <name> | validate [path]]\n"
    };
  }

  // Dynamic /<skill-name> [task] invocation for user-invocable skills
  const slug = normalizedCmd.slice(1);
  const directSkill = registry?.get(slug);
  if (directSkill && directSkill.userInvocable !== false) {
    agent?.activateSkillManually?.(directSkill.name);
    const trimmedArg = arg.trim();
    if (!trimmedArg) {
      return {
        handled: true,
        response: `✓ Activated skill '${directSkill.name}'. Type your request or run /${directSkill.name} <request>.\n`
      };
    }
    return {
      handled: true,
      forwardPrompt: `[Applied skill /${directSkill.name}]\n${trimmedArg}`
    };
  }

  return { handled: false };
}
