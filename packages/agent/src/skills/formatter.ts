import type { Skill, SkillExample } from "./types.js";
import { estimateTokens } from "../optimization/estimator.js";
import { neutralizeFenceTags } from "../context/toolResultSanitizer.js";

export interface SkillContextDiagnostics {
  activeSkills: string[];
  estimatedTokens: number;
  budget: number;
  wasReduced: boolean;
  sectionsRemoved: Array<{ skill: string; section: string }>;
}

export interface FormattedSkillContext {
  content: string;
  diagnostics: SkillContextDiagnostics;
}

export interface SkillContextFormatterOptions {
  maxTokens?: number;
}

export interface SkillCatalogFormatOptions {
  maxChars?: number;
}

const DEFAULT_MAX_CATALOG_CHARS = 16_000;

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\r\n]+/g, " ");
}

function sanitizeSkillCatalogText(value: string): string {
  return neutralizeFenceTags(value)
    .replace(/<\/?(?:available_skills|recommended_skills|skill_content|skill_resources|skill|description)\b/gi, (m) => `&lt;${m.slice(1)}`);
}

/**
 * Formats Tier 1 progressive disclosure metadata (<available_skills> and optional
 * <recommended_skills> hints) within a bounded listing character budget.
 */
export function formatSkillCatalogBlock(
  skills: Skill[],
  recommendedSkills: Skill[] = [],
  options: SkillCatalogFormatOptions = {}
): string {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CATALOG_CHARS;
  const invocable = skills.filter((s) => s.disableModelInvocation !== true);
  if (invocable.length === 0) {
    return "";
  }

  const headerLines = [
    "## Available Skills",
    "",
    "Call `activate_skill` with a skill `name` before editing files or executing workflows in that domain. Only load skills relevant to the current task.",
    "",
    "<available_skills>"
  ];

  const entries: string[] = [];
  let runningChars = headerLines.join("\n").length + "\n</available_skills>".length + 250;

  for (const skill of invocable) {
    const attrs: string[] = [
      `name="${escapeXmlAttr(skill.name)}"`,
      `category="${escapeXmlAttr(skill.category)}"`
    ];
    if (skill.paths && skill.paths.length > 0) {
      attrs.push(`paths="${escapeXmlAttr(skill.paths.join(","))}"`);
    }
    if (skill.contextMode === "fork") {
      attrs.push(`context="fork"`);
    }
    if (skill.resources && skill.resources.length > 0) {
      attrs.push(`resources="${skill.resources.length}"`);
    }
    const desc = sanitizeSkillCatalogText(skill.description.trim());
    const entry = `<skill ${attrs.join(" ")}>\n  <description>${desc}</description>\n</skill>`;

    if (runningChars + entry.length + 1 > maxChars && entries.length > 0) {
      break;
    }
    entries.push(entry);
    runningChars += entry.length + 1;
  }

  const sections: string[] = [
    ...headerLines,
    ...entries,
    "</available_skills>"
  ];

  const validRecommended = recommendedSkills.filter(
    (s) => s.disableModelInvocation !== true && invocable.some((inv) => inv.name === s.name)
  );
  if (validRecommended.length > 0) {
    const recNames = validRecommended.slice(0, 2).map((s) => `\`${s.name}\``).join(", ");
    sections.push(
      "",
      "<recommended_skills>",
      `Likely relevant for this request: ${recNames}. Call \`activate_skill\` if the task touches these areas.`,
      "</recommended_skills>"
    );
  }

  return sections.join("\n");
}

export class SkillContextFormatter {
  private readonly maxTokens: number;

  constructor(options?: SkillContextFormatterOptions) {
    // Default context budget of 6000 tokens
    this.maxTokens = options?.maxTokens ?? 6000;
  }

  public estimateTokens(text: string): number {
    return estimateTokens(text);
  }

