import type { Skill, SkillRegistry } from "./types.js";
import type { ProjectContext } from "../project/types.js";

export interface SkillRecommendation {
  skill: Skill;
  score: number;
}

export interface RecommendSkillsOptions {
  request: string;
  registry: SkillRegistry;
  projectContext?: ProjectContext;
  activeFiles?: string[];
  maxResults?: number;
}

const MAX_DEFAULT = 3;

function matchGlobSegment(text: string, pat: string): boolean {
  let ti = 0;
  let pi = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (ti < text.length) {
    if (pi < pat.length && (pat[pi] === "?" || pat[pi] === text[ti])) {
      ti++;
      pi++;
    } else if (pi < pat.length && pat[pi] === "*") {
      starIdx = pi;
      matchIdx = ti;
      pi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx++;
      ti = matchIdx;
    } else {
      return false;
    }
  }

  while (pi < pat.length && pat[pi] === "*") {
    pi++;
  }
  return pi === pat.length;
}

export function matchesSkillPathGlob(filePath: string, pattern: string): boolean {
  const normPath = filePath.replace(/\\/g, "/").replace(/^\.\//, "").trim().toLowerCase();
  const normPattern = pattern.replace(/\\/g, "/").replace(/^\.\//, "").trim().toLowerCase();
  if (!normPath || !normPattern) return false;

  const pathSegs = normPath.split("/");
  const patSegs = normPattern.split("/");

  let si = 0;
  let pi = 0;
  let starSegIdx = -1;
  let matchSegIdx = 0;

  while (si < pathSegs.length) {
    if (pi < patSegs.length && patSegs[pi] === "**") {
      starSegIdx = pi;
      matchSegIdx = si;
      pi++;
    } else if (pi < patSegs.length && matchGlobSegment(pathSegs[si]!, patSegs[pi]!)) {
      si++;
      pi++;
    } else if (starSegIdx !== -1) {
      pi = starSegIdx + 1;
      matchSegIdx++;
      si = matchSegIdx;
    } else {
      return false;
    }
  }

  while (pi < patSegs.length && patSegs[pi] === "**") {
    pi++;
  }
  return pi === patSegs.length;
}

// ─── Normalisation ────────────────────────────────────────────────────────────

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\bcomponents\b/g, "component")
    .replace(/\btests\b/g, "test");
}

function tokenize(text: string): Set<string> {
  return new Set(normalise(text).split(" ").filter((t) => t.length > 0));
}

const LEADING_PATH_WRAPPERS = new Set(["'", '"', "`", "(", "{", "<"]);
const TRAILING_PATH_WRAPPERS = new Set(["'", '"', "`", ")", "}", ">", ",", ".", ":", ";", "!", "?"]);

function isSafeCandidatePathChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 || // _
    code === 46 || // .
    code === 45 || // -
    code === 42 || // *
    code === 47 || // /
    code === 91 || // [
    code === 93 // ]
  );
}

function extractCandidatePathsFromRequest(request: string): string[] {
  const candidates: string[] = [];
  const rawTokens = request.split(/\s+/);

  for (const raw of rawTokens) {
    const normalized = raw.replace(/\\/g, "/");
    let start = 0;
    let end = normalized.length;
    while (start < end && LEADING_PATH_WRAPPERS.has(normalized[start]!)) {
      start++;
    }
    while (end > start && TRAILING_PATH_WRAPPERS.has(normalized[end - 1]!)) {
      end--;
    }
    if (end - start < 3) continue;

    const token = normalized.slice(start, end);
    const slashIdx = token.indexOf("/");
    if (slashIdx <= 0 || slashIdx >= token.length - 1) continue;

    let valid = true;
    for (let i = 0; i < token.length; i++) {
      if (!isSafeCandidatePathChar(token.charCodeAt(i))) {
        valid = false;
        break;
      }
    }
    if (valid) {
      candidates.push(token);
    }
  }

  return candidates;
}

// ─── Strong-signal keyword tables ─────────────────────────────────────────────

