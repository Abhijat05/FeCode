import type { ExecutionMode } from "@fecode/models";
import type { ProjectContext } from "../project/types.js";
import type { Skill } from "./types.js";
import type { AgentPolicy } from "../policies/types.js";
import type { TokenOptimizer } from "../optimization/types.js";
import type { ExplorationResult } from "../exploration/types.js";
import { RepositoryExplorationFormatter } from "../exploration/formatter.js";
import type { CodeContextResult } from "../context/types.js";
import { CodeContextFormatter } from "../context/formatter.js";
import { DEFAULT_SYSTEM_PROMPT } from "../systemPrompt.js";
import { SkillContextFormatter, formatSkillCatalogBlock } from "./formatter.js";
import { fenceUntrustedContent } from "../context/toolResultSanitizer.js";

export interface ComposeSystemPromptOptions {
  baseSystemPrompt?: string;
  policies?: AgentPolicy[];
  projectContext?: ProjectContext;
  activeSkills?: Skill[];
  availableSkills?: Skill[];
  recommendedSkills?: Skill[];
  skillDisclosureMode?: "inline" | "progressive";
  tokenOptimizer?: TokenOptimizer;
  activeSkillsContext?: string;
  explorationResult?: ExplorationResult | string;
  codeContext?: CodeContextResult | string;
  strategyGuidance?: string;
  taskKind?: "conceptual" | "git_inspect" | "code_inspect" | "explore" | "verify" | "implement";
  readOnlyTask?: boolean;
  executionMode?: ExecutionMode;
}

export interface ComposedSystemPromptParts {
  system: string;
  staticPrefix: string;
  dynamicSuffix?: string;
}

