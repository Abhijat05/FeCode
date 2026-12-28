import type {
  Skill,
  SkillCategory,
  SkillContextMode,
  SkillExample,
  SkillReference
} from "./types.js";

const VALID_CATEGORIES = new Set<SkillCategory>([
  "frontend",
  "framework",
  "styling",
  "testing",
  "accessibility",
  "architecture",
  "design",
  "quality",
  "debugging",
  "layout",
  "performance",
  "verification",
  "language",
  "security",
  "meta"
]);

export interface ParsedFrontmatterData {
  name?: string;
  description?: string;
  category?: string;
  version?: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  paths?: string[];
  disableModelInvocation?: boolean;
  userInvocable?: boolean;
  context?: SkillContextMode | string;
  capabilities?: string[];
}

export interface ParseSkillOptions {
  dirName?: string;
}

function stripMatchingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseBooleanValue(raw: string): boolean | undefined {
  const normalized = stripMatchingQuotes(raw).toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return undefined;
}

function parseInlineArray(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
    return [];
  }
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  return inner
    .split(",")
    .map((part) => stripMatchingQuotes(part))
    .filter((part) => part.length > 0);
}

function parseBlockScalar(
  lines: string[],
  startIndex: number,
  indicator: string
): { value: string; nextIndex: number } {
  const folded = indicator.startsWith(">");
  const collected: string[] = [];
  let minIndent: number | undefined;
  let idx = startIndex;

  while (idx < lines.length) {
    const line = lines[idx];
    if (line.trim().length === 0) {
      collected.push("");
      idx++;
      continue;
    }
    const indentMatch = line.match(/^(\s+)/);
    if (!indentMatch) {
      break;
    }
    const indent = indentMatch[1].length;
    if (minIndent === undefined) {
      minIndent = indent;
    } else if (indent < minIndent) {
      break;
    }
    collected.push(line.slice(Math.min(indent, minIndent)));
    idx++;
  }

  // Trim trailing empty lines
  while (collected.length > 0 && collected[collected.length - 1] === "") {
    collected.pop();
  }

  if (!folded) {
    return { value: collected.join("\n").trim(), nextIndex: idx };
  }

  // Folded scalar (> / >-): join consecutive non-empty lines with spaces; preserve paragraph breaks
  const paragraphs: string[] = [];
  let currentPara: string[] = [];
  for (const part of collected) {
    if (part === "") {
      if (currentPara.length > 0) {
        paragraphs.push(currentPara.join(" "));
        currentPara = [];
      }
    } else {
      currentPara.push(part.trim());
    }
  }
  if (currentPara.length > 0) {
    paragraphs.push(currentPara.join(" "));
  }

  return { value: paragraphs.join("\n").trim(), nextIndex: idx };
}

function parseIndentedList(
  lines: string[],
  startIndex: number
): { items: string[]; nextIndex: number } {
  const items: string[] = [];
  let idx = startIndex;

  while (idx < lines.length) {
    const line = lines[idx];
    if (line.trim().length === 0) {
      idx++;
      continue;
    }
    const match = line.match(/^\s+-\s*(.+)$/);
    if (!match) {
      break;
    }
    const item = stripMatchingQuotes(match[1]);
    if (item.length > 0) {
      items.push(item);
    }
    idx++;
  }

  return { items, nextIndex: idx };
}

function parseIndentedMap(
  lines: string[],
  startIndex: number
): { map: Record<string, string>; nextIndex: number } {
  const map: Record<string, string> = {};
  let idx = startIndex;

  while (idx < lines.length) {
    const line = lines[idx];
    if (line.trim().length === 0) {
      idx++;
      continue;
    }
    if (!/^\s+/.test(line)) {
      break;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) {
      idx++;
      continue;
    }
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx > 0) {
      const subKey = trimmed.slice(0, colonIdx).trim();
      const subVal = stripMatchingQuotes(trimmed.slice(colonIdx + 1));
      if (subKey) {
        map[subKey] = subVal;
      }
    }
    idx++;
  }

  return { map, nextIndex: idx };
}

