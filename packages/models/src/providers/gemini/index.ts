import { GoogleGenAI, type Content, type Tool as GeminiTool } from "@google/genai";
import { sanitizeApiKey } from "../../sanitization.js";
import { attachErrorMetadata, scrubErrorSecret } from "../../errors/classification.js";
import type {
  ModelCapabilities,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  TokenUsage
} from "../../types.js";
import type { ToolCall } from "../../tools/types.js";

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  client?: GoogleGenAI;
  timeoutMs?: number;
  streamIdleTimeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  thinkingBudget?: number;
  includeThoughts?: boolean;
  thinkingLevel?: string;
}

interface GeminiStreamChunk {
  text?: string;
  functionCalls?: Array<{ name: string; args?: Record<string, unknown> }>;
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
        functionCall?: { name: string; args?: Record<string, unknown> };
      }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
    cachedContentTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

function parseOptionalPositiveInt(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

function parseOptionalNonNegativeInt(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : undefined;
}

function parseOptionalInt(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
}

function parseOptionalBool(raw: string | undefined): boolean | undefined {
  if (!raw || !raw.trim()) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return undefined;
}

function isRetryableGeminiError(err: unknown): boolean {
  const error = err instanceof Error ? err : new Error(String(err));
  const msg = error.message.toLowerCase();
  const status = (err as { status?: number })?.status;

  if (
    status === 401 ||
    status === 403 ||
    msg.includes("api_key_invalid") ||
    msg.includes("401 unauthorized") ||
    msg.includes("invalid api key")
  ) {
    return false;
  }

  if (msg.includes("request aborted") || error.name === "AbortError") {
    return false;
  }

  if (status !== undefined && status >= 500 && status < 600) {
    return true;
  }

  return (
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("econnrefused") ||
    msg.includes("enotfound") ||
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("504") ||
    msg.includes("500 internal")
  );
}

async function raceWithTimeoutAndAbort<T>(
  operation: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
  signal?: AbortSignal,
  onTimeout?: () => void
): Promise<T> {
  if (signal?.aborted) {
    throw new Error("Request aborted");
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbortHandler: (() => void) | undefined;

  const racePromises: Promise<T>[] = [operation];

  if (timeoutMs > 0) {
    racePromises.push(
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          onTimeout?.();
          reject(new Error(timeoutMessage));
        }, timeoutMs);
      })
    );
  }

  if (signal) {
    racePromises.push(
      new Promise<T>((_resolve, reject) => {
        onAbortHandler = () => reject(new Error("Request aborted"));
        signal.addEventListener("abort", onAbortHandler, { once: true });
      })
    );
  }

  try {
    return await Promise.race(racePromises);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (signal && onAbortHandler) {
      signal.removeEventListener("abort", onAbortHandler);
    }
  }
}

export class GeminiModelProvider implements ModelProvider {
  public readonly id = "gemini";
  public readonly model: string;
  private readonly apiKey: string;
  private readonly client: GoogleGenAI;
  private readonly timeoutMs: number;
  private readonly streamIdleTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly thinkingBudget?: number;
  private readonly includeThoughts?: boolean;
  private readonly thinkingLevel?: string;
  private lastRetryCount = 0;

  public readonly capabilities: ModelCapabilities = {
    streaming: true,
    toolCalling: true,
    vision: true,
    maxContextTokens: 1048576
  };

