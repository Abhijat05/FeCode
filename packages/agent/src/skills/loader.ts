import * as fs from "fs/promises";
import * as fsSync from "fs";
import * as os from "os";
import * as path from "path";
import { fileURLToPath } from "url";
import { parseFrontmatter, parseSkillMarkdown } from "./parser.js";
import type { Skill, SkillSourceScope } from "./types.js";
import { resolveCanonicalPath, resolveSafePath } from "../tools/pathUtils.js";

const RESOURCE_SUBDIRS = ["references", "scripts", "assets"] as const;
const MAX_RESOURCE_FILES = 100;
const MAX_RESOURCE_DEPTH = 2;
const DEFAULT_MAX_SCAN_DEPTH = 4;
const DEFAULT_MAX_SCAN_DIRS = 2000;

export interface MultiScopeDiscoveryOptions {
  cwd: string;
  homeDir?: string;
  builtinSkillsDir?: string;
  trustWorkspaceSkills?: boolean;
  maxDepth?: number;
  maxDirs?: number;
}

export interface DiscoveredWorkspaceSkillInfo {
  name: string;
  description: string;
  path: string;
  scope: "workspace" | "ancestor";
}

export interface MultiScopeDiscoveryResult {
  skills: Skill[];
  trustedBaseDirs: string[];
  skippedUntrustedWorkspaceSkills: DiscoveredWorkspaceSkillInfo[];
  warnings: string[];
}