export function parseFrontmatter(content: string): {
  frontmatter: ParsedFrontmatterData;
  body: string;
} {
  const trimmed = content.trimStart();
  if (!trimmed.startsWith("---")) {
    throw new Error("Invalid SKILL.md: Frontmatter starting delimiter '---' not found.");
  }

  const match = trimmed.slice(3).match(/\r?\n---\r?\n?/);
  if (!match || match.index === undefined) {
    throw new Error("Invalid SKILL.md: Frontmatter ending delimiter '---' not found.");
  }

  const endMatchIndex = match.index + 3;
  const yamlBlock = trimmed.slice(3, endMatchIndex).trim();
  const body = trimmed.slice(endMatchIndex + match[0].length).trim();

  const frontmatter: ParsedFrontmatterData = {};
  const lines = yamlBlock.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i++;
      continue;
    }

    // Only parse top-level keys here; nested lines are consumed by block helpers
    if (/^\s+/.test(line)) {
      i++;
      continue;
    }

    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) {
      i++;
      continue;
    }

    const key = line.slice(0, colonIdx).trim();
    const rawValue = line.slice(colonIdx + 1).trim();

    if (key === "metadata" && rawValue === "") {
      const { map, nextIndex } = parseIndentedMap(lines, i + 1);
      if (Object.keys(map).length > 0) {
        frontmatter.metadata = map;
      }
      i = nextIndex;
      continue;
    }

    if ((key === "paths" || key === "allowed-tools" || key === "capabilities") && rawValue === "") {
      const { items, nextIndex } = parseIndentedList(lines, i + 1);
      if (key === "paths" && items.length > 0) {
        frontmatter.paths = items;
      } else if (key === "allowed-tools" && items.length > 0) {
        frontmatter.allowedTools = items;
      } else if (key === "capabilities" && items.length > 0) {
        frontmatter.capabilities = items;
      }
      i = nextIndex;
      continue;
    }

    let value: string;
    if (/^[|>][+-]?$/.test(rawValue)) {
      const { value: blockVal, nextIndex } = parseBlockScalar(lines, i + 1, rawValue);
      value = blockVal;
      i = nextIndex;
    } else {
      value = stripMatchingQuotes(rawValue);
      i++;
    }

    if (key === "name") frontmatter.name = value;
    else if (key === "description") frontmatter.description = value;
    else if (key === "category") frontmatter.category = value;
    else if (key === "version") frontmatter.version = value;
    else if (key === "license") frontmatter.license = value;
    else if (key === "compatibility") frontmatter.compatibility = value;
    else if (key === "context") frontmatter.context = value;
    else if (key === "disable-model-invocation") {
      frontmatter.disableModelInvocation = parseBooleanValue(value);
    } else if (key === "user-invocable") {
      frontmatter.userInvocable = parseBooleanValue(value);
    } else if (key === "paths") {
      if (rawValue.startsWith("[")) {
        const parsedArr = parseInlineArray(rawValue);
        if (parsedArr.length > 0) frontmatter.paths = parsedArr;
      } else if (value) {
        frontmatter.paths = [value];
      }
    } else if (key === "allowed-tools") {
      if (rawValue.startsWith("[")) {
        const parsedArr = parseInlineArray(rawValue);
        if (parsedArr.length > 0) frontmatter.allowedTools = parsedArr;
      } else if (value) {
        const splitTools = value
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter((t) => t.length > 0);
        if (splitTools.length > 0) frontmatter.allowedTools = splitTools;
      }
    } else if (key === "capabilities") {
      if (rawValue.startsWith("[")) {
        const parsedArr = parseInlineArray(rawValue);
        if (parsedArr.length > 0) frontmatter.capabilities = parsedArr;
      } else if (value) {
        const splitCaps = value
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter((t) => t.length > 0);
        if (splitCaps.length > 0) frontmatter.capabilities = splitCaps;
      }
    }
  }

  return { frontmatter, body };
}

function parseBulletList(content: string): string[] {
  const items: string[] = [];
  const lines = content.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      items.push(trimmed.slice(2).trim());
    } else if (/^\d+\.\s/.test(trimmed)) {
      items.push(trimmed);
    } else if (trimmed.length > 0 && !trimmed.startsWith("#")) {
      items.push(trimmed);
    }
  }

  return items;
}

