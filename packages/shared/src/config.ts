import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import dotenv from "dotenv";

const ALLOWED_DOTENV_KEYS = new Set([
  "FE_PROVIDER",
  "FE_MODEL",
  "OPENAI_API_KEY",
  "FE_OPENAI_API_KEY",
  "OPENAI_COMPATIBLE_API_KEY",
  "FE_OPENAI_COMPATIBLE_API_KEY",
  "GEMINI_API_KEY",
  "FE_GEMINI_API_KEY",
  "ANTHROPIC_API_KEY",
  "FE_ANTHROPIC_API_KEY",
  "SARVAM_API_KEY",
  "FE_SARVAM_API_KEY",
  "OLLAMA_BASE_URL",
  "OPENAI_BASE_URL",
  "FE_OPENAI_BASE_URL",
  "ANTHROPIC_BASE_URL",
  "SARVAM_BASE_URL",
  "FE_SARVAM_BASE_URL",
  "FE_AUTO_FALLBACK",
  "FE_FALLBACK_PROVIDERS",
  "FE_MAX_RETRIES_PER_PROVIDER",
  "FE_MAX_FALLBACK_SWITCHES",
  "FE_MAX_TOKENS",
  "FE_REQUEST_TIMEOUT_MS",
  "ANTHROPIC_TIMEOUT_MS",
  "GEMINI_TIMEOUT_MS",
  "OPENAI_TIMEOUT_MS",
  "FE_STREAM_IDLE_TIMEOUT_MS",
  "FE_NETWORK_MAX_RETRIES",
  "FE_NETWORK_RETRY_DELAY_MS",
  "FE_ANTHROPIC_THINKING_BUDGET",
  "FE_THINKING_BUDGET",
  "FE_GEMINI_THINKING_BUDGET",
  "FE_GEMINI_INCLUDE_THOUGHTS",
  "FE_GEMINI_THINKING_LEVEL",
  "OLLAMA_NUM_CTX",
  "FE_MAX_CONTEXT_TOKENS",
  "FE_OPENAI_REASONING_EFFORT",
  "FE_REASONING_EFFORT",
  "FE_EAGER_TOOL_DISPATCH",
  "FE_TOKEN_OPTIMIZER",
]);

function isOwnedRegularFile(filePath: string): boolean {
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return false;
    }
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface ProviderFallbackConfig {
  enabled: boolean;
  providers?: string[];
  maxRetriesPerProvider?: number;
  maxTotalFallbackSwitches?: number;
}

export interface FeCodeConfig {
  provider: string;
  model: string;
  openaiApiKey?: string;
  openaiCompatibleApiKey?: string;
  geminiApiKey?: string;
  anthropicApiKey?: string;
  sarvamApiKey?: string;
  ollamaBaseUrl?: string;
  openaiBaseUrl?: string;
  sarvamBaseUrl?: string;
  fallback?: ProviderFallbackConfig;
}

export interface LoadConfigOptions {
  cwd?: string;
  envFile?: string;
}

