export type SkillCategory =
  | "frontend"
  | "framework"
  | "styling"
  | "testing"
  | "accessibility"
  | "architecture"
  | "design"
  | "quality"
  | "debugging"
  | "layout"
  | "performance"
  | "verification"
  | "language"
  | "security"
  | "meta";

export type SkillSourceScope = "workspace" | "ancestor" | "user" | "builtin";

export type SkillContextMode = "inline" | "fork";

export interface SkillExample {
  title: string;
  description?: string;
  example: string;
}

export interface SkillReference {
  name: string;
  path: string;
  description?: string;
}

export interface SkillActivation {
  when: string[];
  notWhen?: string[];
}

export interface Skill {
  name: string;
  description: string;
  category: SkillCategory;
  version: string;

  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  paths?: string[];
  disableModelInvocation?: boolean;
  userInvocable?: boolean;
  contextMode?: SkillContextMode;
  capabilities?: string[];

  activation?: SkillActivation;

  /**
   * Core instructions for the skill.
   */
  instructions: string[];

  /**
   * Step-by-step workflow guidelines.
   */
  workflow?: string[];

  /**
   * Mandatory rules for the skill.
   */
  rules?: string[];

  /**
   * Anti-patterns or tropes to avoid.
   */
  antiPatterns?: string[];

  /**
   * Practical usage examples.
   */
  examples?: SkillExample[];

  /**
   * Reference file paths or documentation metadata.
   */
  references?: SkillReference[];

  /**
   * Full stripped markdown body after YAML frontmatter for progressive disclosure.
   */
  rawBody?: string;

  /**
   * Absolute directory path containing SKILL.md when loaded from filesystem.
   */
  baseDir?: string;

  /**
   * Discovery precedence scope when loaded via multi-scope discovery.
   */
  sourceScope?: SkillSourceScope;

  /**
   * Relative paths under references/, scripts/, or assets/ inside baseDir.
   */
  resources?: string[];

  /**
   * Non-fatal Agent Skills spec or validation warnings.
   */
  warnings?: string[];
}

export interface SkillRegistry {
  register(skill: Skill): void;
  get(name: string): Skill | undefined;
  list(): Skill[];
  has(name: string): boolean;
}
