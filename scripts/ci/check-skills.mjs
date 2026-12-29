/* global console, process */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FORBIDDEN_SKILL_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/i;
const FORBIDDEN_SKILL_DIRS = new Set(["evals", "__tests__", "__mocks__"]);

function scanSkillTreeForFixtures(rootDir, label) {
  const issues = [];
  if (!fs.existsSync(rootDir)) {
    return issues;
  }

  const walk = (dirPath) => {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (FORBIDDEN_SKILL_DIRS.has(entry.name)) {
          issues.push(`${label} contains disallowed test/eval directory: ${fullPath}`);
          continue;
        }
        walk(fullPath);
      } else if (entry.isFile() && FORBIDDEN_SKILL_FILE_PATTERN.test(entry.name)) {
        issues.push(`${label} contains disallowed test file: ${fullPath}`);
      }
    }
  };

  walk(rootDir);
  return issues;
}

async function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(__dirname, "../..");
  const builtinSkillsDir = path.join(repoRoot, "packages/agent/skills");
  const cliBundledSkillsDir = path.join(repoRoot, "apps/cli/skills");
  const agentDistEntry = path.join(repoRoot, "packages/agent/dist/index.js");

  if (!fs.existsSync(agentDistEntry)) {
    console.error("ERROR: Built @fecode/agent entrypoint missing. Run npm run build first.");
    process.exit(1);
  }

  const { SkillLoader, validateSkillCollection } = await import(
    pathToFileURL(agentDistEntry).href
  );

  const fixtureIssues = [
    ...scanSkillTreeForFixtures(builtinSkillsDir, "packages/agent/skills"),
    ...scanSkillTreeForFixtures(cliBundledSkillsDir, "apps/cli/skills")
  ];
  if (fixtureIssues.length > 0) {
    console.error("Skill tarball hygiene check failed:");
    for (const issue of fixtureIssues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  const loader = new SkillLoader();
  const skills = await loader.discoverSkills(builtinSkillsDir);
  if (skills.length === 0) {
    console.error(`ERROR: Zero skills discovered under ${builtinSkillsDir}`);
    process.exit(1);
  }

  const report = validateSkillCollection(skills);
  const allErrors = [...report.errors];
  const allWarnings = [...report.warnings];

  for (const item of report.results) {
    for (const err of item.errors) {
      allErrors.push(`[${item.skillName ?? "unknown"}] ${err}`);
    }
    for (const warn of item.warnings) {
      allWarnings.push(`[${item.skillName ?? "unknown"}] ${warn}`);
    }
  }

  if (!report.ok || allErrors.length > 0 || allWarnings.length > 0) {
    console.error("Skill validation check failed:");
    for (const err of allErrors) console.error(`  Error: ${err}`);
    for (const warn of allWarnings) console.error(`  Warning: ${warn}`);
    process.exit(1);
  }

  console.log(
    `Skills integrity verified: ${skills.length} built-in skills valid (catalog: ${report.catalogChars}/16000 chars, zero fixture leaks).`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
