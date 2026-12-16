import OpenAI from "openai";
import type {
  ModelCapabilities,
  ModelEvent,
  ModelProvider,
  ModelRequest
} from "../../types.js";
import { OpenAICompatibleModelProvider } from "../openai-compatible/index.js";
import { sanitizeApiKey, sanitizeBaseUrl } from "../../sanitization.js";

export const DEFAULT_SARVAM_BASE_URL = "https://api.sarvam.ai/v2";
export const DEFAULT_SARVAM_MODEL = "sarvam-105b";

export interface SarvamProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  client?: OpenAI;
  clientFactory?: () => OpenAI;
  extraBody?: Record<string, unknown>;
  maxContextTokens?: number;
  timeoutMs?: number;
  streamIdleTimeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

/**
 * Sarvam AI model provider using the OpenAI-compatible v2 Chat Completions API.
 * Supports streaming, reasoning tokens, and native tool calling.
 */
export class SarvamModelProvider implements ModelProvider {
  public readonly id = "sarvam";
  public readonly baseUrl: string;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly delegate: OpenAICompatibleModelProvider;

  public readonly capabilities: ModelCapabilities;

  public getLastRetryCount(): number {
    return this.delegate.getLastRetryCount();
  }

  constructor(options: SarvamProviderOptions = {}) {
    const rawBaseUrl =
      sanitizeBaseUrl(
        options.baseUrl ||
          process.env.SARVAM_BASE_URL ||
          process.env.FE_SARVAM_BASE_URL
      ) || DEFAULT_SARVAM_BASE_URL;

    try {
      const parsedUrl = new URL(rawBaseUrl);
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        throw new Error(
          `Sarvam provider received an invalid base URL: "${rawBaseUrl}". It must be an HTTP or HTTPS URL.`
        );
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes("It must be an HTTP")) {
        throw err;
      }
      throw new Error(
        `Sarvam provider received an invalid base URL: "${rawBaseUrl}".`
      );
    }
    this.baseUrl = rawBaseUrl;

    const rawApiKey =
      options.apiKey ||
      process.env.SARVAM_API_KEY ||
      process.env.FE_SARVAM_API_KEY;
    const apiKey = sanitizeApiKey(rawApiKey);

    if (!apiKey) {
      throw new Error(
        "Sarvam provider requires an API key. Please set SARVAM_API_KEY."
      );
    }
    this.apiKey = apiKey;

    const model = options.model || process.env.FE_MODEL || DEFAULT_SARVAM_MODEL;
    if (!model || !model.trim()) {
      throw new Error(
        "Sarvam provider requires a model identifier. Please set FE_MODEL."
      );
    }
    this.model = model.trim();

    const defaultContextTokens = this.model.toLowerCase().includes("conversations")
      ? 32000
      : 128000;
    const maxContextTokens =
      typeof options.maxContextTokens === "number" && options.maxContextTokens > 0
        ? options.maxContextTokens
        : defaultContextTokens;

    this.capabilities = {
      streaming: true,
      toolCalling: true,
      vision: false,
      maxContextTokens
    };

    const clientFactory =
      options.clientFactory ||
      (!options.client
        ? () =>
            new OpenAI({
              apiKey: this.apiKey,
              baseURL: this.baseUrl,
              defaultHeaders: {
                "api-subscription-key": this.apiKey
              },
              timeout:
                typeof options.timeoutMs === "number" && options.timeoutMs > 0
                  ? options.timeoutMs
                  : 60000,
              maxRetries:
                typeof options.maxRetries === "number" && options.maxRetries >= 0
                  ? options.maxRetries
                  : 3
            })
        : undefined);

    this.delegate = new OpenAICompatibleModelProvider({
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      model: this.model,
      client: options.client,
      clientFactory,
      extraBody: options.extraBody,
      maxContextTokens,
      timeoutMs: options.timeoutMs,
      streamIdleTimeoutMs: options.streamIdleTimeoutMs,
      maxRetries: options.maxRetries,
      retryDelayMs: options.retryDelayMs
    });
  }

  async *generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent> {
    for await (const event of this.delegate.generate(request, signal)) {
      if (event.type === "error") {
        yield {
          type: "error",
          error: this.formatSarvamError(event.error)
        };
      } else {
        yield event;
      }
    }
  }

  private formatSarvamError(error: Error): Error {
    const updatedMessage = error.message
      .replace(/OpenAI-compatible/g, "Sarvam")
      .replace(/OPENAI_API_KEY/g, "SARVAM_API_KEY");
    if (updatedMessage === error.message) {
      return error;
    }
    const formatted = new Error(updatedMessage);
    const errObj = error as unknown as Record<string, unknown>;
    if (errObj.code !== undefined) {
      Object.assign(formatted, { code: errObj.code });
    }
    if (error.cause !== undefined) {
      Object.assign(formatted, { cause: error.cause });
    }
    return formatted;
  }
}