function parseExamplesSection(content: string): SkillExample[] {
  const examples: SkillExample[] = [];
  const parts = content.split(/^###\s+/m);

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const firstLineEnd = trimmed.indexOf("\n");
    if (firstLineEnd === -1) {
      examples.push({ title: trimmed, example: "" });
    } else {
      const title = trimmed.slice(0, firstLineEnd).trim();
      const exampleText = trimmed.slice(firstLineEnd + 1).trim();
      examples.push({ title, example: exampleText });
    }
  }

  return examples;
}

function parseReferencesSection(content: string): SkillReference[] {
  const references: SkillReference[] = [];
  const lines = content.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Pattern: - Name: path (description) OR - Name: path
    const cleanLine = trimmed.replace(/^[-*]\s*/, "");
    const colonIdx = cleanLine.indexOf(":");
    if (colonIdx > 0) {
      const name = cleanLine.slice(0, colonIdx).trim();
      let rest = cleanLine.slice(colonIdx + 1).trim();
      let description: string | undefined;

      if (rest.endsWith(")")) {
        const openParenIdx = rest.indexOf("(");
        if (openParenIdx !== -1) {
          description = rest.slice(openParenIdx + 1, -1).trim();
          rest = rest.slice(0, openParenIdx).trim();
        }
      }

      references.push({ name, path: rest, description });
    }
  }

  return references;
}

