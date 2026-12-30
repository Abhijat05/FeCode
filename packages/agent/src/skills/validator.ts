import * as fs from "fs/promises";
import * as fsSync from "fs";
import * as path from "path";
import { parseSkillMarkdown } from "./parser.js";
import { formatSkillCatalogBlock } from "./formatter.js";
import type { Skill, SkillCategory } from "./types.js";
import { resolveSafePath } from "../tools/pathUtils.js";

const VALID_SKILL_NAME_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SKILL_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
const RECOMMENDED_MAX_BODY_LINES = 300;
const CATALOG_BUDGET_CHARS = 16000;

const KNOWN_CATEGORIES = new Set<SkillCategory>([
  "frontend",
  "design",
  "layout",
  "framework",
  "styling",
  "testing",
  "verification",
  "accessibility",
  "performance",
  "debugging",
  "quality",
  "security",
  "architecture",
  "language",
  "meta"
]);

export interface SkillValidationResult {
  ok: boolean;
  skillName?: string;
  filePath?: string;
  errors: string[];
  warnings: string[];
  skill?: Skill;
}

export interface SkillCollectionValidationResult {
  ok: boolean;
  results: SkillValidationResult[];
  errors: string[];
  warnings: string[];
  catalogChars: number;
}

function isBoundaryIdentChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function isResourcePathChar(code: number): boolean {
  return (
    isBoundaryIdentChar(code) ||
    code === 46 || // .
    code === 45 || // -
    code === 47 // /
  );
}

function extractRelativeResourceLinks(body: string): string[] {
  const found = new Set<string>();
  const prefixes = ["references/", "scripts/", "assets/"];

  for (const prefix of prefixes) {
    let searchFrom = 0;
    while (searchFrom < body.length) {
      const idx = body.indexOf(prefix, searchFrom);
      if (idx === -1) break;

      const prevCode = idx > 0 ? body.charCodeAt(idx - 1) : -1;
      if (prevCode !== -1 && (isBoundaryIdentChar(prevCode) || prevCode === 47)) {
        searchFrom = idx + prefix.length;
        continue;
      }

      let end = idx + prefix.length;
      while (end < body.length && isResourcePathChar(body.charCodeAt(end))) {
        end++;
      }
      while (end > idx + prefix.length && (body[end - 1] === "." || body[end - 1] === "/")) {
        end--;
      }

      if (end > idx + prefix.length) {
        found.add(body.slice(idx, end));
      }
      searchFrom = end;
    }
  }

  return Array.from(found);
}

/**
 * Validates a parsed Skill instance against the open Agent Skills specification
 * and FeCode safety/budget constraints.
 */
