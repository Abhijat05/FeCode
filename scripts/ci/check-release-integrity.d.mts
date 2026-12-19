export interface ReleaseIntegrityResult {
  ok: boolean;
  version: string;
  errors: string[];
  changelogNotes: string | null;
}

export interface ReleaseIntegrityOptions {
  expectedTag?: string;
  checkBundle?: boolean;
  maxBundleBytes?: number;
}

export function extractChangelogSection(
  changelogContent: string,
  version: string
): string | null;

export function validateReleaseIntegrity(
  repoRoot: string,
  options?: ReleaseIntegrityOptions
): ReleaseIntegrityResult;
