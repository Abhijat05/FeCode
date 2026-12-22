import { OpenAIModelProvider } from "./providers/openai/index.js";
import { OpenAICompatibleModelProvider } from "./providers/openai-compatible/index.js";
import { GeminiModelProvider } from "./providers/gemini/index.js";
import { OllamaModelProvider } from "./providers/ollama/index.js";
import { AnthropicModelProvider } from "./providers/anthropic/index.js";
import { SarvamModelProvider } from "./providers/sarvam/index.js";
import { FallbackModelProvider, type FallbackEvent, type FallbackCandidate } from "./fallback/fallbackProvider.js";
import type { ModelProvider } from "./types.js";

export interface ModelConfig {
  provider: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

export function createModelProvider(config: ModelConfig): ModelProvider {
  const providerName = config.provider.toLowerCase().trim();

  switch (providerName) {
    case "openai":
      return new OpenAIModelProvider({
        apiKey: config.apiKey,
        model: config.model,
        baseURL: config.baseUrl
      });
    case "openai-compatible":
      return new OpenAICompatibleModelProvider({
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model: config.model
      });
    case "gemini":
      return new GeminiModelProvider({
        apiKey: config.apiKey,
        model: config.model
      });
    case "ollama":
      return new OllamaModelProvider({
        baseUrl: config.baseUrl,
        model: config.model
      });
    case "anthropic":
      return new AnthropicModelProvider({
        apiKey: config.apiKey,
        model: config.model,
        baseURL: config.baseUrl
      });
    case "sarvam":
      return new SarvamModelProvider({
        apiKey: config.apiKey,
        model: config.model,
        baseUrl: config.baseUrl
      });
    default:
      throw new Error(`Unsupported model provider: ${config.provider}`);
  }
}

const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

export interface FallbackConfigOptions {
  primaryProvider: string;
  primaryModel?: string;
  fallbackProviders?: string[];
  geminiApiKey?: string;
  openaiApiKey?: string;
  openaiCompatibleApiKey?: string;
  anthropicApiKey?: string;
  sarvamApiKey?: string;
  ollamaBaseUrl?: string;
  openaiBaseUrl?: string;
  openaiCompatibleBaseUrl?: string;
  sarvamBaseUrl?: string;
  maxRetriesPerProvider?: number;
  maxTotalFallbackSwitches?: number;
  onFallback?: (event: FallbackEvent) => void;
  onProviderAttempt?: (providerId: string, attempt: number) => void;
}

export function createConfiguredFallbackChain(
  options: FallbackConfigOptions
): FallbackModelProvider {
  const primaryName = options.primaryProvider.toLowerCase().trim();
  const geminiKey = options.geminiApiKey || process.env.GEMINI_API_KEY;
  const openaiKey = options.openaiApiKey || process.env.OPENAI_API_KEY;
  const openaiCompatibleKey =
    options.openaiCompatibleApiKey ||
    process.env.OPENAI_COMPATIBLE_API_KEY ||
    process.env.FE_OPENAI_COMPATIBLE_API_KEY;
  const anthropicKey =
    options.anthropicApiKey ||
    process.env.ANTHROPIC_API_KEY ||
    process.env.FE_ANTHROPIC_API_KEY;
  const sarvamKey =
    options.sarvamApiKey ||
    process.env.SARVAM_API_KEY ||
    process.env.FE_SARVAM_API_KEY;
  const ollamaUrl = options.ollamaBaseUrl || process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1";
  const openaiCompatibleUrl =
    options.openaiCompatibleBaseUrl ||
    options.openaiBaseUrl ||
    process.env.OPENAI_BASE_URL ||
    process.env.FE_OPENAI_BASE_URL;
  const sarvamUrl =
    options.sarvamBaseUrl ||
    process.env.SARVAM_BASE_URL ||
    process.env.FE_SARVAM_BASE_URL ||
    "https://api.sarvam.ai/v2";

  const candidates: FallbackCandidate[] = [];
  const addedProviders = new Set<string>();

  // 1. Add primary provider
  const primaryApiKey =
    primaryName === "gemini"
      ? geminiKey
      : primaryName === "openai"
        ? openaiKey
        : primaryName === "openai-compatible"
          ? openaiCompatibleKey
          : primaryName === "anthropic"
            ? anthropicKey
            : primaryName === "sarvam"
              ? sarvamKey
              : undefined;

  const primaryBaseUrl =
    primaryName === "ollama"
      ? ollamaUrl
      : primaryName === "openai-compatible"
        ? openaiCompatibleUrl
        : primaryName === "sarvam"
          ? sarvamUrl
          : primaryName === "openai"
            ? options.openaiBaseUrl
            : undefined;

  const primaryProvider = createModelProvider({
    provider: primaryName,
    model: options.primaryModel,
    apiKey: primaryApiKey,
    baseUrl: primaryBaseUrl
  });
  candidates.push({
    provider: primaryProvider,
    maxRetries: options.maxRetriesPerProvider ?? 1
  });
  addedProviders.add(primaryName);

  // 2. Determine ordered list of potential fallback provider names
  const candidateNames = options.fallbackProviders && options.fallbackProviders.length > 0
    ? options.fallbackProviders.map((p) => p.toLowerCase().trim())
    : ["gemini", "openai", "anthropic", "ollama"];

  for (const name of candidateNames) {
    if (addedProviders.has(name)) {
      continue;
    }

    if (name === "gemini") {
      if (geminiKey) {
        candidates.push({
          provider: new GeminiModelProvider({
            apiKey: geminiKey,
            model: "gemini-2.5-flash"
          }),
          maxRetries: options.maxRetriesPerProvider ?? 1
        });
        addedProviders.add(name);
      }
    } else if (name === "openai") {
      if (openaiKey) {
        candidates.push({
          provider: new OpenAIModelProvider({
            apiKey: openaiKey,
            model: "gpt-4o",
            baseURL: DEFAULT_OPENAI_BASE_URL
          }),
          maxRetries: options.maxRetriesPerProvider ?? 1
        });
        addedProviders.add(name);
      }
    } else if (name === "openai-compatible") {
      if (openaiCompatibleKey && openaiCompatibleUrl) {
        candidates.push({
          provider: new OpenAICompatibleModelProvider({
            baseUrl: openaiCompatibleUrl,
            apiKey: openaiCompatibleKey,
            model: options.primaryModel || process.env.FE_MODEL || "deepseek-ai/deepseek-v4.1-flash"
          }),
          maxRetries: options.maxRetriesPerProvider ?? 1
        });
        addedProviders.add(name);
      }
    } else if (name === "anthropic") {
      if (anthropicKey) {
        candidates.push({
          provider: new AnthropicModelProvider({
            apiKey: anthropicKey,
            model: "claude-sonnet-5-5"
          }),
          maxRetries: options.maxRetriesPerProvider ?? 1
        });
        addedProviders.add(name);
      }
    } else if (name === "sarvam") {
      if (sarvamKey) {
        candidates.push({
          provider: new SarvamModelProvider({
            apiKey: sarvamKey,
            baseUrl: sarvamUrl,
            model: "sarvam-105b"
          }),
          maxRetries: options.maxRetriesPerProvider ?? 1
        });
        addedProviders.add(name);
      }
    } else if (name === "ollama") {
      candidates.push({
        provider: new OllamaModelProvider({
          baseUrl: ollamaUrl,
          model: "qwen2.5-coder"
        }),
        maxRetries: options.maxRetriesPerProvider ?? 1
      });
      addedProviders.add(name);
    }
  }

  return new FallbackModelProvider({
    candidates,
    maxTotalFallbackSwitches: options.maxTotalFallbackSwitches,
    onFallback: options.onFallback,
    onProviderAttempt: options.onProviderAttempt
  });
}