export function validateSkillDefinition(
  skill: Skill,
  options: { dirName?: string; filePath?: string; verifyResourcesOnDisk?: boolean } = {}
): SkillValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [...(skill.warnings ?? [])];

  const name = skill.name?.trim() || "";
  if (!name) {
    errors.push("Skill frontmatter is missing required 'name'.");
  } else {
    if (name.length > MAX_SKILL_NAME_LENGTH) {
      errors.push(`Skill name '${name}' exceeds ${MAX_SKILL_NAME_LENGTH} characters.`);
    }
    if (!VALID_SKILL_NAME_REGEX.test(name)) {
      warnings.push(
        `Skill name '${name}' should be lowercase kebab-case matching ^[a-z0-9]+(?:-[a-z0-9]+)*$.`
      );
    }
    if (options.dirName && options.dirName !== name) {
      warnings.push(
        `Skill name '${name}' does not match parent directory '${options.dirName}'.`
      );
    }
  }

  const description = skill.description?.trim() || "";
  if (!description) {
    errors.push("Skill frontmatter is missing required 'description'.");
  } else {
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      errors.push(
        `Skill description (${description.length} chars) exceeds ${MAX_DESCRIPTION_LENGTH} characters.`
      );
    } else if (description.length < 24) {
      warnings.push(
        `Skill description is very short (${description.length} chars); add clearer activation conditions.`
      );
    }
  }

  if (!KNOWN_CATEGORIES.has(skill.category)) {
    errors.push(`Unsupported skill category '${String(skill.category)}'.`);
  }

  if (!skill.version || !/^\d+\.\d+\.\d+/.test(skill.version)) {
    warnings.push(`Skill version '${skill.version ?? ""}' does not follow semver (e.g., 1.0.0).`);
  }

  const bodySource = skill.rawBody || skill.instructions.join("\n");
  if (!bodySource.trim()) {
    errors.push("Skill contains no body instructions.");
  } else {
    const lineCount = bodySource.split("\n").length;
    if (lineCount > RECOMMENDED_MAX_BODY_LINES) {
      warnings.push(
        `Skill body is ${lineCount} lines (recommended <= ${RECOMMENDED_MAX_BODY_LINES}); consider splitting lookup material into references/.`
      );
    }
  }

  if (
    skill.disableModelInvocation !== true &&
    !skill.activation?.notWhen?.length &&
    !/\bdo not use\b|\bwhen not to use\b|\bnot for\b/i.test(`${description}\n${bodySource}`)
  ) {
    warnings.push(
      "Add negative boundaries ('Do not use for...' or '## When not to use') to avoid false-positive recommendations."
    );
  }

  if (options.verifyResourcesOnDisk !== false && skill.baseDir) {
    const links = extractRelativeResourceLinks(bodySource);
    for (const rel of links) {
      const safe = resolveSafePath(skill.baseDir, rel);
      if ("error" in safe) {
        errors.push(`Referenced resource path '${rel}' escapes skill directory '${skill.baseDir}'.`);
        continue;
      }
      if (!fsSync.existsSync(safe.targetPath)) {
        errors.push(`Referenced resource '${rel}' does not exist under '${skill.baseDir}'.`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    skillName: name || undefined,
    filePath: options.filePath,
    errors: Array.from(new Set(errors)),
    warnings: Array.from(new Set(warnings)),
    skill
  };
}

/**
 * Parses and validates a SKILL.md file from disk.
 */
export async function validateSkillFile(filePath: string): Promise<SkillValidationResult> {
  const resolved = path.resolve(filePath);
  const dirPath = path.dirname(resolved);
  const dirName = path.basename(dirPath);

  let raw: string;
  try {
    raw = await fs.readFile(resolved, "utf-8");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      filePath: resolved,
      errors: [`Unable to read skill file '${resolved}': ${msg}`],
      warnings: []
    };
  }

  let parsed: Skill;
  try {
    parsed = parseSkillMarkdown(raw, { dirName });
    parsed.baseDir = dirPath;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      filePath: resolved,
      errors: [msg],
      warnings: []
    };
  }

  return validateSkillDefinition(parsed, {
    dirName,
    filePath: resolved,
    verifyResourcesOnDisk: true
  });
}

/**
 * Validates all skills in a collection plus duplicate-name and Tier 1 catalog budget checks.
 */
export function validateSkillCollection(
  skills: Skill[],
  options: { maxCatalogChars?: number } = {}
): SkillCollectionValidationResult {
  const maxCatalogChars = options.maxCatalogChars ?? CATALOG_BUDGET_CHARS;
  const results = skills.map((skill) =>
    validateSkillDefinition(skill, {
      dirName: skill.baseDir ? path.basename(skill.baseDir) : undefined,
      verifyResourcesOnDisk: Boolean(skill.baseDir)
    })
  );

  const collectionErrors: string[] = [];
  const collectionWarnings: string[] = [];
  const seen = new Set<string>();
  for (const skill of skills) {
    if (seen.has(skill.name)) {
      collectionErrors.push(`Duplicate skill name detected in collection: '${skill.name}'.`);
    }
    seen.add(skill.name);
  }

  const catalog = formatSkillCatalogBlock(skills, [], { maxChars: maxCatalogChars });
  const invocableCount = skills.filter((s) => s.disableModelInvocation !== true).length;
  const includedCount = (catalog.match(/<skill\b/g) || []).length;
  if (includedCount < invocableCount) {
    collectionWarnings.push(
      `Catalog truncated ${invocableCount - includedCount} of ${invocableCount} model-invocable skills within ${maxCatalogChars}-char ceiling.`
    );
  }

  const ok =
    collectionErrors.length === 0 && results.every((r) => r.ok);

  return {
    ok,
    results,
    errors: collectionErrors,
    warnings: collectionWarnings,
    catalogChars: catalog.length
  };
}