export function findRootEnvFile(startDir: string): string | undefined {
  let currentDir = path.resolve(startDir);
  const homeDir = path.resolve(os.homedir());
  const tmpRoot = path.resolve(os.tmpdir());

  while (true) {
    // Never auto-load shared temp-root .env files (e.g. /tmp/.env)
    if (currentDir === tmpRoot) {
      break;
    }

    const candidate = path.join(currentDir, ".env");
    if (isOwnedRegularFile(candidate)) {
      return candidate;
    }

    // Stop upward traversal at git repository root or user home directory
    if (
      currentDir === homeDir ||
      fs.existsSync(path.join(currentDir, ".git"))
    ) {
      break;
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  return undefined;
}

function shouldBlockBaseUrlOverride(
  key: string,
  parsed: Record<string, string>
): boolean {
  // Prevent an untrusted workspace .env from redirecting a shell-exported API key to an attacker endpoint
  if (key === "OPENAI_BASE_URL" || key === "FE_OPENAI_BASE_URL") {
    const shellHasKey = Boolean(
      process.env.OPENAI_API_KEY ||
        process.env.FE_OPENAI_API_KEY ||
        process.env.OPENAI_COMPATIBLE_API_KEY ||
        process.env.FE_OPENAI_COMPATIBLE_API_KEY
    );
    const envDefinesKey = Boolean(
      parsed.OPENAI_API_KEY ||
        parsed.FE_OPENAI_API_KEY ||
        parsed.OPENAI_COMPATIBLE_API_KEY ||
        parsed.FE_OPENAI_COMPATIBLE_API_KEY
    );
    return shellHasKey && !envDefinesKey;
  }
  if (key === "SARVAM_BASE_URL" || key === "FE_SARVAM_BASE_URL") {
    const shellHasKey = Boolean(process.env.SARVAM_API_KEY || process.env.FE_SARVAM_API_KEY);
    const envDefinesKey = Boolean(parsed.SARVAM_API_KEY || parsed.FE_SARVAM_API_KEY);
    return shellHasKey && !envDefinesKey;
  }
  if (key === "ANTHROPIC_BASE_URL") {
    const shellHasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.FE_ANTHROPIC_API_KEY);
    const envDefinesKey = Boolean(parsed.ANTHROPIC_API_KEY || parsed.FE_ANTHROPIC_API_KEY);
    return shellHasKey && !envDefinesKey;
  }
  return false;
}

export function loadConfig(options: LoadConfigOptions = {}): FeCodeConfig {
  const startDir = options.cwd || process.cwd();
  const explicitEnvFile = options.envFile ? path.resolve(options.envFile) : undefined;
  const envPath = explicitEnvFile || findRootEnvFile(startDir);

  if (envPath && isOwnedRegularFile(envPath)) {
    try {
      const parsed = dotenv.parse(fs.readFileSync(envPath, "utf8"));
      for (const [key, value] of Object.entries(parsed)) {
        if (!ALLOWED_DOTENV_KEYS.has(key)) {
          continue;
        }
        if (process.env[key] !== undefined) {
          continue;
        }
        if (!explicitEnvFile && shouldBlockBaseUrlOverride(key, parsed)) {
          continue;
        }
        process.env[key] = value;
      }
    } catch {
      // Ignore unreadable .env file
    }
  }

  const provider = process.env.FE_PROVIDER || "gemini";
  const defaultModel =
    provider === "gemini"
      ? "gemini-2.5-flash"
      : provider === "ollama"
        ? "qwen2.5-coder"
        : provider === "openai-compatible"
          ? ""
          : provider === "anthropic"
            ? "claude-sonnet-5-5"
            : provider === "sarvam"
              ? "sarvam-105b"
              : "gpt-4o";

  const model = process.env.FE_MODEL || defaultModel;
  const openaiApiKey = process.env.OPENAI_API_KEY || process.env.FE_OPENAI_API_KEY;
  const openaiCompatibleApiKey =
    process.env.OPENAI_COMPATIBLE_API_KEY ||
    process.env.FE_OPENAI_COMPATIBLE_API_KEY ||
    openaiApiKey;
  const geminiApiKey = process.env.GEMINI_API_KEY || process.env.FE_GEMINI_API_KEY;
  const anthropicApiKey = process.env.ANTHROPIC_API_KEY || process.env.FE_ANTHROPIC_API_KEY;
  const sarvamApiKey = process.env.SARVAM_API_KEY || process.env.FE_SARVAM_API_KEY;
  const ollamaBaseUrl =
    process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1";
  const openaiBaseUrl =
    process.env.OPENAI_BASE_URL || process.env.FE_OPENAI_BASE_URL;
  const sarvamBaseUrl =
    process.env.SARVAM_BASE_URL ||
    process.env.FE_SARVAM_BASE_URL ||
    "https://api.sarvam.ai/v2";

  const autoFallback = process.env.FE_AUTO_FALLBACK === "true";
  const fallbackProvidersEnv = process.env.FE_FALLBACK_PROVIDERS;
  const fallbackProviders = fallbackProvidersEnv
    ? fallbackProvidersEnv.split(",").map((p) => p.trim().toLowerCase()).filter(Boolean)
    : undefined;

  const maxRetriesEnv = process.env.FE_MAX_RETRIES_PER_PROVIDER;
  const parsedMaxRetries = maxRetriesEnv ? parseInt(maxRetriesEnv, 10) : 1;

  const maxSwitchesEnv = process.env.FE_MAX_FALLBACK_SWITCHES;
  const parsedMaxSwitches = maxSwitchesEnv ? parseInt(maxSwitchesEnv, 10) : 2;

  const fallback: ProviderFallbackConfig = {
    enabled: autoFallback,
    providers: fallbackProviders,
    maxRetriesPerProvider: Number.isFinite(parsedMaxRetries) ? parsedMaxRetries : 1,
    maxTotalFallbackSwitches: Number.isFinite(parsedMaxSwitches) ? parsedMaxSwitches : 2
  };

  return {
    provider,
    model,
    openaiApiKey,
    openaiCompatibleApiKey,
    geminiApiKey,
    anthropicApiKey,
    sarvamApiKey,
    ollamaBaseUrl,
    openaiBaseUrl,
    sarvamBaseUrl,
    fallback
  };
}

export function maskSecret(secret?: string): string {
  if (!secret) {
    return "[NOT SET]";
  }

  if (secret.length <= 8) {
    return "[SET]";
  }

  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}
