/**
 * Centralized FeCode CLI Version
 * Synchronized with apps/cli/package.json
 */
export const CLI_VERSION = "1.2.3-rc.1";
export const CLI_VERSION_DISPLAY = `v${CLI_VERSION}`;

export function isPrereleaseVersion(version: string = CLI_VERSION): boolean {
  const clean = version.trim().replace(/^v/i, "");
  const hyphenIdx = clean.indexOf("-");
  return hyphenIdx > 0 && hyphenIdx < clean.length - 1;
}

export function getPrereleaseNotice(version: string = CLI_VERSION): string | undefined {
  if (!isPrereleaseVersion(version)) {
    return undefined;
  }
  return "Prerelease — not a stable release (fecode-cli@latest)";
}
