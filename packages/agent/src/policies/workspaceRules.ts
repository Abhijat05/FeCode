import * as fs from "fs/promises";
import * as fsSync from "fs";
import * as path from "path";
import type { AgentPolicy, AgentPolicyRegistry } from "./types.js";
import { parseFrontmatter } from "../skills/parser.js";
import { fenceUntrustedContent } from "../context/toolResultSanitizer.js";
import { resolveCanonicalPath, resolveSafePath } from "../tools/pathUtils.js";

const MAX_RULE_FILES = 40;
const MAX_BYTES_PER_RULE_FILE = 32 * 1024;
const MAX_TOTAL_RULE_BYTES = 128 * 1024;

export interface WorkspaceRuleCandidate {
  name: string;
  path: string;
  source: "fecode_rules" | "agents_rules" | "agents_md";
}

export interface WorkspaceRuleDiscoveryResult {
  policies: AgentPolicy[];
  candidates: WorkspaceRuleCandidate[];
  skippedUntrustedCount: number;
  warnings: string[];
}

function findWorkspaceDirectories(cwdInput: string): string[] {
  const dirs: string[] = [];
  let current = path.resolve(cwdInput);

  for (let i = 0; i < 8; i++) {
    dirs.push(current);
    if (fsSync.existsSync(path.join(current, ".git"))) {
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return dirs;
}

function isRegularOwnedFile(filePath: string, rootDir: string): boolean {
  try {
    const lstat = fsSync.lstatSync(filePath);
    if (lstat.isSymbolicLink() || !lstat.isFile()) return false;
    if (lstat.size > MAX_BYTES_PER_RULE_FILE) return false;
    if (typeof process.getuid === "function" && lstat.uid !== process.getuid()) {
      return false;
    }
    const canonicalRoot = resolveCanonicalPath(rootDir);
    const canonicalFile = resolveCanonicalPath(filePath);
    const rel = path.relative(canonicalRoot, canonicalFile);
    return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

async function listMarkdownFilesSorted(dirPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md"))
      .map((e) => path.join(dirPath, e.name))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/**
 * Discovers candidate workspace rule files without executing or loading bodies
 * unless explicitly approved by the user.
 */
export async function findWorkspaceRuleCandidates(
  cwdInput: string
): Promise<WorkspaceRuleCandidate[]> {
  const candidates: WorkspaceRuleCandidate[] = [];
  const seenPaths = new Set<string>();
  const dirs = findWorkspaceDirectories(cwdInput);

  for (const dir of dirs) {
    const fecodeRulesDir = path.join(dir, ".fecode", "rules");
    for (const filePath of await listMarkdownFilesSorted(fecodeRulesDir)) {
      if (candidates.length >= MAX_RULE_FILES) break;
      if (seenPaths.has(filePath) || !isRegularOwnedFile(filePath, dir)) continue;
      seenPaths.add(filePath);
      candidates.push({
        name: `fecode-rule:${path.basename(filePath, ".md")}`,
        path: filePath,
        source: "fecode_rules"
      });
    }

    const agentsRulesDir = path.join(dir, ".agents", "rules");
    for (const filePath of await listMarkdownFilesSorted(agentsRulesDir)) {
      if (candidates.length >= MAX_RULE_FILES) break;
      if (seenPaths.has(filePath) || !isRegularOwnedFile(filePath, dir)) continue;
      seenPaths.add(filePath);
      candidates.push({
        name: `agents-rule:${path.basename(filePath, ".md")}`,
        path: filePath,
        source: "agents_rules"
      });
    }

    const agentsMd = path.join(dir, "AGENTS.md");
    if (
      candidates.length < MAX_RULE_FILES &&
      !seenPaths.has(agentsMd) &&
      isRegularOwnedFile(agentsMd, dir)
    ) {
      const safe = resolveSafePath(dir, "AGENTS.md");
      if (!("error" in safe)) {
        seenPaths.add(agentsMd);
        candidates.push({
          name: `agents-md:${path.basename(dir)}`,
          path: agentsMd,
          source: "agents_md"
        });
      }
    }
  }

  return candidates;
}

/**
 * Discovers workspace rules (.fecode/rules/*.md, .agents/rules/*.md, AGENTS.md),
 * strictly gated behind `trustWorkspaceRules` and fenced against prompt override.
 */
export async function discoverWorkspaceRules(options: {
  cwd: string;
  trustWorkspaceRules?: boolean;
}): Promise<WorkspaceRuleDiscoveryResult> {
  const candidates = await findWorkspaceRuleCandidates(options.cwd);
  if (!options.trustWorkspaceRules) {
    return {
      policies: [],
      candidates,
      skippedUntrustedCount: candidates.length,
      warnings: []
    };
  }

  const policies: AgentPolicy[] = [];
  const warnings: string[] = [];
  let totalBytes = 0;

  for (const candidate of candidates) {
    try {
      const raw = await fs.readFile(candidate.path, "utf-8");
      const trimmed = raw.trim();
      if (!trimmed) continue;

      if (totalBytes + Buffer.byteLength(trimmed, "utf-8") > MAX_TOTAL_RULE_BYTES) {
        warnings.push(
          `Skipped remaining workspace rules after hitting ${MAX_TOTAL_RULE_BYTES}-byte safety cap.`
        );
        break;
      }
      totalBytes += Buffer.byteLength(trimmed, "utf-8");

      let description = `Workspace conventions from ${path.basename(candidate.path)}`;
      let body = trimmed;
      let paths: string[] | undefined;

      if (trimmed.startsWith("---")) {
        try {
          const parsed = parseFrontmatter(trimmed);
          body = parsed.body.trim();
          if (parsed.frontmatter.description) {
            description = parsed.frontmatter.description;
          }
          if (parsed.frontmatter.paths?.length) {
            paths = parsed.frontmatter.paths;
          }
        } catch {
          // Treat plain markdown rule without valid YAML frontmatter cleanly
          body = trimmed;
        }
      }

      if (!body) continue;

      const relPath = path.relative(options.cwd, candidate.path).replace(/\\/g, "/");
      const fencedBody = fenceUntrustedContent(body, {
        source: "workspace_rules",
        path: relPath || path.basename(candidate.path)
      });

      policies.push({
        name: candidate.name,
        description,
        activation: paths && paths.length > 0 ? "path-scoped" : "always",
        ...(paths ? { paths } : {}),
        // Lower priority than core FeCode system coding/safety policy
        priority: -10,
        instructions: [fencedBody]
      });
    } catch (err: unknown) {
      warnings.push(
        `Unable to read workspace rule '${candidate.path}': ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return {
    policies,
    candidates,
    skippedUntrustedCount: 0,
    warnings
  };
}

/**
 * Registers discovered workspace rules into an AgentPolicyRegistry without duplicating names.
 */
export function registerWorkspaceRules(
  registry: AgentPolicyRegistry,
  policies: AgentPolicy[]
): number {
  let count = 0;
  for (const policy of policies) {
    if (!registry.has(policy.name)) {
      registry.register(policy);
      count++;
    }
  }
  return count;
}
