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

export function tokenizeCommand(commandStr: string): string[] {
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

    const tokens = tokenizeCommand(trimmed);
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

    return {
      type: "allowed",
      executable,
      args: tokens.slice(1)
    };
  }
}
