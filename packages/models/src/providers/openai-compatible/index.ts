import OpenAI from "openai";
import type {
  ModelCapabilities,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  TokenUsage
} from "../../types.js";
import type { ToolCall } from "../../tools/types.js";
import {
  attachErrorMetadata,
  classifyProviderError,
  scrubErrorSecret
} from "../../errors/classification.js";
import { sanitizeApiKey, sanitizeBaseUrl } from "../../sanitization.js";
import {
  appendOpenAISystemMessages,
  resolveEffectiveOpenAIReasoningEffort
} from "../requestHelpers.js";

export interface OpenAICompatibleProviderOptions {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  client?: OpenAI;
  clientFactory?: () => OpenAI;
  extraBody?: Record<string, unknown>;
  maxContextTokens?: number;
  timeoutMs?: number;
  streamIdleTimeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
}

interface AccumulatedToolCall {
  id: string;
  name: string;
  arguments: string;
}

export class OpenAICompatibleModelProvider implements ModelProvider {
  public readonly id = "openai-compatible";
  public readonly baseUrl: string;
  public readonly model: string;
  public readonly timeoutMs: number;
  public readonly streamIdleTimeoutMs: number;
  public readonly maxRetries: number;
  public readonly retryDelayMs: number;
  private readonly apiKey: string;
  private client: OpenAI;
  private readonly customClient?: OpenAI;
  private readonly clientFactory?: () => OpenAI;
  private readonly extraBody?: Record<string, unknown>;
  private readonly reasoningEffort?: "minimal" | "low" | "medium" | "high";
  private lastRetryCount = 0;

  public readonly capabilities: ModelCapabilities;

  constructor(options: OpenAICompatibleProviderOptions = {}) {
    const candidateBaseUrl =
      options.baseUrl ||
      process.env.OPENAI_BASE_URL ||
      process.env.FE_OPENAI_BASE_URL;
    const rawBaseUrl = sanitizeBaseUrl(candidateBaseUrl);

    if (!rawBaseUrl) {
      const trimmedCandidate =
        typeof candidateBaseUrl === "string" ? candidateBaseUrl.trim() : "";
      if (!trimmedCandidate) {
        throw new Error(
          "OpenAI-compatible provider requires a base URL. Please set OPENAI_BASE_URL."
        );
      }

      try {
        const parsedUrl = new URL(trimmedCandidate);
        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
          throw new Error(
            `OpenAI-compatible provider received an invalid base URL: "${trimmedCandidate}". It must be an HTTP or HTTPS URL.`
          );
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.message.includes("It must be an HTTP")) {
          throw err;
        }
      }

      throw new Error(
        `OpenAI-compatible provider received an invalid base URL: "${trimmedCandidate}".`
      );
    }
    this.baseUrl = rawBaseUrl;

    const rawApiKey =
      options.apiKey ||
      process.env.OPENAI_COMPATIBLE_API_KEY ||
      process.env.FE_OPENAI_COMPATIBLE_API_KEY ||
      process.env.OPENAI_API_KEY ||
      process.env.FE_OPENAI_API_KEY;
    const apiKey = sanitizeApiKey(rawApiKey);

    if (!apiKey) {
      throw new Error(
        "OpenAI-compatible provider requires an API key. Please set OPENAI_API_KEY."
      );
    }
    this.apiKey = apiKey;

    const model = options.model || process.env.FE_MODEL;
    if (!model || !model.trim()) {
      throw new Error(
        "OpenAI-compatible provider requires a model identifier. Please set FE_MODEL."
      );
    }
    this.model = model.trim();

    this.extraBody = options.extraBody;

    const envTimeout = process.env.FE_REQUEST_TIMEOUT_MS || process.env.OPENAI_TIMEOUT_MS;
    let parsedEnvTimeout: number | undefined;
    if (envTimeout) {
      const parsed = parseInt(envTimeout, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        parsedEnvTimeout = parsed;
      }
    }
    this.timeoutMs =
      typeof options.timeoutMs === "number" && options.timeoutMs >= 0
        ? options.timeoutMs
        : (parsedEnvTimeout ?? 60000);

