import type { Tool, ToolContext, ToolResult } from "@fecode/models";
import type { Skill, SkillRegistry } from "./types.js";
import { neutralizeFenceTags } from "../context/toolResultSanitizer.js";

export interface ActivateSkillInput {
  name: string;
  task?: string;
}

export interface ActivateSkillOutput {
  name: string;
  alreadyActive?: boolean;
  forked?: boolean;
  baseDir?: string;
  resources: string[];
  capabilities?: string[];
  content: string;
}

export type ForkedSkillRunner = (params: {
  skill: Skill;
  task: string;
  cwd: string;
  signal: AbortSignal;
}) => Promise<string>;

export interface ActivateSkillToolOptions {
  skillRegistry: SkillRegistry;
  isAlreadyActive?: (skillName: string) => boolean;
  onActivate?: (skill: Skill) => void;
  forkRunner?: ForkedSkillRunner;
  allowDisabledModelInvocation?: boolean;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\r\n]+/g, " ");
}

function renderSkillBodyFallback(skill: Skill): string {
  if (skill.rawBody && skill.rawBody.trim().length > 0) {
    return skill.rawBody.trim();
  }

  const lines: string[] = [];
  if (skill.description) {
    lines.push(skill.description);
  }
  if (skill.rules && skill.rules.length > 0) {
    lines.push("", "## Rules", ...skill.rules.map((r) => `- ${r}`));
  }
  if (skill.workflow && skill.workflow.length > 0) {
    lines.push("", "## Workflow", ...skill.workflow.map((w) => `- ${w}`));
  }
  if (skill.antiPatterns && skill.antiPatterns.length > 0) {
    lines.push("", "## Anti-Patterns", ...skill.antiPatterns.map((ap) => `- ${ap}`));
  }
  if (skill.instructions && skill.instructions.length > 0) {
    lines.push("", "## Instructions", ...skill.instructions.map((inst) => `- ${inst}`));
  }
  if (skill.examples && skill.examples.length > 0) {
    lines.push("", "## Examples");
    for (const ex of skill.examples) {
      lines.push("", `### ${ex.title}`);
      if (ex.description) lines.push(ex.description);
      lines.push(`\`\`\`\n${ex.example}\n\`\`\``);
    }
  }
  return lines.join("\n").trim();
}

function neutralizeSkillBoundaryTags(str: string): string {
  return neutralizeFenceTags(str).replace(
    /<\/?(?:skill_content|skill_resources)\b/gi,
    (match) => `&lt;${match.slice(1)}`
  );
}

export function formatSkillActivationContent(skill: Skill): string {
  const attrs: string[] = [`name="${escapeXmlAttr(skill.name)}"`];
  if (skill.baseDir) {
    attrs.push(`base_dir="${escapeXmlAttr(skill.baseDir)}"`);
  }
  if (skill.contextMode === "fork") {
    attrs.push(`context="fork"`);
  }
  if (skill.capabilities && skill.capabilities.length > 0) {
    attrs.push(`capabilities="${escapeXmlAttr(skill.capabilities.join(","))}"`);
  }

  const safeBody = neutralizeSkillBoundaryTags(renderSkillBodyFallback(skill));
  const parts: string[] = [
    `<skill_content ${attrs.join(" ")}>`,
    safeBody
  ];

  if (skill.contextMode === "fork") {
    parts.push(
      "",
      "[Note: This skill prefers read-only isolated review (`context: fork`). Do not modify files while performing this audit unless the user later requests edits.]"
    );
  }

  parts.push(`</skill_content>`);

  if (skill.resources && skill.resources.length > 0) {
    const baseHint = skill.baseDir
      ? `Resolve relative paths under '${skill.baseDir}' when calling read_file or execute_command.`
      : "Read listed reference files on demand.";
    parts.push(
      "",
      "<skill_resources>",
      baseHint,
      ...skill.resources.map((r) => `- ${r}`),
      "</skill_resources>"
    );
  }

  return parts.join("\n");
}

