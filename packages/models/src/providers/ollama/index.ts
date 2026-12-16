import OpenAI from "openai";
import type {
  ModelCapabilities,
  ModelEvent,
  ModelProvider,
  ModelRequest
} from "../../types.js";
import { OpenAIModelProvider } from "../openai/index.js";
import { sanitizeBaseUrl } from "../../sanitization.js";

export interface OllamaProviderOptions {
  baseUrl?: string;
  model?: string;
  client?: OpenAI;
  maxContextTokens?: number;
}

export class OllamaModelProvider implements ModelProvider {
  public readonly id = "ollama";
  public readonly baseUrl: string;
  public readonly model: string;
  private readonly delegate: OpenAIModelProvider;

  public readonly capabilities: ModelCapabilities;

  public getLastRetryCount(): number {
    return this.delegate.getLastRetryCount();
  }

  constructor(options: OllamaProviderOptions = {}) {
    this.baseUrl =
      sanitizeBaseUrl(options.baseUrl || process.env.OLLAMA_BASE_URL) ||
      "http://localhost:11434/v1";
    this.model = (options.model || process.env.FE_MODEL || "qwen2.5-coder").trim();

    const envCtx = process.env.OLLAMA_NUM_CTX || process.env.FE_MAX_CONTEXT_TOKENS;
    let parsedEnvCtx: number | undefined;
    if (envCtx) {
      const parsed = parseInt(envCtx, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        parsedEnvCtx = parsed;
      }
    }
    const maxContextTokens =
      typeof options.maxContextTokens === "number" && options.maxContextTokens > 0
        ? options.maxContextTokens
        : (parsedEnvCtx ?? 16384);

    this.capabilities = {
      streaming: true,
      toolCalling: true,
      vision: false,
      maxContextTokens
    };

    const client =
      options.client ||
      new OpenAI({
        baseURL: this.baseUrl,
        apiKey: "ollama"
      });

    this.delegate = new OpenAIModelProvider({
      apiKey: "ollama",
      model: this.model,
      client,
      extraBody: {
        options: {
          num_ctx: maxContextTokens
        }
      }
    });
  }

  async *generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent> {
    try {
      for await (const event of this.delegate.generate(request, signal)) {
        if (event.type === "error") {
          yield {
            type: "error",
            error: this.formatOllamaError(event.error)
          };
        } else {
          yield event;
        }
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      yield {
        type: "error",
        error: this.formatOllamaError(error)
      };
    }
  }

  private formatOllamaError(error: Error): Error {
    const msg = error.message.toLowerCase();
    if (
      msg.includes("econnrefused") ||
      msg.includes("fetch failed") ||
      msg.includes("404") ||
      msg.includes("not found")
    ) {
      return new Error(
        `Ollama server or model unavailable at ${this.baseUrl}. Ensure Ollama is running and the model is installed (e.g. 'ollama pull ${this.model}'). Original error: ${error.message}`
      );
    }
    return error;
  }
}