    const envIdleTimeout = process.env.FE_STREAM_IDLE_TIMEOUT_MS;
    let parsedEnvIdleTimeout: number | undefined;
    if (envIdleTimeout) {
      const parsed = parseInt(envIdleTimeout, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        parsedEnvIdleTimeout = parsed;
      }
    }
    this.streamIdleTimeoutMs =
      typeof options.streamIdleTimeoutMs === "number" && options.streamIdleTimeoutMs >= 0
        ? options.streamIdleTimeoutMs
        : (parsedEnvIdleTimeout ?? 45000);

    const maxContextTokens =
      typeof options.maxContextTokens === "number" && options.maxContextTokens > 0
        ? options.maxContextTokens
        : 128000;

    this.capabilities = {
      streaming: true,
      toolCalling: true,
      vision: true,
      maxContextTokens
    };

    const envMaxRetries = process.env.FE_NETWORK_MAX_RETRIES;
    let parsedMaxRetries: number | undefined;
    if (envMaxRetries) {
      const parsed = parseInt(envMaxRetries, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        parsedMaxRetries = parsed;
      }
    }
    this.maxRetries =
      typeof options.maxRetries === "number" && options.maxRetries >= 0
        ? options.maxRetries
        : (parsedMaxRetries ?? 3);

    const envRetryDelay = process.env.FE_NETWORK_RETRY_DELAY_MS;
    let parsedRetryDelay: number | undefined;
    if (envRetryDelay) {
      const parsed = parseInt(envRetryDelay, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        parsedRetryDelay = parsed;
      }
    }
    this.retryDelayMs =
      typeof options.retryDelayMs === "number" && options.retryDelayMs >= 0
        ? options.retryDelayMs
        : (parsedRetryDelay ?? 500);