export function parseSkillMarkdown(
  markdownContent: string,
  options: ParseSkillOptions = {}
): Skill {
  const { frontmatter, body } = parseFrontmatter(markdownContent);

  if (!frontmatter.name) throw new Error("Frontmatter field 'name' is required.");
  if (!frontmatter.description) throw new Error("Frontmatter field 'description' is required.");

  const rawCategory = frontmatter.category ?? frontmatter.metadata?.category ?? "frontend";
  const category = rawCategory as SkillCategory;
  if (!VALID_CATEGORIES.has(category)) {
    throw new Error(
      `Invalid category '${rawCategory}'. Must be one of: ${Array.from(VALID_CATEGORIES).join(", ")}`
    );
  }

  const version = frontmatter.version ?? frontmatter.metadata?.version ?? "1.0.0";

  const warnings: string[] = [];
  if (frontmatter.name.length > 64) {
    warnings.push(`Skill name '${frontmatter.name}' exceeds 64 characters (${frontmatter.name.length}).`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name)) {
    warnings.push(`Skill name '${frontmatter.name}' is not lowercase kebab-case.`);
  }
  if (options.dirName && options.dirName !== frontmatter.name) {
    warnings.push(
      `Skill name '${frontmatter.name}' does not match parent directory '${options.dirName}'.`
    );
  }
  if (frontmatter.description.length > 1024) {
    warnings.push(
      `Skill description exceeds 1024 characters (${frontmatter.description.length}).`
    );
  }

  const whenList: string[] = [];
  const notWhenList: string[] = [];
  let instructions: string[] = [];
  let workflow: string[] = [];
  let rules: string[] = [];
  let antiPatterns: string[] = [];
  let examples: SkillExample[] = [];
  let references: SkillReference[] = [];

  // Heading alias map: normalises expressive SKILL.md headings to canonical field names.
  const HEADING_ALIASES: Record<string, string> = {
    "workflow": "workflow",
    "design workflow": "workflow",
    "implementation workflow": "workflow",
    "debugging workflow": "workflow",
    "review workflow": "workflow",
    "process": "workflow",
    "design process": "workflow",
    "debugging process": "workflow",
    "rules": "rules",
    "self-review checklist": "rules",
    "self review checklist": "rules",
    "review checklist": "rules",
    "checklist": "rules",
    "quality checklist": "rules",
    "self-check before producing findings": "rules",
    "avoid": "antiPatterns",
    "avoiding generic ai-generated ui": "antiPatterns",
    "avoiding generic ui": "antiPatterns",
    "anti-patterns": "antiPatterns",
    "antipatterns": "antiPatterns",
    "common mistakes": "antiPatterns",
    "visual quality / ai-slop avoidance": "antiPatterns"
  };

  const sectionBlocks = body.split(/^##\s+/m);

  for (const block of sectionBlocks) {
    const trimmedBlock = block.trim();
    if (!trimmedBlock) continue;

    const firstLineEnd = trimmedBlock.indexOf("\n");
    const heading = (
      firstLineEnd === -1 ? trimmedBlock : trimmedBlock.slice(0, firstLineEnd)
    )
      .trim()
      .toLowerCase();
    const sectionContent = firstLineEnd === -1 ? "" : trimmedBlock.slice(firstLineEnd + 1).trim();
    const canonical = HEADING_ALIASES[heading] ?? heading;

    if (heading === "when to use") {
      whenList.push(...parseBulletList(sectionContent));
    } else if (heading === "when not to use") {
      notWhenList.push(...parseBulletList(sectionContent));
    } else if (heading === "instructions") {
      instructions = parseBulletList(sectionContent);
    } else if (canonical === "workflow") {
      workflow = parseBulletList(sectionContent);
    } else if (canonical === "rules") {
      rules = parseBulletList(sectionContent);
    } else if (canonical === "antiPatterns") {
      antiPatterns = parseBulletList(sectionContent);
    } else if (heading === "examples") {
      examples = parseExamplesSection(sectionContent);
    } else if (heading === "references") {
      references = parseReferencesSection(sectionContent);
    }
  }

  if (instructions.length === 0) {
    instructions = [frontmatter.description];
  }

  const metadataCaps = frontmatter.metadata?.capabilities
    ? frontmatter.metadata.capabilities
        .split(/[\s,]+/)
        .map((c) => c.trim().toLowerCase())
        .filter((c) => c.length > 0)
    : [];
  const topLevelCaps = (frontmatter.capabilities ?? [])
    .map((c) => c.trim().toLowerCase())
    .filter((c) => c.length > 0);
  const mergedCaps = Array.from(new Set([...topLevelCaps, ...metadataCaps]));
  const capabilities = mergedCaps.length > 0 ? mergedCaps : undefined;

  const contextMode: SkillContextMode | undefined =
    frontmatter.context === "fork"
      ? "fork"
      : frontmatter.context === "inline"
        ? "inline"
        : undefined;

  if (frontmatter.context && frontmatter.context !== "fork" && frontmatter.context !== "inline") {
    warnings.push(`Unknown context mode '${frontmatter.context}'; defaulting to inline.`);
  }

  return {
    name: frontmatter.name,
    description: frontmatter.description,
    category,
    version,
    ...(frontmatter.license ? { license: frontmatter.license } : {}),
    ...(frontmatter.compatibility ? { compatibility: frontmatter.compatibility } : {}),
    ...(frontmatter.metadata ? { metadata: frontmatter.metadata } : {}),
    ...(frontmatter.allowedTools ? { allowedTools: frontmatter.allowedTools } : {}),
    ...(frontmatter.paths ? { paths: frontmatter.paths } : {}),
    ...(frontmatter.disableModelInvocation !== undefined
      ? { disableModelInvocation: frontmatter.disableModelInvocation }
      : {}),
    ...(frontmatter.userInvocable !== undefined
      ? { userInvocable: frontmatter.userInvocable }
      : {}),
    ...(contextMode ? { contextMode } : {}),
    ...(capabilities && capabilities.length > 0 ? { capabilities } : {}),
    activation:
      whenList.length > 0 || notWhenList.length > 0
        ? {
            when: whenList,
            notWhen: notWhenList.length > 0 ? notWhenList : undefined
          }
        : undefined,
    instructions,
    workflow: workflow.length > 0 ? workflow : undefined,
    rules: rules.length > 0 ? rules : undefined,
    antiPatterns: antiPatterns.length > 0 ? antiPatterns : undefined,
    examples: examples.length > 0 ? examples : undefined,
    references: references.length > 0 ? references : undefined,
    ...(body.length > 0 ? { rawBody: body } : {}),
    ...(warnings.length > 0 ? { warnings } : {})
  };
}