const KEYWORD_BOOST: Array<{ keywords: string[]; skillName: string; bonus: number }> = [
  { keywords: ["build", "create", "design", "redesign", "implement", "make", "add", "write", "polished", "new", "settings", "dashboard"], skillName: "frontend-design", bonus: 15 },
  { keywords: ["review", "audit", "assess", "evaluate", "critique"], skillName: "ui-review", bonus: 15 },
  { keywords: ["responsive", "mobile", "viewport", "breakpoint", "narrow", "screen", "widths"], skillName: "responsive-design", bonus: 15 },
  { keywords: ["fix", "debug", "broken", "breaks", "break", "error", "bug", "failing", "doesn", "work", "wrong", "crash", "throws", "throwing", "rendering", "render"], skillName: "frontend-debugging", bonus: 15 },
  { keywords: ["accessible", "accessibility", "a11y", "aria", "reader"], skillName: "accessibility", bonus: 15 },
  { keywords: ["slow", "performance", "optimize", "fast", "speed", "bottleneck"], skillName: "frontend-performance", bonus: 15 },
  { keywords: ["test", "testing", "jest", "vitest", "coverage", "mock"], skillName: "frontend-testing", bonus: 15 },
  { keywords: ["playwright", "browser", "screenshot", "screenshots", "snapshot", "localhost", "hydration", "e2e"], skillName: "browser-verification", bonus: 15 },
  { keywords: ["primitives", "primitive", "variant", "variants", "storybook", "tokens"], skillName: "design-system-components", bonus: 14 },
  { keywords: ["xss", "csp", "sanitize", "sanitization", "csrf", "cors", "cve", "dangerouslysetinnerhtml"], skillName: "frontend-security", bonus: 15 }
];

const CSS_SIGNAL_TOKENS = new Set([
  "css",
  "stylesheet",
  "stylesheets",
  "scss",
  "sass",
  "flexbox",
  "keyframes",
  "oklch",
  "specificity",
  "cascade"
]);

const BACKEND_PENALTY_KEYWORDS = [
  "database",
  "postgres",
  "postgresql",
  "sql",
  "migration",
  "backend",
  "middleware",
  "worker",
  "server",
  "docker"
];

const FRONTEND_ACTION_VERBS = new Set(["build", "create", "implement", "make", "add", "write", "refactor", "update", "fix", "change", "new", "design", "style", "redesign"]);

function phraseWordMatchCount(phrase: string, requestTokens: Set<string>): number {
  const phraseTokens = tokenize(phrase);
  if (phraseTokens.size === 0) return 0;
  let matched = 0;
  for (const t of phraseTokens) {
    if (requestTokens.has(t)) matched++;
  }
  return matched;
}

function phraseScore(phrase: string, requestTokens: Set<string>): number {
  const phraseTokens = tokenize(phrase);
  const total = phraseTokens.size;
  if (total === 0) return 0;
  const matched = phraseWordMatchCount(phrase, requestTokens);
  if (matched === 0) return 0;
  return matched / total;
}

// ─── Scoring Constants ────────────────────────────────────────────────────────

const SCORE_EXACT_NAME = 10;
const SCORE_NAME_WORD = 4;
const SCORE_ACTIVATION_WHEN = 8;
const SCORE_DESCRIPTION = 2;
const SCORE_INSTRUCTION = 1;
const SCORE_NOT_WHEN_PENALTY = -10;
const SCORE_FRAMEWORK_MATCH = 4;
const SCORE_PATH_GLOB_MATCH = 6;

const FRAMEWORK_SKILL_MAP: Record<string, string[]> = {
  react: ["react"],
  next: ["react", "nextjs"],
  vue: ["vue"],
  nuxt: ["vue"],
  svelte: ["svelte"],
  sveltekit: ["svelte"]
};

const FRAMEWORK_CATEGORIES = new Set(["framework", "styling"]);

