import type { CommandDecision, CommandPolicy } from "./types.js";

export interface CommandPolicyOptions {
  allowedExecutables?: string[];
  platform?: string;
}

const DEFAULT_ALLOWED = ["npm", "npx", "pnpm", "yarn", "bun", "node", "git"];

export interface ForbiddenCharScanOptions {
  /**
   * Whether a single-quoted region is treated as safely shielding its
   * contents from the forbidden-character scan. Defaults to true, which is
   * correct when the command will be executed with shell:false (the
   * executable receives argv tokens directly, with no shell re-parsing the
   * string). It must be set to false when the command will instead be
   * handed to a real shell that does not honor single quotes as a quoting
   * mechanism (notably cmd.exe on Windows) — otherwise content "quoted"
   * with `'` is not actually shielded from shell metacharacter
   * interpretation there, and chaining like `'x & del ...'` would slip
   * through undetected.
   */
  honorSingleQuotes?: boolean;
}

export function hasUnquotedForbiddenChars(
  commandStr: string,
  options: ForbiddenCharScanOptions = {}
): boolean {
  const honorSingleQuotes = options.honorSingleQuotes ?? true;
  let inQuotes = false;
  let quoteChar = "";
  let isEscaped = false;

  for (let i = 0; i < commandStr.length; i++) {
    const char = commandStr[i];

    if (char === "\r" || char === "\n") {
      return true;
    }

    if (isEscaped) {
      isEscaped = false;
      continue;
    }

    if (char === "\\" && honorSingleQuotes) {
      isEscaped = true;
      continue;
    }

    if (inQuotes) {
      if (char === quoteChar) {
        inQuotes = false;
        quoteChar = "";
      } else if (quoteChar === '"') {
        if (char === "`" || (char === "$" && commandStr[i + 1] === "(")) {
          return true;
        }
      }
    } else {
      if (char === '"' || (char === "'" && honorSingleQuotes)) {
        inQuotes = true;
        quoteChar = char;
      } else if (/[;&|><$`]/.test(char) || (!honorSingleQuotes && char === "^")) {
        return true;
      }
    }
  }

  return false;
}

export interface TokenizeCommandOptions {
  platform?: string;
}

export function tokenizeCommand(
  commandStr: string,
  options: TokenizeCommandOptions = {}
): string[] {
  const platform = options.platform ?? process.platform;
  const tokens: string[] = [];
  let currentToken = "";
  let inQuotes = false;
  let quoteChar = "";
  let isEscaped = false;

  for (let i = 0; i < commandStr.length; i++) {
    const char = commandStr[i];

    if (isEscaped) {
      currentToken += char;
      isEscaped = false;
      continue;
    }

    if (char === "\\") {
      if (inQuotes && quoteChar === "'") {
        // Single quotes do not interpret backslashes as escape characters.
        currentToken += char;
        continue;
      }

      if (inQuotes && quoteChar === '"') {
        const nextChar = commandStr[i + 1];
        const escapableInDoubleQuotes =
          platform === "win32"
            ? nextChar === '"' || nextChar === "\\"
            : nextChar === '"' ||
              nextChar === "\\" ||
              nextChar === "$" ||
              nextChar === "`";
        if (escapableInDoubleQuotes) {
          isEscaped = true;
          continue;
        }
        currentToken += char;
        continue;
      }

      if (platform === "win32") {
        // On Windows, unquoted backslashes are path separators (e.g. C:\Users\..., \\server\share).
        currentToken += char;
        continue;
      }

      isEscaped = true;
      continue;
    }

    if (inQuotes) {
      if (char === quoteChar) {
        inQuotes = false;
        quoteChar = "";
      } else {
        currentToken += char;
      }
    } else {
      if (char === '"' || char === "'") {
        inQuotes = true;
        quoteChar = char;
      } else if (/\s/.test(char)) {
        if (currentToken.length > 0) {
          tokens.push(currentToken);
          currentToken = "";
        }
      } else {
        currentToken += char;
      }
    }
  }

  if (currentToken.length > 0) {
    tokens.push(currentToken);
  }

  return tokens;
}

const GIT_GLOBAL_FLAGS_WITH_ARG = new Set([
  "-C",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--exec-path"
]);

function validateCommandSpecificSafety(
  executable: string,
  tokens: string[]
): CommandDecision | null {
  const execBase = executable.replace(/\\/g, "/").split("/").pop()?.toLowerCase() || "";
  const args = tokens.slice(1);

  if (execBase === "npx" || execBase === "npx.cmd") {
    for (const arg of args) {
      if (!arg.startsWith("-")) break;
      if (arg === "-c" || arg === "--call" || arg.startsWith("--call=")) {
        return {
          type: "denied",
          executable,
          reason:
            "Inline shell execution via 'npx -c / --call' is not permitted by command policy.",
          code: "COMMAND_NOT_ALLOWED"
        };
      }
    }
  }

  if (execBase === "git" || execBase === "git.exe") {
    let i = 0;
    let subcommand: string | undefined;
    let subcommandArgs: string[] = [];

    while (i < args.length) {
      const arg = args[i];
      if (!arg.startsWith("-")) {
        subcommand = arg.toLowerCase();
        subcommandArgs = args.slice(i + 1);
        break;
      }
      if (
        arg === "-c" ||
        arg.startsWith("-c") ||
        arg === "--config-env" ||
        arg.startsWith("--config-env=")
      ) {
        return {
          type: "denied",
          executable,
          reason:
            "Git inline config overrides (-c / --config-env) are not permitted by command policy.",
          code: "COMMAND_NOT_ALLOWED"
        };
      }
      if (GIT_GLOBAL_FLAGS_WITH_ARG.has(arg)) {
        i += 2;
        continue;
      }
      i++;
    }

    if (subcommand === "diff" && subcommandArgs.includes("--no-index")) {
      return {
        type: "denied",
        executable,
        reason:
          "Using 'git diff --no-index' to inspect untracked paths is not permitted by command policy. Use 'read_file' instead.",
        code: "COMMAND_NOT_ALLOWED"
      };
    }

    if (
      (subcommand === "commit" || subcommand === "push") &&
      subcommandArgs.includes("--no-verify")
    ) {
      return {
        type: "denied",
        executable,
        reason:
          "Bypassing git hooks with '--no-verify' is not permitted by command policy.",
        code: "COMMAND_NOT_ALLOWED"
      };
    }
  }

  return null;
}

export class DefaultCommandPolicy implements CommandPolicy {
  private readonly allowedExecutables: Set<string>;
  private readonly platform: string;

  constructor(options: CommandPolicyOptions = {}) {
    this.allowedExecutables = new Set(
      options.allowedExecutables || DEFAULT_ALLOWED
    );
    this.platform = options.platform || process.platform;
  }

  validate(command: string): CommandDecision {
    const trimmed = (command || "").trim();
    if (!trimmed) {
      return {
        type: "denied",
        reason: "Command string is empty.",
        code: "INVALID_COMMAND"
      };
    }

    const tokens = tokenizeCommand(trimmed, { platform: this.platform });
    if (tokens.length === 0) {
      return {
        type: "denied",
        reason: "Failed to parse command executable.",
        code: "INVALID_COMMAND"
      };
    }

    const executable = tokens[0];
    const isWindowsBatch =
      this.platform === "win32" &&
      ["npm", "npx", "pnpm", "yarn", "bun"].includes(executable.toLowerCase());

    if (
      hasUnquotedForbiddenChars(trimmed, {
        honorSingleQuotes: !isWindowsBatch
      })
    ) {
      return {
        type: "denied",
        reason: "Command contains unsupported shell metacharacters or chaining syntax.",
        code: "UNSUPPORTED_SHELL_SYNTAX"
      };
    }
    if (!this.allowedExecutables.has(executable)) {
      let hint = "";
      const lowerExec = executable.toLowerCase();
      if (["cat", "head", "tail", "more", "less", "type"].includes(lowerExec)) {
        hint = " To read file contents, use the 'read_file' tool directly.";
      } else if (["find", "dir"].includes(lowerExec)) {
        hint = " To search for files or list directories, use the 'search_files' or 'list_directory' tool directly.";
      } else if (["ls"].includes(lowerExec)) {
        hint = " To list directory contents, use the 'list_directory' tool directly.";
      } else if (["grep"].includes(lowerExec)) {
        hint = " To search for patterns in files, use the 'search_files' tool directly.";
      }

      return {
        type: "denied",
        executable,
        reason: `Executable '${executable}' is not permitted by command policy.${hint}`,
        code: "COMMAND_NOT_ALLOWED"
      };
    }

    const safetyDecision = validateCommandSpecificSafety(executable, tokens);
    if (safetyDecision) {
      return safetyDecision;
    }

    return {
      type: "allowed",
      executable,
      args: tokens.slice(1)
    };
  }
}