  constructor(options: GeminiProviderOptions = {}) {
    const rawApiKey = options.apiKey || process.env.GEMINI_API_KEY;
    const apiKey = sanitizeApiKey(rawApiKey);
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }
    this.apiKey = apiKey;
    this.model = (options.model || process.env.FE_MODEL || "gemini-2.5-flash").trim();
    this.timeoutMs =
      options.timeoutMs ??
      parseOptionalPositiveInt(process.env.FE_REQUEST_TIMEOUT_MS) ??
      parseOptionalPositiveInt(process.env.GEMINI_TIMEOUT_MS) ??
      60_000;
    this.streamIdleTimeoutMs =
      options.streamIdleTimeoutMs ??
      parseOptionalPositiveInt(process.env.FE_STREAM_IDLE_TIMEOUT_MS) ??
      45_000;
    this.maxRetries =
      options.maxRetries ??
      parseOptionalNonNegativeInt(process.env.FE_NETWORK_MAX_RETRIES) ??
      3;
    this.retryDelayMs =
      options.retryDelayMs ??
      parseOptionalPositiveInt(process.env.FE_NETWORK_RETRY_DELAY_MS) ??
      1000;
    this.thinkingBudget =
      options.thinkingBudget ??
      parseOptionalInt(process.env.FE_GEMINI_THINKING_BUDGET) ??
      parseOptionalInt(process.env.FE_THINKING_BUDGET);
    this.includeThoughts =
      options.includeThoughts ?? parseOptionalBool(process.env.FE_GEMINI_INCLUDE_THOUGHTS);
    this.thinkingLevel =
      options.thinkingLevel ?? (process.env.FE_GEMINI_THINKING_LEVEL?.trim() || undefined);
    this.client =
      options.client ||
      new GoogleGenAI({
        apiKey: this.apiKey
      });
  }

  public getLastRetryCount(): number {
    return this.lastRetryCount;
  }

  async *generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent> {
    try {
      if (signal?.aborted) {
        throw new Error("Request aborted");
      }

      const systemParts: string[] = [];
      const seenSystem = new Set<string>();
      const pushSystemPart = (raw?: string) => {
        const trimmed = raw?.trim();
        if (trimmed && !seenSystem.has(trimmed)) {
          systemParts.push(trimmed);
          seenSystem.add(trimmed);
        }
      };

      if (request.systemPrefixSplit?.staticPrefix) {
        pushSystemPart(request.systemPrefixSplit.staticPrefix);
        pushSystemPart(request.systemPrefixSplit.dynamicSuffix);
      } else {
        pushSystemPart(request.system);
      }
      for (const msg of request.messages) {
        if (msg.role === "system") {
          pushSystemPart(msg.content);
        }
      }
      const combinedSystemInstruction =
        systemParts.length > 0 ? systemParts.join("\n\n") : undefined;

      const geminiContents: Content[] = [];

      for (const msg of request.messages) {
        if (msg.role === "system") {
          continue;
        } else if (msg.role === "user") {
          const last = geminiContents[geminiContents.length - 1];
          if (
            last &&
            last.role === "user" &&
            Array.isArray(last.parts) &&
            !last.parts.some(
              (p) => typeof p === "object" && p !== null && "functionResponse" in p
            )
          ) {
            (last.parts as Array<Record<string, unknown>>).push({ text: msg.content || "" });
          } else if (last && last.role === "user") {
            // Last was a user turn with functionResponse (tool result), but Gemini requires
            // strict alternation between user and model. Insert a model acknowledgment turn!
            geminiContents.push({
              role: "model",
              parts: [{ text: "(acknowledged)" }] as unknown as Content["parts"]
            });
            geminiContents.push({
              role: "user",
              parts: [{ text: msg.content || "" }]
            });
          } else {
            geminiContents.push({
              role: "user",
              parts: [{ text: msg.content || "" }]
            });
          }
        } else if (msg.role === "assistant") {
          const parts: Array<Record<string, unknown>> = [];
          if (msg.toolCalls && msg.toolCalls.length > 0) {
            for (const tc of msg.toolCalls) {
              let parsedArgs = tc.arguments;
              if (typeof tc.arguments === "string") {
                try {
                  parsedArgs = JSON.parse(tc.arguments);
                } catch {
                  parsedArgs = {};
                }
              }
              parts.push({
                functionCall: {
                  name: tc.name,
                  args: (parsedArgs as Record<string, unknown>) || {}
                }
              });
            }
          }
          if (msg.content) {
            parts.push({ text: msg.content });
          }
          if (parts.length > 0) {
            geminiContents.push({
              role: "model",
              parts: parts as unknown as Content["parts"]
            });
          } else {
            // An assistant message without content and without tool calls:
            // Do not drop the model turn if the previous turn was "user" to maintain alternation.
            const last = geminiContents[geminiContents.length - 1];
            if (last && last.role === "user") {
              geminiContents.push({
                role: "model",
                parts: [{ text: "(acknowledged)" }] as unknown as Content["parts"]
              });
            }
          }
        } else if (msg.role === "tool") {
          let parsedResponse: unknown = msg.content;
          if (typeof msg.content === "string") {
            try {
              parsedResponse = JSON.parse(msg.content);
            } catch {
              parsedResponse = { output: msg.content };
            }
          }
          let toolName = msg.name;
          if (!toolName && msg.toolCallId) {
            for (const m of request.messages) {
              if (m.role === "assistant" && m.toolCalls) {
                const match = m.toolCalls.find((tc) => tc.id === msg.toolCallId);
                if (match) {
                  toolName = match.name;
                  break;
                }
              }
            }
          }
          const formattedResponse =
            parsedResponse &&
            typeof parsedResponse === "object" &&
            !Array.isArray(parsedResponse)
              ? (parsedResponse as Record<string, unknown>)
              : { output: parsedResponse };

          const fnResponsePart = {
            functionResponse: {
              name: toolName || "tool",
              response: formattedResponse
            }
          };

          const lastContent = geminiContents[geminiContents.length - 1];
          if (
            lastContent &&
            lastContent.role === "user" &&
            Array.isArray(lastContent.parts)
          ) {
            (lastContent.parts as Array<Record<string, unknown>>).push(fnResponsePart);
          } else {
            geminiContents.push({
              role: "user",
              parts: [fnResponsePart] as unknown as Content["parts"]
            });
          }
        }
      }

      const geminiTools: GeminiTool[] | undefined = request.tools?.length
        ? [
            {
              functionDeclarations: request.tools.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: (t.inputSchema as Record<string, unknown>) || {
                  type: "object",
                  properties: {}
                }
              }))
            }
          ]
        : undefined;

      const thinkingConfig: Record<string, unknown> = {};
      const isLightweightHint =
        request.reasoningEffort === "low" || request.reasoningEffort === "minimal";
      if (this.thinkingBudget !== undefined) {
        thinkingConfig.thinkingBudget =
          isLightweightHint && this.thinkingBudget > 1024
            ? 1024
            : this.thinkingBudget;
      } else if (
        isLightweightHint &&
        this.thinkingLevel === undefined &&
        /^gemini-(?:2\.5|3)/i.test(this.model)
      ) {
        thinkingConfig.thinkingBudget = 1024;
      }
      if (this.includeThoughts !== undefined) {
        thinkingConfig.includeThoughts = this.includeThoughts;
      }
      if (this.thinkingLevel !== undefined) {
        thinkingConfig.thinkingLevel = this.thinkingLevel;
      }

      this.lastRetryCount = 0;
      let attempt = 0;

      while (attempt <= this.maxRetries) {
        let chunksReceivedCount = 0;
        const attemptController = new AbortController();
        let onParentAbort: (() => void) | undefined;
        if (signal) {
          if (signal.aborted) {
            throw new Error("Request aborted");
          }
          onParentAbort = () => attemptController.abort(signal.reason);
          signal.addEventListener("abort", onParentAbort, { once: true });
        }

        let iterator: AsyncIterator<unknown> | undefined;
        try {
          const requestConfig: Record<string, unknown> = {
            systemInstruction: combinedSystemInstruction,
            tools: geminiTools
          };
          if (Object.keys(thinkingConfig).length > 0) {
            requestConfig.thinkingConfig = thinkingConfig;
          }
          if (signal || this.timeoutMs > 0 || this.streamIdleTimeoutMs > 0) {
            requestConfig.abortSignal = attemptController.signal;
          }

          const responseStream = await raceWithTimeoutAndAbort(
            this.client.models.generateContentStream({
              model: this.model,
              contents: geminiContents,
              config: requestConfig as never
            }),
            this.timeoutMs,
            `Gemini request timed out after ${this.timeoutMs}ms.`,
            signal,
            () => attemptController.abort(new Error(`Gemini request timed out after ${this.timeoutMs}ms.`))
          );

          let usage: TokenUsage | undefined;
          let callCounter = 0;
          let inThinkTag = false;

          iterator = (responseStream as AsyncIterable<unknown>)[Symbol.asyncIterator]();

          while (true) {
            const step = await raceWithTimeoutAndAbort(
              iterator.next(),
              this.streamIdleTimeoutMs,
              `Gemini stream timed out after ${this.streamIdleTimeoutMs}ms of inactivity.`,
              signal,
              () =>
                attemptController.abort(
                  new Error(`Gemini stream timed out after ${this.streamIdleTimeoutMs}ms of inactivity.`)
                )
            );
            if (step.done) {
              break;
            }
            chunksReceivedCount++;

            const chunk = step.value as GeminiStreamChunk;
            const candidateParts = chunk.candidates?.[0]?.content?.parts;

            if (candidateParts && candidateParts.some((p) => p.thought)) {
              for (const part of candidateParts) {
                if (!part.text) continue;
                if (part.thought) {
                  if (!inThinkTag) {
                    yield { type: "text_delta", content: "<think>" };
                    inThinkTag = true;
                  }
                  yield { type: "text_delta", content: part.text };
                } else {
                  if (inThinkTag) {
                    yield { type: "text_delta", content: "</think>" };
                    inThinkTag = false;
                  }
                  yield { type: "text_delta", content: part.text };
                }
              }
            } else if (chunk.text) {
              if (inThinkTag) {
                yield { type: "text_delta", content: "</think>" };
                inThinkTag = false;
              }
              yield { type: "text_delta", content: chunk.text };
            } else if (candidateParts) {
              for (const part of candidateParts) {
                if (part.text) {
                  if (inThinkTag) {
                    yield { type: "text_delta", content: "</think>" };
                    inThinkTag = false;
                  }
                  yield { type: "text_delta", content: part.text };
                }
              }
            }

            if (chunk.functionCalls && Array.isArray(chunk.functionCalls)) {
              if (inThinkTag) {
                yield { type: "text_delta", content: "</think>" };
                inThinkTag = false;
              }
              for (const fnCall of chunk.functionCalls) {
                callCounter++;
                const call: ToolCall = {
                  id: `gemini-call-${Date.now()}-${callCounter}`,
                  name: fnCall.name,
                  arguments: fnCall.args || {}
                };
                yield { type: "tool_call", call };
              }
            } else if (candidateParts) {
              for (const part of candidateParts) {
                if (part.functionCall) {
                  if (inThinkTag) {
                    yield { type: "text_delta", content: "</think>" };
                    inThinkTag = false;
                  }
                  callCounter++;
                  const call: ToolCall = {
                    id: `gemini-call-${Date.now()}-${callCounter}`,
                    name: part.functionCall.name,
                    arguments: part.functionCall.args || {}
                  };
                  yield { type: "tool_call", call };
                }
              }
            }

            if (chunk.usageMetadata) {
              const nextUsage: TokenUsage = {
                inputTokens: chunk.usageMetadata.promptTokenCount,
                outputTokens: chunk.usageMetadata.candidatesTokenCount,
                totalTokens: chunk.usageMetadata.totalTokenCount
              };
              if (typeof chunk.usageMetadata.cachedContentTokenCount === "number") {
                nextUsage.cachedTokens = chunk.usageMetadata.cachedContentTokenCount;
              }
              if (typeof chunk.usageMetadata.thoughtsTokenCount === "number") {
                nextUsage.reasoningTokens = chunk.usageMetadata.thoughtsTokenCount;
              }
              usage = nextUsage;
            }
          }

          if (inThinkTag) {
            yield { type: "text_delta", content: "</think>" };
          }

          yield { type: "completed", usage };
          break;
        } catch (err: unknown) {
          const canRetry =
            chunksReceivedCount === 0 &&
            attempt < this.maxRetries &&
            !signal?.aborted &&
            isRetryableGeminiError(err);

          if (canRetry) {
            attempt++;
            this.lastRetryCount = attempt;
            const backoff = this.retryDelayMs * Math.pow(2, attempt - 1);
            await new Promise<void>((resolve) => {
              const t = setTimeout(resolve, backoff);
              if (signal) {
                const onAbort = () => {
                  clearTimeout(t);
                  resolve();
                };
                signal.addEventListener("abort", onAbort, { once: true });
              }
            });
            if (signal?.aborted) {
              throw new Error("Request aborted");
            }
            continue;
          }
          throw err;
        } finally {
          if (iterator?.return) {
            // Fire-and-forget cleanup so a hung underlying stream/generator cannot block timeout recovery.
            void Promise.resolve(iterator.return()).catch(() => undefined);
          }
          if (signal && onParentAbort) {
            signal.removeEventListener("abort", onParentAbort);
          }
        }
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      const causeMsg =
        error.cause &&
        typeof (error.cause as { message?: unknown }).message === "string"
          ? ` (${scrubErrorSecret((error.cause as { message: string }).message, this.apiKey)})`
          : "";
      let message = `${scrubErrorSecret(error.message, this.apiKey)}${causeMsg}`;
      if (
        message.includes("API_KEY_INVALID") ||
        message.includes("401 Unauthorized") ||
        message.toLowerCase().includes("invalid api key")
      ) {
        message = `Gemini API key is invalid or unauthorized. Please check your GEMINI_API_KEY environment variable. Original error: ${message}`;
      } else if (
        message.includes("RESOURCE_EXHAUSTED") ||
        message.includes("429 Too Many Requests")
      ) {
        message = `Gemini quota exceeded or rate limit reached (429 ResourceExhausted). Please wait a moment before retrying.`;
      }
      const outError = attachErrorMetadata(new Error(message), error);
      yield { type: "error", error: outError };
    }
  }
}