function scoreSkill(
  skill: Skill,
  requestTokens: Set<string>,
  projectContext?: ProjectContext,
  candidatePaths: string[] = [],
  normalizedRequest: string = ""
): number {
  if (skill.disableModelInvocation === true) {
    return 0;
  }

  let score = 0;

  const isFrameworkCategory = FRAMEWORK_CATEGORIES.has(skill.category);
  const nameTokens = tokenize(normalise(skill.name));
  const hasNameMention = [...nameTokens].some((t) => requestTokens.has(t));
  const isProjectFrameworkMatch =
    (projectContext?.framework &&
      (FRAMEWORK_SKILL_MAP[projectContext.framework] ?? []).includes(skill.name)) ||
    (projectContext?.styling && projectContext.styling.includes(skill.name));

  const hasPathMatch = Boolean(
    skill.paths &&
      skill.paths.length > 0 &&
      candidatePaths.some((filePath) =>
        skill.paths!.some((glob) => matchesSkillPathGlob(filePath, glob))
      )
  );

  const hasCssSignal =
    skill.name === "css" &&
    !projectContext?.styling?.includes("tailwind") &&
    [...requestTokens].some((t) => CSS_SIGNAL_TOKENS.has(t));

  if (
    isFrameworkCategory &&
    !hasNameMention &&
    !isProjectFrameworkMatch &&
    !hasPathMatch &&
    !hasCssSignal
  ) {
    return 0;
  }

  if (skill.name === "ui-review") {
    const isCodeAudit =
      requestTokens.has("codebase") ||
      requestTokens.has("repo") ||
      requestTokens.has("repository") ||
      ((requestTokens.has("bug") || requestTokens.has("bugs")) && !requestTokens.has("ui"));
    if (isCodeAudit) {
      return 0;
    }
  }

  for (const entry of KEYWORD_BOOST) {
    if (entry.skillName === skill.name) {
      const matched = entry.keywords.some((kw) => requestTokens.has(kw));
      if (matched) score += entry.bonus;
    }
  }

  const allNameTokensPresent = nameTokens.size > 0 && [...nameTokens].every((t) => requestTokens.has(t));
  if (allNameTokensPresent) {
    score += SCORE_EXACT_NAME;
  } else {
    for (const t of nameTokens) {
      if (requestTokens.has(t)) {
        score += SCORE_NAME_WORD * (1 / nameTokens.size);
      }
    }
  }

  if (skill.activation?.when) {
    for (const phrase of skill.activation.when) {
      const ps = phraseScore(phrase, requestTokens);
      if (ps > 0) {
        score += SCORE_ACTIVATION_WHEN * ps;
      }
    }
  }

  if (skill.activation?.notWhen) {
    for (const phrase of skill.activation.notWhen) {
      const ps = phraseScore(phrase, requestTokens);
      if (ps > 0) {
        score += SCORE_NOT_WHEN_PENALTY * ps;
      }
    }
  }

  const descTokens = tokenize(skill.description);
  for (const t of descTokens) {
    if (requestTokens.has(t) && t.length > 3) {
      score += SCORE_DESCRIPTION * (1 / descTokens.size);
    }
  }

  for (const inst of skill.instructions) {
    const instTokens = tokenize(inst);
    for (const t of instTokens) {
      if (requestTokens.has(t) && t.length > 4) {
        score += SCORE_INSTRUCTION * (1 / instTokens.size);
        break;
      }
    }
  }

  if (isProjectFrameworkMatch) {
    score += SCORE_FRAMEWORK_MATCH;
    if ([...requestTokens].some((t) => FRONTEND_ACTION_VERBS.has(t))) {
      score += 2;
    }
  }

  if (hasPathMatch) {
    score += SCORE_PATH_GLOB_MATCH;
  }

  const isFrontendServerConstruct =
    /\bserver\s+(?:component|components|action|actions|rendering)\b/i.test(
      normalizedRequest
    );
  const hasBackendKeywords = BACKEND_PENALTY_KEYWORDS.some((kw) => {
    if (kw === "server") {
      return requestTokens.has("server") && !isFrontendServerConstruct;
    }
    return requestTokens.has(kw);
  });
  if (hasBackendKeywords) {
    score -= 30;
  }

  return score;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function recommendSkillsFromRequest(options: RecommendSkillsOptions): SkillRecommendation[] {
  const { request, registry, projectContext, activeFiles = [], maxResults = MAX_DEFAULT } = options;
  const normalizedRequest = normalise(request);
  const requestTokens = tokenize(request);
  const candidatePaths = Array.from(
    new Set([...activeFiles, ...extractCandidatePathsFromRequest(request)])
  );

  const scored: SkillRecommendation[] = [];

  for (const skill of registry.list()) {
    const score = scoreSkill(
      skill,
      requestTokens,
      projectContext,
      candidatePaths,
      normalizedRequest
    );
    if (score > 0) {
      scored.push({ skill, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.skill.name.localeCompare(b.skill.name);
  });

  return scored.slice(0, maxResults);
}
