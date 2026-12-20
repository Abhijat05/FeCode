import * as fs from "fs";
import * as path from "path";

function isSubpathOrSame(parentDir: string, candidateDir: string): boolean {
  const rel = path.relative(parentDir, candidateDir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function safeRealpath(targetPath: string): string {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function hasWorkspaceShadow(executable: string, cwd: string): boolean {
  const candidates =
    process.platform === "win32"
      ? [executable, `${executable}.exe`, `${executable}.cmd`, `${executable}.bat`, `${executable}.com`]
      : [executable];

  return candidates.some((name) => {
    try {
      return fs.statSync(path.join(cwd, name)).isFile();
    } catch {
      return false;
    }
  });
}

/**
 * Resolves a bare allowlisted executable strictly from PATH entries outside `cwd`,
 * preventing workspace-planted binary hijacking (especially on Windows where cmd.exe
 * searches cwd before PATH).
 */
export function resolveTrustedExecutable(
  executable: string,
  cwd: string,
  env: Record<string, string | undefined> = process.env
): string {
  if (path.isAbsolute(executable) || executable.includes("/") || executable.includes("\\")) {
    return executable;
  }

  if (executable.toLowerCase() === "node") {
    return process.execPath;
  }

  const canonicalCwd = safeRealpath(cwd);
  const pathEnv = env.PATH || env.Path || process.env.PATH || "";
  const pathEntries = pathEnv.split(path.delimiter);
  const pathExts =
    process.platform === "win32"
      ? (env.PATHEXT || process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .map((e) => e.trim())
          .filter(Boolean)
      : [""];

  const isBatch =
    process.platform === "win32" &&
    ["npm", "npx", "pnpm", "yarn", "bun"].includes(executable.toLowerCase());
  const orderedExts = isBatch
    ? [".CMD", ".EXE", ".BAT", ".COM", ...pathExts.filter((e) => ![".CMD", ".EXE", ".BAT", ".COM"].includes(e.toUpperCase()))]
    : pathExts;

  for (const rawEntry of pathEntries) {
    const trimmed = rawEntry.trim().replace(/^"|"$/g, "");
    if (!trimmed || trimmed === "." || !path.isAbsolute(trimmed)) {
      continue;
    }
    const canonicalDir = safeRealpath(trimmed);
    if (isSubpathOrSame(canonicalCwd, canonicalDir)) {
      continue;
    }

    for (const ext of orderedExts) {
      const hasExt = path.extname(executable).length > 0;
      const fileName = hasExt ? executable : `${executable}${ext}`;
      const candidate = path.join(trimmed, fileName);
      try {
        if (fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Continue searching PATH
      }
      if (hasExt) break;
    }
  }

  if (hasWorkspaceShadow(executable, cwd)) {
    throw new Error(
      `Executable '${executable}' is shadowed inside workspace '${cwd}' and was not found on trusted PATH.`
    );
  }

  return executable;
}

/**
 * Replaces the leading bare executable token in a command string with a quoted
 * absolute executable path while preserving all following arguments verbatim.
 */
export function rewriteCommandExecutable(
  commandStr: string,
  resolvedExecutable: string
): string {
  const trimmed = commandStr.trim();
  const match = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))([\s\S]*)$/);
  if (!match) {
    return trimmed;
  }
  const rest = match[4] || "";
  const formattedExec = /\s/.test(resolvedExecutable)
    ? `"${resolvedExecutable}"`
    : resolvedExecutable;
  return `${formattedExec}${rest}`;
}