export class ActivateSkillTool
  implements Tool<ActivateSkillInput, ActivateSkillOutput> {
  public readonly name = "activate_skill";
  public readonly permissionCategory = "read";
  public readonly description =
    "Load full instructions and resource inventory for an available FeCode skill by name before working in its domain.";
  public readonly inputSchema = {
    type: "object",
    properties: {
      name: {
        type: "string",
        description: "Exact skill name from <available_skills> to activate."
      },
      task: {
        type: "string",
        description:
          "Optional focused task prompt when running a read-only isolated skill (`context: fork`)."
      }
    },
    required: ["name"]
  };

  private readonly skillRegistry: SkillRegistry;
  private readonly isAlreadyActive?: (skillName: string) => boolean;
  private readonly onActivate?: (skill: Skill) => void;
  private readonly forkRunner?: ForkedSkillRunner;
  private readonly allowDisabledModelInvocation: boolean;

  constructor(options: ActivateSkillToolOptions) {
    this.skillRegistry = options.skillRegistry;
    this.isAlreadyActive = options.isAlreadyActive;
    this.onActivate = options.onActivate;
    this.forkRunner = options.forkRunner;
    this.allowDisabledModelInvocation = options.allowDisabledModelInvocation ?? false;
  }

  async execute(
    input: ActivateSkillInput,
    context: ToolContext
  ): Promise<ToolResult<ActivateSkillOutput>> {
    const requestedName = typeof input?.name === "string" ? input.name.trim() : "";
    if (!requestedName) {
      return {
        success: false,
        error: {
          code: "INVALID_ARGUMENT",
          message: "The 'name' argument is required for activate_skill."
        }
      };
    }

    const skill = this.skillRegistry.get(requestedName);
    if (!skill) {
      const available = this.skillRegistry
        .list()
        .filter((s) => s.disableModelInvocation !== true)
        .map((s) => s.name)
        .sort()
        .join(", ");
      return {
        success: false,
        error: {
          code: "NOT_FOUND",
          message: `Skill '${requestedName}' not found. Available skills: ${available || "none"}.`
        }
      };
    }

    if (skill.disableModelInvocation === true && !this.allowDisabledModelInvocation) {
      return {
        success: false,
        error: {
          code: "PERMISSION_DENIED",
          message: `Skill '${skill.name}' disables automatic model invocation (disable-model-invocation: true). Invoke it explicitly via /${skill.name}.`
        }
      };
    }

    if (skill.contextMode === "fork" && input.task && this.forkRunner) {
      const summary = await this.forkRunner({
        skill,
        task: input.task,
        cwd: context.cwd,
        signal: context.signal
      });
      this.onActivate?.(skill);
      return {
        success: true,
        output: {
          name: skill.name,
          forked: true,
          baseDir: skill.baseDir,
          resources: skill.resources ?? [],
          ...(skill.capabilities ? { capabilities: skill.capabilities } : {}),
          content: `<skill_content name="${escapeXmlAttr(skill.name)}" context="fork">\n${neutralizeSkillBoundaryTags(summary)}\n</skill_content>`
        }
      };
    }

    if (this.isAlreadyActive?.(skill.name)) {
      return {
        success: true,
        output: {
          name: skill.name,
          alreadyActive: true,
          baseDir: skill.baseDir,
          resources: skill.resources ?? [],
          ...(skill.capabilities ? { capabilities: skill.capabilities } : {}),
          content: `<skill_content name="${escapeXmlAttr(skill.name)}" status="already_active">Skill '${escapeXmlAttr(skill.name)}' is already active in conversation context.</skill_content>`
        }
      };
    }

    this.onActivate?.(skill);

    return {
      success: true,
      output: {
        name: skill.name,
        baseDir: skill.baseDir,
        resources: skill.resources ?? [],
        ...(skill.capabilities ? { capabilities: skill.capabilities } : {}),
        content: formatSkillActivationContent(skill)
      }
    };
  }
}