export function composeSystemPromptParts(
  options: ComposeSystemPromptOptions = {}
): ComposedSystemPromptParts {
  const base = options.baseSystemPrompt || DEFAULT_SYSTEM_PROMPT;
  const staticSections: string[] = [base];
  const dynamicSections: string[] = [];

  if (options.policies && options.policies.length > 0) {
    const isNonMutationTask =
      Boolean(options.readOnlyTask) ||
      options.taskKind === "git_inspect" ||
      options.taskKind === "conceptual" ||
      options.taskKind === "code_inspect" ||
      options.taskKind === "explore" ||
      options.taskKind === "verify";

    const applicablePolicies = options.policies
      .filter((p) => !(isNonMutationTask && p.activation === "on-edit"))
      .slice()
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

    if (applicablePolicies.length > 0) {
      const policyBlocks = applicablePolicies.map((p) => {
        const lines = [`### Policy: ${p.name}`];
        if (p.description) {
          lines.push(p.description);
        }
        if (p.instructions && p.instructions.length > 0) {
          for (const inst of p.instructions) {
            lines.push(`- ${inst}`);
          }
        }
        return lines.join("\n");
      });
      staticSections.push(`## FeCode Agent Policies\n\n${policyBlocks.join("\n\n")}`);
    }
  }

  if (options.projectContext) {
    const ctx = options.projectContext;
    const ctxLines: string[] = [];
    const singleLine = (val: string) => val.replace(/[\r\n]+/g, " ").trim();

    if (ctx.framework) {
      ctxLines.push(
        `- Framework: ${singleLine(ctx.framework)}${ctx.frameworkVersion ? ` (${singleLine(ctx.frameworkVersion)})` : ""}`
      );
    }
    if (ctx.languages && ctx.languages.length > 0) {
      ctxLines.push(`- Languages: ${ctx.languages.map(singleLine).join(", ")}`);
    }
    if (ctx.packageManager) {
      ctxLines.push(`- Package Manager: ${singleLine(ctx.packageManager)}`);
    }
    const omitHeavyVerificationTools =
      options.taskKind === "git_inspect" || options.taskKind === "conceptual";

    if (ctx.buildTool) {
      if (!omitHeavyVerificationTools) {
        ctxLines.push(`- Build Tool: ${singleLine(ctx.buildTool)}`);
      }
    } else if (ctx.buildTools && ctx.buildTools.length > 0 && !omitHeavyVerificationTools) {
      ctxLines.push(`- Build Tool: ${ctx.buildTools.map(singleLine).join(", ")}`);
    }
    if (!omitHeavyVerificationTools && ctx.testing && ctx.testing.length > 0) {
      ctxLines.push(`- Testing: ${ctx.testing.map(singleLine).join(", ")}`);
    }
    if (!omitHeavyVerificationTools && ctx.lintTools && ctx.lintTools.length > 0) {
      ctxLines.push(`- Linting: ${ctx.lintTools.map(singleLine).join(", ")}`);
    }
    if (!omitHeavyVerificationTools && ctx.formatTools && ctx.formatTools.length > 0) {
      ctxLines.push(`- Formatting: ${ctx.formatTools.map(singleLine).join(", ")}`);
    }
    if (ctx.styling && ctx.styling.length > 0) {
      ctxLines.push(`- Styling: ${ctx.styling.map(singleLine).join(", ")}`);
    }
    if (ctx.workspaces && ctx.workspaces.isMonorepo) {
      ctxLines.push(
        `- Workspaces: ${singleLine(ctx.workspaces.type || "monorepo")}${
          ctx.workspaces.packages?.length
            ? ` (${ctx.workspaces.packages.map(singleLine).join(", ")})`
            : ""
        }`
      );
    }
    if (ctx.importantDirectories && ctx.importantDirectories.length > 0) {
      ctxLines.push(
        `- Important Directories: ${ctx.importantDirectories.map(singleLine).join(", ")}`
      );
    } else {
      if (ctx.structure?.sourceDirectories?.length > 0) {
        ctxLines.push(
          `- Source Directories: ${ctx.structure.sourceDirectories.map(singleLine).join(", ")}`
        );
      }
      if (ctx.structure?.componentDirectories?.length > 0) {
        ctxLines.push(
          `- Component Directories: ${ctx.structure.componentDirectories.map(singleLine).join(", ")}`
        );
      }
    }

    if (ctxLines.length > 0) {
      dynamicSections.push(
        `## Project Context\n\n${fenceUntrustedContent(ctxLines.join("\n"), {
          source: "project_context"
        })}`
      );
    }
  }

  if (options.explorationResult) {
    if (typeof options.explorationResult === "string") {
      if (options.explorationResult.trim().length > 0) {
        dynamicSections.push(
          `## Repository Exploration\n\n${fenceUntrustedContent(
            options.explorationResult.trim(),
            { source: "repository_exploration" }
          )}`
        );
      }
    } else {
      const formatter = new RepositoryExplorationFormatter();
      const formatted = formatter.format(options.explorationResult);
      if (formatted.trim().length > 0) {
        dynamicSections.push(formatted.trim());
      }
    }
  }

  if (options.codeContext) {
    if (typeof options.codeContext === "string") {
      if (options.codeContext.trim().length > 0) {
        dynamicSections.push(options.codeContext.trim());
      }
    } else {
      const formatter = new CodeContextFormatter();
      const formatted = formatter.format(options.codeContext);
      if (formatted.trim().length > 0) {
        dynamicSections.push(formatted.trim());
      }
    }
  }

  if (options.activeSkillsContext) {
    dynamicSections.push(options.activeSkillsContext);
  } else if (options.skillDisclosureMode === "progressive") {
    const catalogSkills = options.availableSkills ?? options.activeSkills ?? [];
    const catalog = formatSkillCatalogBlock(
      catalogSkills,
      options.recommendedSkills ?? []
    );
    if (catalog) {
      dynamicSections.push(catalog);
    }
  } else if (options.activeSkills && options.activeSkills.length > 0) {
    const formatter = new SkillContextFormatter();
    const result = formatter.format(options.activeSkills);
    if (options.tokenOptimizer) {
      const optimized = options.tokenOptimizer.optimize({
        text: result.content,
        metadata: { activeSkills: options.activeSkills.map((s) => s.name) }
      });
      dynamicSections.push(optimized.text);
    } else {
      dynamicSections.push(result.content);
    }
  }

  if (options.strategyGuidance && options.strategyGuidance.trim().length > 0) {
    dynamicSections.push(`## Execution Strategy Guidance\n\n${options.strategyGuidance.trim()}`);
  }

  if (options.executionMode === "plan") {
    dynamicSections.push(
      `## Execution Mode: Plan (Read-Only)\n\n` +
        `- You are currently in **Plan mode** (strictly read-only).\n` +
        `- Only read-only inspection tools (\`read_file\`, \`list_directory\`, \`search_files\`) are permitted; file edits and command execution are disabled.\n` +
        `- Explore the relevant files and produce a clear, concrete implementation plan (files to change, step-by-step edits, and verification steps) without claiming any edits were applied. The user can switch to Accept Edits or Auto mode with Shift+Tab when ready to execute.`
    );
  }

  const staticPrefix = staticSections.join("\n\n");
  const dynamicSuffix =
    dynamicSections.length > 0 ? dynamicSections.join("\n\n") : undefined;
  return {
    system: dynamicSuffix ? `${staticPrefix}\n\n${dynamicSuffix}` : staticPrefix,
    staticPrefix,
    dynamicSuffix
  };
}

export function composeSystemPrompt(options: ComposeSystemPromptOptions = {}): string {
  return composeSystemPromptParts(options).system;
}