  public format(skills: Skill[]): FormattedSkillContext {
    if (skills.length === 0) {
      return {
        content: "",
        diagnostics: {
          activeSkills: [],
          estimatedTokens: 0,
          budget: this.maxTokens,
          wasReduced: false,
          sectionsRemoved: []
        }
      };
    }

    // Clone data to allow independent mutation (dropping sections)
    const representations = skills.map((s) => {
      const hasStructuredSections =
        (s.rules?.length ?? 0) > 0 ||
        (s.workflow?.length ?? 0) > 0 ||
        (s.antiPatterns?.length ?? 0) > 0 ||
        (s.examples?.length ?? 0) > 0 ||
        (s.instructions.length > 0 &&
          !(s.instructions.length === 1 && s.instructions[0] === s.description));

      return {
        name: s.name,
        description: s.description,
        instructions: [...(s.instructions || [])],
        workflow: [...(s.workflow || [])],
        rules: [...(s.rules || [])],
        antiPatterns: [...(s.antiPatterns || [])],
        examples: [...(s.examples || [])],
        fallbackRawBody: !hasStructuredSections && s.rawBody ? s.rawBody : undefined
      };
    });

    const diagnostics: SkillContextDiagnostics = {
      activeSkills: skills.map((s) => s.name),
      estimatedTokens: 0,
      budget: this.maxTokens,
      wasReduced: false,
      sectionsRemoved: []
    };

    let content = this.render(representations);
    let tokens = this.estimateTokens(content);

    const steps = [
      // Drop redundant examples
      ...representations.map((_rep, index) => () => {
        const target = representations[representations.length - 1 - index];
        if (target.examples.length > 1) {
          const removedCount = target.examples.length - 1;
          target.examples = [target.examples[0]];
          diagnostics.sectionsRemoved.push({
            skill: target.name,
            section: `redundant-examples (${removedCount})`
          });
          return true;
        }
        return false;
      }),
      // Drop ALL examples
      ...representations.map((_rep, index) => () => {
        const target = representations[representations.length - 1 - index];
        if (target.examples.length > 0) {
          target.examples = [];
          diagnostics.sectionsRemoved.push({ skill: target.name, section: "examples" });
          return true;
        }
        return false;
      }),
      // Drop description
      ...representations.map((_rep, index) => () => {
        const target = representations[representations.length - 1 - index];
        if (target.description) {
          target.description = "";
          diagnostics.sectionsRemoved.push({ skill: target.name, section: "description" });
          return true;
        }
        return false;
      }),
      // Drop instructions
      ...representations.map((_rep, index) => () => {
        const target = representations[representations.length - 1 - index];
        if (target.instructions.length > 0) {
          target.instructions = [];
          diagnostics.sectionsRemoved.push({ skill: target.name, section: "instructions" });
          return true;
        }
        return false;
      })
    ];

    for (const step of steps) {
      if (tokens <= this.maxTokens) break;
      const reduced = step();
      if (reduced) {
        diagnostics.wasReduced = true;
        content = this.render(representations);
        tokens = this.estimateTokens(content);
      }
    }

    diagnostics.estimatedTokens = tokens;

    return {
      content,
      diagnostics
    };
  }

  private render(
    reps: Array<{
      name: string;
      description: string;
      instructions: string[];
      workflow: string[];
      rules: string[];
      antiPatterns: string[];
      examples: SkillExample[];
      fallbackRawBody?: string;
    }>
  ): string {
    const blocks = reps.map((rep) => {
      const lines = [`### Skill: ${rep.name}`];

      if (rep.description) {
        lines.push(rep.description);
      }

      if (rep.fallbackRawBody) {
        lines.push(`\n${rep.fallbackRawBody}`);
        return lines.join("\n");
      }

      if (rep.rules && rep.rules.length > 0) {
        lines.push(`\n#### Rules`);
        rep.rules.forEach((r: string) => lines.push(`- ${r}`));
      }

      if (rep.workflow && rep.workflow.length > 0) {
        lines.push(`\n#### Workflow`);
        rep.workflow.forEach((w: string) => lines.push(`- ${w}`));
      }

      if (rep.antiPatterns && rep.antiPatterns.length > 0) {
        lines.push(`\n#### Anti-Patterns`);
        rep.antiPatterns.forEach((ap: string) => lines.push(`- ${ap}`));
      }

      if (rep.instructions && rep.instructions.length > 0) {
        lines.push(`\n#### Instructions`);
        rep.instructions.forEach((inst: string) => lines.push(`- ${inst}`));
      }

      if (rep.examples && rep.examples.length > 0) {
        lines.push(`\n#### Examples`);
        rep.examples.forEach((ex: SkillExample) => {
          lines.push(`\n**${ex.title}**`);
          if (ex.description) lines.push(ex.description);
          lines.push(`\`\`\`\n${ex.example}\n\`\`\``);
        });
      }

      return lines.join("\n");
    });

    return `## Active FeCode Skills\n\n${blocks.join("\n\n---\n\n")}`;
  }
}