    this.customClient = options.client;
    const rawEffort = (
      options.reasoningEffort ||
      process.env.FE_OPENAI_REASONING_EFFORT ||
      process.env.FE_REASONING_EFFORT ||
      ""
    )
      .trim()
      .toLowerCase();
    if (
      rawEffort === "minimal" ||
      rawEffort === "low" ||
      rawEffort === "medium" ||
      rawEffort === "high"
    ) {
      this.reasoningEffort = rawEffort;
    }
    this.clientFactory = options.clientFactory;
    this.client =
      this.customClient ||
      (this.clientFactory ? this.clientFactory() : this.createClientInstance());
  }

  public getLastRetryCount(): number {
    return this.lastRetryCount;
  }

  private createClientInstance(): OpenAI {
    return new OpenAI({
      apiKey: this.apiKey,
      baseURL: this.baseUrl,
      timeout: this.timeoutMs > 0 ? this.timeoutMs : undefined,
      // Retries are managed by OpenAICompatibleModelProvider's outer loop to avoid N*N amplification.
      maxRetries: 0
    });
  }

  private refreshClient(): void {
    if (this.clientFactory) {
      this.client = this.clientFactory();
    } else if (!this.customClient) {
      this.client = this.createClientInstance();
    }
  }

  private isTransientConnectionError(err: unknown): boolean {
    if (!err) return false;
    const classification = classifyProviderError(err);
    if (classification.category === "transient_network" || classification.isRetryable) {
      return true;
    }
    const errorObj = err as Record<string, unknown>;
    const name = typeof errorObj.name === "string" ? errorObj.name : "";
    const msg = typeof errorObj.message === "string" ? errorObj.message.toLowerCase() : "";
    const causeObj = errorObj.cause as Record<string, unknown> | undefined;
    const causeMsg = typeof causeObj?.message === "string" ? causeObj.message.toLowerCase() : "";
    const causeCode = typeof causeObj?.code === "string" ? causeObj.code : "";
    const code = typeof errorObj.code === "string" ? errorObj.code : causeCode;

    return (
      name === "APIConnectionError" ||
      name === "APIConnectionTimeoutError" ||
      code === "ECONNRESET" ||
      code === "ETIMEDOUT" ||
      code === "ECONNREFUSED" ||
      code === "UND_ERR_SOCKET" ||
      msg.includes("econnreset") ||
      msg.includes("connection reset") ||
      msg.includes("socket hang up") ||
      msg.includes("connection error") ||
      msg.includes("fetch failed") ||
      msg.includes("network error") ||
      causeMsg.includes("econnreset") ||
      causeMsg.includes("connection reset") ||
      causeMsg.includes("socket hang up")
    );
  }

  private calculateBackoffDelay(attempt: number): number {
    const base = this.retryDelayMs * Math.pow(2, attempt - 1);
    const jitter = Math.floor(Math.random() * Math.min(200, base * 0.25));
    return Math.min(10000, base + jitter);
  }

  private async sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0 || signal?.aborted) return;
    return new Promise((resolve) => {
      let timer: NodeJS.Timeout | null = null;
      const onAbort = () => {
        if (timer) clearTimeout(timer);
        resolve();
      };
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      timer = setTimeout(() => {
        if (signal) {
          signal.removeEventListener("abort", onAbort);
        }
        resolve();
      }, ms);
    });
  }

  async *generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent> {
    if (signal?.aborted) {
      yield { type: "error", error: new Error("Request aborted") };
      return;
    }

    const openAiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [];

    appendOpenAISystemMessages(openAiMessages, request);

    for (const msg of request.messages) {
      if (msg.role === "system") {
        openAiMessages.push({
          role: "system",
          content: msg.content || ""
        });
      } else if (msg.role === "user") {
        openAiMessages.push({
          role: "user",
          content: msg.content || ""
        });
      } else if (msg.role === "assistant") {
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          openAiMessages.push({
            role: "assistant",
            content: msg.content || null,
            tool_calls: msg.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function" as const,
              function: {
                name: tc.name,
                arguments:
                  typeof tc.arguments === "string"
                    ? tc.arguments
                    : JSON.stringify(tc.arguments || {})
              }
            }))
          });
        } else {
          openAiMessages.push({
            role: "assistant",
            content: msg.content || ""
          });
        }
      } else if (msg.role === "tool") {
        openAiMessages.push({
          role: "tool",
          tool_call_id: msg.toolCallId || "",
          content: msg.content || ""
        });
      }
    }

    const openAiTools = request.tools?.length
      ? request.tools.map((t) => ({
          type: "function" as const,
          function: {
            name: t.name,
            description: t.description,
            parameters: (t.inputSchema as Record<string, unknown>) || {
              type: "object",
              properties: {}
            }
          }
        }))
      : undefined;

    this.lastRetryCount = 0;
    let attempt = 0;
    while (attempt <= this.maxRetries) {
      if (signal?.aborted) {
        yield { type: "error", error: new Error("Request aborted") };
        return;
      }

      attempt++;
      this.lastRetryCount = attempt - 1;
      const timeoutController = new AbortController();
      let timeoutError: Error | null = null;
      let requestTimer: NodeJS.Timeout | null = null;
      let streamIdleTimer: NodeJS.Timeout | null = null;

      const onCallerAbort = () => {
        timeoutController.abort(signal?.reason || new Error("Request aborted"));
      };

      if (signal) {
        signal.addEventListener("abort", onCallerAbort, { once: true });
      }

      try {
        if (this.timeoutMs > 0) {
          requestTimer = setTimeout(() => {
            timeoutError = new Error(
              `OpenAI-compatible request timed out after ${this.timeoutMs}ms (model: "${this.model}", baseUrl: "${this.baseUrl}").`
            );
            timeoutController.abort(timeoutError);
          }, this.timeoutMs);
        }

        const effectiveReasoningEffort = resolveEffectiveOpenAIReasoningEffort(
          this.reasoningEffort,
          request.reasoningEffort,
          this.model
        );
        let stream: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;
        try {
          stream = (await this.client.chat.completions.create(
            {
              model: this.model,
              messages: openAiMessages,
              tools: openAiTools,
              stream: true,
              stream_options: {
                include_usage: true
              },
              ...(effectiveReasoningEffort ? { reasoning_effort: effectiveReasoningEffort } : {}),
              ...(this.extraBody || {})
            } as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming,
            {
              signal: timeoutController.signal,
              timeout: this.timeoutMs > 0 ? this.timeoutMs : undefined
            }
          )) as unknown as AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;
        } catch (err: unknown) {
          if (timeoutError) {
            throw timeoutError;
          }
          if (signal?.aborted) {
            throw new Error("Request aborted");
          }

          if (this.isTransientConnectionError(err) && attempt <= this.maxRetries) {
            this.refreshClient();
            const delay = this.calculateBackoffDelay(attempt);
            await this.sleepWithAbort(delay, signal);
            continue;
          }
          throw err;
        } finally {
          if (requestTimer) {
            clearTimeout(requestTimer);
            requestTimer = null;
          }
        }

        let usage: TokenUsage | undefined;
        let isThinking = false;
        const accumulatedToolCalls = new Map<number, AccumulatedToolCall>();

        const resetStreamIdleTimer = () => {
          if (streamIdleTimer) {
            clearTimeout(streamIdleTimer);
            streamIdleTimer = null;
          }
          if (this.streamIdleTimeoutMs > 0) {
            streamIdleTimer = setTimeout(() => {
              timeoutError = new Error(
                `OpenAI-compatible stream stalled: no data received for ${this.streamIdleTimeoutMs}ms (model: "${this.model}").`
              );
              timeoutController.abort(timeoutError);
            }, this.streamIdleTimeoutMs);
          }
        };

        resetStreamIdleTimer();

        let chunksReceivedCount = 0;
        try {
          for await (const chunk of stream) {
            chunksReceivedCount++;
            resetStreamIdleTimer();

            if (signal?.aborted) {
              throw new Error("Request aborted");
            }

            const delta = chunk.choices[0]?.delta;
            const deltaAny = delta as
              | (typeof delta & {
                  reasoning?: string;
                  reasoning_content?: string;
                })
              | undefined;
            const reasoningChunk =
              deltaAny?.reasoning || deltaAny?.reasoning_content;

            if (reasoningChunk) {
              if (!isThinking) {
                isThinking = true;
                yield { type: "text_delta", content: "<think>" };
              }
              yield { type: "text_delta", content: reasoningChunk };
            }

            if (delta?.content) {
              if (isThinking) {
                isThinking = false;
                yield { type: "text_delta", content: "</think>" };
              }
              yield { type: "text_delta", content: delta.content };
            }

            if (delta?.tool_calls) {
              if (isThinking) {
                isThinking = false;
                yield { type: "text_delta", content: "</think>" };
              }
              for (const tcDelta of delta.tool_calls) {
                const index = typeof tcDelta.index === "number" ? tcDelta.index : 0;
                const existing = accumulatedToolCalls.get(index) || {
                  id: "",
                  name: "",
                  arguments: ""
                };

                if (tcDelta.id) existing.id += tcDelta.id;
                if (tcDelta.function?.name) existing.name += tcDelta.function.name;
                if (tcDelta.function?.arguments) {
                  existing.arguments += tcDelta.function.arguments;
                }

                accumulatedToolCalls.set(index, existing);
              }
            }

            if (chunk.usage) {
              const nextUsage: TokenUsage = {
                inputTokens: chunk.usage.prompt_tokens,
                outputTokens: chunk.usage.completion_tokens,
                totalTokens: chunk.usage.total_tokens
              };
              const cached = chunk.usage.prompt_tokens_details?.cached_tokens;
              if (typeof cached === "number") {
                nextUsage.cachedTokens = cached;
              }
              const reasoning = chunk.usage.completion_tokens_details?.reasoning_tokens;
              if (typeof reasoning === "number") {
                nextUsage.reasoningTokens = reasoning;
              }
              usage = nextUsage;
            }
          }
        } catch (streamErr: unknown) {
          if (timeoutError) {
            throw timeoutError;
          }
          if (signal?.aborted) {
            throw new Error("Request aborted");
          }

          if (chunksReceivedCount === 0 && this.isTransientConnectionError(streamErr) && attempt <= this.maxRetries) {
            this.refreshClient();
            const delay = this.calculateBackoffDelay(attempt);
            await this.sleepWithAbort(delay, signal);
            continue;
          }
          throw streamErr;
        } finally {
          if (streamIdleTimer) {
            clearTimeout(streamIdleTimer);
            streamIdleTimer = null;
          }
        }

        if (isThinking) {
          isThinking = false;
          yield { type: "text_delta", content: "</think>" };
        }

        for (const [, callData] of accumulatedToolCalls) {
          let parsedArgs: unknown = {};
          if (callData.arguments && callData.arguments.trim()) {
            try {
              parsedArgs = JSON.parse(callData.arguments);
            } catch {
              parsedArgs = callData.arguments;
            }
          }

          const call: ToolCall = {
            id:
              callData.id ||
              `call_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
            name: callData.name,
            arguments: parsedArgs
          };

          yield { type: "tool_call", call };
        }

        yield { type: "completed", usage };
        return;
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        const errorObj = error as unknown as Record<string, unknown>;
        const cause = errorObj.cause as Record<string, unknown> | undefined;
        const causeMsg = typeof cause?.message === "string" ? cause.message : "";
        const causeCode = typeof cause?.code === "string" ? cause.code : undefined;
        const errCode = typeof errorObj.code === "string"
          ? (errorObj.code as string)
          : causeCode;

        let sanitized = scrubErrorSecret(error.message, this.apiKey);
        if (causeMsg) {
          sanitized = `${sanitized} (${scrubErrorSecret(causeMsg, this.apiKey)})`;
        }
        let message = sanitized;

        if (timeoutError) {
          message = (timeoutError as Error).message;
        } else if (
          errCode === "ECONNRESET" ||
          sanitized.toLowerCase().includes("econnreset") ||
          sanitized.toLowerCase().includes("connection reset") ||
          sanitized.toLowerCase().includes("socket hang up")
        ) {
          message = `OpenAI-compatible connection reset by peer (ECONNRESET) on ${this.baseUrl} after ${attempt} attempt(s). Original error: ${sanitized}`;
        } else if (
          sanitized.toLowerCase().includes("timed out") ||
          sanitized.toLowerCase().includes("timeout") ||
          sanitized.toLowerCase().includes("stream stalled") ||
          error.name === "TimeoutError" ||
          error.name === "APIConnectionTimeoutError"
        ) {
          message = sanitized;
        } else if (
          sanitized.includes("401") ||
          sanitized.toLowerCase().includes("unauthorized") ||
          sanitized.toLowerCase().includes("invalid api key") ||
          sanitized.toLowerCase().includes("incorrect api key")
        ) {
          message = `OpenAI-compatible provider authentication failed (401 Unauthorized). Please check your OPENAI_API_KEY. Endpoint: ${this.baseUrl}. Original error: ${sanitized}`;
        } else if (
          sanitized.includes("404") ||
          sanitized.toLowerCase().includes("model not found") ||
          sanitized.toLowerCase().includes("does not exist") ||
          sanitized.toLowerCase().includes("unknown model")
        ) {
          message = `Model '${this.model}' was rejected by the configured endpoint (${this.baseUrl}) (404 Not Found). Original error: ${sanitized}`;
        } else if (
          sanitized.includes("429") ||
          sanitized.toLowerCase().includes("too many requests") ||
          sanitized.toLowerCase().includes("rate limit") ||
          sanitized.toLowerCase().includes("quota")
        ) {
          message = `OpenAI-compatible provider quota exceeded or rate limit reached (429 RateLimit). Endpoint: ${this.baseUrl}. Original error: ${sanitized}`;
        }

        const outError = attachErrorMetadata(new Error(message), error);

        yield { type: "error", error: outError };
        return;
      } finally {
        if (requestTimer) {
          clearTimeout(requestTimer);
        }
        if (streamIdleTimer) {
          clearTimeout(streamIdleTimer);
        }
        if (signal) {
          signal.removeEventListener("abort", onCallerAbort);
        }
      }
    }
  }
}