function isOwnedRegularDirectory(dirPath: string): boolean {
  try {
    const stat = fsSync.lstatSync(dirPath);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function collectSkillResourcesSync(baseDir: string): string[] {
  const resources: string[] = [];

  const walk = (subRoot: string, currentDir: string, depth: number): void => {
    if (depth > MAX_RESOURCE_DEPTH || resources.length >= MAX_RESOURCE_FILES) {
      return;
    }
    let entries: fsSync.Dirent[];
    try {
      entries = fsSync.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (resources.length >= MAX_RESOURCE_FILES) break;
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(currentDir, entry.name);
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      const safeCheck = resolveSafePath(baseDir, rel);
      if ("error" in safeCheck) {
        continue;
      }

      if (entry.isDirectory()) {
        if (!entry.isSymbolicLink()) {
          walk(subRoot, full, depth + 1);
        }
      } else if (entry.isFile()) {
        resources.push(rel);
      } else if (entry.isSymbolicLink()) {
        try {
          const stat = fsSync.statSync(full);
          if (stat.isFile()) {
            resources.push(rel);
          }
        } catch {
          // Ignore broken symlinks
        }
      }
    }
  };

  for (const subdir of RESOURCE_SUBDIRS) {
    const subPath = path.join(baseDir, subdir);
    try {
      const stat = fsSync.lstatSync(subPath);
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        walk(subPath, subPath, 1);
      }
    } catch {
      // Subdirectory absent
    }
  }

  return resources;
}

function finalizeLoadedSkill(
  skill: Skill,
  skillFilePath: string,
  scope?: SkillSourceScope
): Skill {
  let baseDir = path.dirname(skillFilePath);
  try {
    baseDir = resolveCanonicalPath(baseDir);
  } catch {
    baseDir = path.resolve(baseDir);
  }
  const resources = collectSkillResourcesSync(baseDir);
  return {
    ...skill,
    baseDir,
    ...(scope ? { sourceScope: scope } : {}),
    ...(resources.length > 0 ? { resources } : {})
  };
}

export class SkillLoader {
  getBuiltinSkillsDir(): string {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidate1 = path.resolve(currentDir, "../../skills");
    if (fsSync.existsSync(candidate1)) return candidate1;
    const candidate2 = path.resolve(currentDir, "../skills");
    if (fsSync.existsSync(candidate2)) return candidate2;
    const candidate3 = path.resolve(currentDir, "./skills");
    if (fsSync.existsSync(candidate3)) return candidate3;
    return candidate1;
  }

  loadSkillFromFileSync(filePath: string, rootDir?: string): Skill {
    let targetPath = path.resolve(filePath);
    if (rootDir) {
      const res = resolveSafePath(rootDir, filePath);
      if ("error" in res) {
        const err = new Error(res.error.message);
        (err as { code?: string }).code = res.error.code;
        throw err;
      }
      targetPath = res.targetPath;
    }

    try {
      const content = fsSync.readFileSync(targetPath, "utf-8");
      const dirName = path.basename(path.dirname(targetPath));
      const parsed = parseSkillMarkdown(content, { dirName });
      return finalizeLoadedSkill(parsed, targetPath);
    } catch (err: unknown) {
      if (err instanceof Error) {
        if ("code" in err && (err as { code: string }).code === "PATH_OUT_OF_BOUNDS") {
          throw err;
        }
        throw new Error(`Failed to load skill file '${path.basename(filePath)}': ${err.message}`);
      }
      throw new Error(`Failed to load skill file '${filePath}': ${String(err)}`);
    }
  }

  loadSkillFromDirSync(dirPath: string, rootDir?: string): Skill {
    const skillFilePath = path.join(dirPath, "SKILL.md");
    return this.loadSkillFromFileSync(skillFilePath, rootDir);
  }

  loadBuiltinSkillSync(skillName: string): Skill {
    const builtinDir = this.getBuiltinSkillsDir();
    const skillFilePath = path.join(builtinDir, skillName, "SKILL.md");
    if (!fsSync.existsSync(skillFilePath)) {
      throw new Error(
        `FeCode Installation Error: Built-in skill '${skillName}' SKILL.md could not be found at '${skillFilePath}'. Please verify your FeCode installation.`
      );
    }
    const loaded = this.loadSkillFromFileSync(skillFilePath);
    return { ...loaded, sourceScope: "builtin" };
  }

  async loadBuiltinSkill(skillName: string): Promise<Skill> {
    const builtinDir = this.getBuiltinSkillsDir();
    const skillFilePath = path.join(builtinDir, skillName, "SKILL.md");
    if (!fsSync.existsSync(skillFilePath)) {
      throw new Error(
        `FeCode Installation Error: Built-in skill '${skillName}' SKILL.md could not be found at '${skillFilePath}'. Please verify your FeCode installation.`
      );
    }
    const loaded = await this.loadSkillFromFile(skillFilePath);
    return { ...loaded, sourceScope: "builtin" };
  }

  async loadSkillFromFile(filePath: string, rootDir?: string): Promise<Skill> {
    let targetPath = path.resolve(filePath);
    if (rootDir) {
      const res = resolveSafePath(rootDir, filePath);
      if ("error" in res) {
        const err = new Error(res.error.message);
        (err as { code?: string }).code = res.error.code;
        throw err;
      }
      targetPath = res.targetPath;
    }

    try {
      const content = await fs.readFile(targetPath, "utf-8");
      const dirName = path.basename(path.dirname(targetPath));
      const parsed = parseSkillMarkdown(content, { dirName });
      return finalizeLoadedSkill(parsed, targetPath);
    } catch (err: unknown) {
      if (err instanceof Error) {
        if ("code" in err && (err as { code: string }).code === "PATH_OUT_OF_BOUNDS") {
          throw err;
        }
        throw new Error(`Failed to load skill file '${path.basename(filePath)}': ${err.message}`);
      }
      throw new Error(`Failed to load skill file '${filePath}': ${String(err)}`);
    }
  }

  async loadSkillFromDir(dirPath: string, rootDir?: string): Promise<Skill> {
    const skillFilePath = path.join(dirPath, "SKILL.md");
    return this.loadSkillFromFile(skillFilePath, rootDir);
  }

  async discoverSkills(skillRootDir: string): Promise<Skill[]> {
    const root = path.resolve(skillRootDir);

    let entries: Array<{ name: string; isDirectory: () => boolean }>;
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      throw new Error(`Failed to read skill directory '${skillRootDir}': ${errorMsg}`);
    }

    const discoveredSkills: Skill[] = [];
    const seenNames = new Map<string, string>();

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        const candidateFile = path.join(root, entry.name, "SKILL.md");
        try {
          const stat = await fs.stat(candidateFile);
          if (stat.isFile()) {
            const skill = await this.loadSkillFromFile(candidateFile, root);
            if (seenNames.has(skill.name)) {
              throw new Error(
                `Ambiguous duplicate skill '${skill.name}' discovered in '${candidateFile}' and '${seenNames.get(skill.name)}'.`
              );
            }
            seenNames.set(skill.name, candidateFile);
            discoveredSkills.push(skill);
          }
        } catch (err: unknown) {
          if (err instanceof Error && err.message.includes("Ambiguous duplicate skill")) {
            throw err;
          }
          // Ignore subdirectories without SKILL.md
        }
      }
    }

    // Sort deterministically by skill name
    discoveredSkills.sort((a, b) => a.name.localeCompare(b.name));

    return discoveredSkills;
  }

  /**
   * Lists workspace and ancestor skill candidates (frontmatter metadata only)
   * so the CLI can prompt for workspace trust before loading untrusted skills.
   */
  async findWorkspaceSkillCandidates(
    cwdInput: string,
    options: { homeDir?: string; maxDepth?: number; maxDirs?: number } = {}
  ): Promise<DiscoveredWorkspaceSkillInfo[]> {
    const candidates: DiscoveredWorkspaceSkillInfo[] = [];
    const seenPaths = new Set<string>();
    const scopes = this.buildScopeRoots(cwdInput, options.homeDir).filter(
      (s) => s.scope === "workspace" || s.scope === "ancestor"
    );

    const budget = { visitedDirs: 0, maxDirs: options.maxDirs ?? DEFAULT_MAX_SCAN_DIRS };
    const maxDepth = options.maxDepth ?? DEFAULT_MAX_SCAN_DEPTH;

    for (const scopeEntry of scopes) {
      const files = await this.scanSkillFilesBounded(scopeEntry.dir, maxDepth, budget);
      for (const filePath of files) {
        if (seenPaths.has(filePath)) continue;
        seenPaths.add(filePath);
        try {
          const raw = await fs.readFile(filePath, "utf-8");
          const { frontmatter } = parseFrontmatter(raw);
          if (frontmatter.name && frontmatter.description) {
            candidates.push({
              name: frontmatter.name,
              description: frontmatter.description,
              path: filePath,
              scope: scopeEntry.scope as "workspace" | "ancestor"
            });
          }
        } catch {
          // Ignore unreadable or malformed candidate during pre-scan
        }
      }
    }

    return candidates;
  }

  /**
   * Discovers skills across workspace, monorepo ancestors, user home, and built-in directories
   * in strict override precedence order, gating workspace/ancestor skills on trustWorkspaceSkills.
   */
  async discoverSkillsMultiScope(
    options: MultiScopeDiscoveryOptions
  ): Promise<MultiScopeDiscoveryResult> {
    const trustWorkspaceSkills = options.trustWorkspaceSkills ?? false;
    const maxDepth = options.maxDepth ?? DEFAULT_MAX_SCAN_DEPTH;
    const budget = { visitedDirs: 0, maxDirs: options.maxDirs ?? DEFAULT_MAX_SCAN_DIRS };

    const scopes = this.buildScopeRoots(
      options.cwd,
      options.homeDir,
      options.builtinSkillsDir
    );

    const byName = new Map<string, Skill>();
    const trustedBaseDirs = new Set<string>();
    const skippedUntrustedWorkspaceSkills: DiscoveredWorkspaceSkillInfo[] = [];
    const warnings: string[] = [];
    const scannedScopeDirs = new Set<string>();

    for (const scopeEntry of scopes) {
      const resolvedScopeDir = path.resolve(scopeEntry.dir);
      if (scannedScopeDirs.has(resolvedScopeDir)) continue;
      scannedScopeDirs.add(resolvedScopeDir);

      const isWorkspaceScope =
        scopeEntry.scope === "workspace" || scopeEntry.scope === "ancestor";

      const skillFiles = await this.scanSkillFilesBounded(
        resolvedScopeDir,
        maxDepth,
        budget
      );

      for (const skillFile of skillFiles) {
        if (isWorkspaceScope && !trustWorkspaceSkills) {
          try {
            const raw = await fs.readFile(skillFile, "utf-8");
            const { frontmatter } = parseFrontmatter(raw);
            if (frontmatter.name && frontmatter.description) {
              skippedUntrustedWorkspaceSkills.push({
                name: frontmatter.name,
                description: frontmatter.description,
                path: skillFile,
                scope: scopeEntry.scope as "workspace" | "ancestor"
              });
            }
          } catch {
            // Ignore unreadable file
          }
          continue;
        }

        try {
          const loaded = await this.loadSkillFromFile(skillFile, resolvedScopeDir);
          const skill: Skill = {
            ...loaded,
            sourceScope: scopeEntry.scope
          };
          if (skill.warnings && skill.warnings.length > 0) {
            warnings.push(...skill.warnings);
          }

          if (byName.has(skill.name)) {
            const winner = byName.get(skill.name)!;
            warnings.push(
              `Skill '${skill.name}' in ${scopeEntry.scope} (${skillFile}) overridden by higher-precedence ${winner.sourceScope || "existing"} skill (${winner.baseDir || "builtin"}).`
            );
            continue;
          }

          byName.set(skill.name, skill);
          if (skill.baseDir) {
            trustedBaseDirs.add(skill.baseDir);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          warnings.push(`Skipped invalid skill '${skillFile}': ${msg}`);
        }
      }
    }

    const skills = Array.from(byName.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    return {
      skills,
      trustedBaseDirs: Array.from(trustedBaseDirs).sort(),
      skippedUntrustedWorkspaceSkills,
      warnings
    };
  }

  private buildScopeRoots(
    cwdInput: string,
    homeDirInput?: string,
    builtinDirInput?: string
  ): Array<{ dir: string; scope: SkillSourceScope }> {
    const resolvedCwd = path.resolve(cwdInput);
    const homeDir = path.resolve(homeDirInput || os.homedir());
    const tmpRoot = path.resolve(os.tmpdir());
    const builtinDir = path.resolve(builtinDirInput || this.getBuiltinSkillsDir());

    const scopes: Array<{ dir: string; scope: SkillSourceScope }> = [];

    if (resolvedCwd !== tmpRoot) {
      scopes.push({ dir: path.join(resolvedCwd, ".fecode", "skills"), scope: "workspace" });
      scopes.push({ dir: path.join(resolvedCwd, ".agents", "skills"), scope: "workspace" });
      scopes.push({ dir: path.join(resolvedCwd, ".claude", "skills"), scope: "workspace" });

      // Walk upward through ancestor directories up to .git root or homeDir (for monorepos)
      let current = resolvedCwd;
      while (true) {
        if (current === homeDir || current === tmpRoot) {
          break;
        }
        const hasGit = fsSync.existsSync(path.join(current, ".git"));
        if (current !== resolvedCwd) {
          scopes.push({ dir: path.join(current, ".agents", "skills"), scope: "ancestor" });
        }
        if (hasGit) {
          break;
        }
        const parent = path.dirname(current);
        if (parent === current) {
          break;
        }
        current = parent;
      }
    }

    scopes.push({ dir: path.join(homeDir, ".fecode", "skills"), scope: "user" });
    scopes.push({ dir: path.join(homeDir, ".agents", "skills"), scope: "user" });
    scopes.push({ dir: path.join(homeDir, ".claude", "skills"), scope: "user" });
    scopes.push({ dir: builtinDir, scope: "builtin" });

    return scopes;
  }

  private async scanSkillFilesBounded(
    rootDir: string,
    maxDepth: number,
    budget: { visitedDirs: number; maxDirs: number }
  ): Promise<string[]> {
    if (!isOwnedRegularDirectory(rootDir)) {
      return [];
    }

    const found: string[] = [];

    const walk = async (dirPath: string, depth: number): Promise<void> => {
      if (depth > maxDepth || budget.visitedDirs >= budget.maxDirs) {
        return;
      }
      budget.visitedDirs++;

      let entries: fsSync.Dirent[];
      try {
        entries = await fs.readdir(dirPath, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));

      const skillFile = path.join(dirPath, "SKILL.md");
      if (depth > 0) {
        try {
          const stat = await fs.lstat(skillFile);
          if (stat.isFile() && !stat.isSymbolicLink()) {
            const safe = resolveSafePath(rootDir, skillFile);
            if (!("error" in safe)) {
              found.push(safe.targetPath);
              return;
            }
          }
        } catch {
          // No SKILL.md here
        }
      }

      if (depth >= maxDepth) {
        return;
      }

      for (const entry of entries) {
        if (budget.visitedDirs >= budget.maxDirs) break;
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        await walk(path.join(dirPath, entry.name), depth + 1);
      }
    };

    await walk(rootDir, 0);
    return found;
  }
}
