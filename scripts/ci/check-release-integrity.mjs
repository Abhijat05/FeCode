/* global console, process */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MAX_CLI_BUNDLE_BYTES = 2 * 1024 * 1024; // 2 MB ceiling

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

/**
 * Extracts the body lines of a specific `## [X.Y.Z]` changelog section.
 */
export function extractChangelogSection(changelogContent, version) {
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headerRegex = new RegExp(`^## \\[${escapedVersion}\\](?:\\s+-\\s+.*)?$`, "m");
  const match = headerRegex.exec(changelogContent);
  if (!match) {
    return null;
  }

  const afterHeader = changelogContent.slice(match.index + match[0].length);
  const nextSectionIdx = afterHeader.search(/\r?\n## \[/);
  const body = (nextSectionIdx >= 0 ? afterHeader.slice(0, nextSectionIdx) : afterHeader).trim();
  return body || null;
}

/**
 * Validates that package manifests, lockfile entries, runtime constants, changelog,
 * and optional git tag / CLI bundle all agree on one canonical release version.
 */
export function validateReleaseIntegrity(
  repoRoot,
  { expectedTag, checkBundle = false, maxBundleBytes = MAX_CLI_BUNDLE_BYTES } = {}
) {
  const errors = [];
  const rootPkgPath = path.join(repoRoot, "package.json");
  const rootPkg = readJson(rootPkgPath);
  const version = rootPkg.version;

  if (!version || typeof version !== "string") {
    errors.push("Root package.json is missing a valid version string.");
    return { ok: false, version: "", errors, changelogNotes: null };
  }

  if (expectedTag) {
    const normalizedTag = expectedTag.startsWith("refs/tags/")
      ? expectedTag.slice("refs/tags/".length)
      : expectedTag;
    if (normalizedTag !== `v${version}`) {
      errors.push(`Tag "${normalizedTag}" does not match package.json version "v${version}".`);
    }
  }

  const cliDep = rootPkg.dependencies?.["fecode-cli"];
  if (cliDep && cliDep !== `^${version}` && cliDep !== version) {
    errors.push(`Root package.json dependencies["fecode-cli"] is "${cliDep}", expected "^${version}" or "${version}".`);
  }

  const workspaceManifests = [
    "apps/cli/package.json",
    "packages/agent/package.json",
    "packages/models/package.json",
    "packages/shared/package.json"
  ];
  for (const relPath of workspaceManifests) {
    const pkg = readJson(path.join(repoRoot, relPath));
    if (pkg.version !== version) {
      errors.push(`${relPath} version is "${pkg.version}", expected "${version}".`);
    }
  }

  const lockPath = path.join(repoRoot, "package-lock.json");
  if (fs.existsSync(lockPath)) {
    const lock = readJson(lockPath);
    if (lock.version !== version) {
      errors.push(`package-lock.json top-level version is "${lock.version}", expected "${version}".`);
    }
    const lockWorkspaces = ["", "apps/cli", "packages/agent", "packages/models", "packages/shared"];
    for (const ws of lockWorkspaces) {
      const wsEntry = lock.packages?.[ws];
      if (!wsEntry || wsEntry.version !== version) {
        errors.push(`package-lock.json packages["${ws}"] version is "${wsEntry?.version}", expected "${version}".`);
      }
    }
  }

  const versionTsPath = path.join(repoRoot, "apps/cli/src/version.ts");
  const versionTs = fs.readFileSync(versionTsPath, "utf8");
  const cliVerMatch = versionTs.match(/CLI_VERSION\s*=\s*"([^"]+)"/);
  if (!cliVerMatch || cliVerMatch[1] !== version) {
    errors.push(`apps/cli/src/version.ts CLI_VERSION is "${cliVerMatch?.[1]}", expected "${version}".`);
  }

  const mcpClientPath = path.join(repoRoot, "packages/agent/src/mcp/client.ts");
  const mcpClientTs = fs.readFileSync(mcpClientPath, "utf8");
  const mcpVerMatch = mcpClientTs.match(/FECODE_CLIENT_VERSION\s*=\s*"([^"]+)"/);
  if (!mcpVerMatch || mcpVerMatch[1] !== version) {
    errors.push(`packages/agent/src/mcp/client.ts FECODE_CLIENT_VERSION is "${mcpVerMatch?.[1]}", expected "${version}".`);
  }

  const changelogPath = path.join(repoRoot, "CHANGELOG.md");
  const changelogContent = fs.readFileSync(changelogPath, "utf8");
  const changelogNotes = extractChangelogSection(changelogContent, version);
  if (!changelogNotes) {
    errors.push(`CHANGELOG.md is missing a non-empty "## [${version}]" release section.`);
  }

  if (checkBundle) {
    const bundlePath = path.join(repoRoot, "apps/cli/dist/index.js");
    if (!fs.existsSync(bundlePath)) {
      errors.push("Built CLI bundle apps/cli/dist/index.js is missing. Run npm run build first.");
    } else {
      const stats = fs.statSync(bundlePath);
      if (stats.size > maxBundleBytes) {
        errors.push(`CLI bundle size (${stats.size} bytes) exceeds limit (${maxBundleBytes} bytes).`);
      }
      const head = fs.readFileSync(bundlePath, "utf8").slice(0, 64);
      if (!head.startsWith("#!/usr/bin/env node")) {
        errors.push("CLI bundle apps/cli/dist/index.js is missing #!/usr/bin/env node shebang.");
      }
    }
  }

  return {
    ok: errors.length === 0,
    version,
    errors,
    changelogNotes
  };
}

function parseArgs(argv) {
  let tag;
  let checkBundle = false;
  let writeNotesPath;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--tag" && i + 1 < argv.length) {
      tag = argv[++i];
    } else if (arg === "--check-bundle") {
      checkBundle = true;
    } else if (arg === "--write-notes" && i + 1 < argv.length) {
      writeNotesPath = argv[++i];
    }
  }

  return { tag, checkBundle, writeNotesPath };
}

function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(__dirname, "../..");
  const { tag, checkBundle, writeNotesPath } = parseArgs(process.argv.slice(2));

  const result = validateReleaseIntegrity(repoRoot, {
    expectedTag: tag,
    checkBundle
  });

  if (!result.ok) {
    console.error("Release integrity check failed:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  if (writeNotesPath && result.changelogNotes) {
    fs.mkdirSync(path.dirname(writeNotesPath), { recursive: true });
    fs.writeFileSync(writeNotesPath, `${result.changelogNotes}\n`, "utf8");
  }

  console.log(`Release integrity verified for version ${result.version}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
