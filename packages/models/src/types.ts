import type { ToolCall } from "./tools/types.js";

export interface ModelCapabilities {
  streaming: boolean;
  toolCalling: boolean;
  vision: boolean;
  maxContextTokens: number;
}

export interface ModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: unknown;
}

export type ReasoningEffortLevel = "minimal" | "low" | "medium" | "high";

export interface SystemPromptSplit {
  /** Byte-static prompt prefix suitable for provider prefix caching. */
  staticPrefix: string;
  /** Per-task or per-session dynamic suffix appended after the static prefix. */
  dynamicSuffix?: string;
}

export interface ModelRequest {
  system?: string;
  /** Optional split of `system` into a static cacheable prefix and dynamic suffix. */
  systemPrefixSplit?: SystemPromptSplit;
  /** Optional per-request reasoning effort hint for lightweight vs complex tasks. */
  reasoningEffort?: ReasoningEffortLevel;
  messages: ModelMessage[];
  tools?: ToolDefinition[];
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
}

export type ModelEvent =
  | {
      type: "text_delta";
      content: string;
    }
  | {
      type: "tool_call";
      call: ToolCall;
    }
  | {
      type: "completed";
      usage?: TokenUsage;
    }
  | {
      type: "error";
      error: Error;
    }
  | {
      type: "fallback";
      fromProvider: string;
      toProvider: string;
      reason: string;
      category?: string;
      attempt: number;
      maxAttempts: number;
      timestamp?: number;
      partialTextInterrupted?: boolean;
      attemptId?: string;
    };

export type ProviderAttemptState =
  | "pending"
  | "streaming"
  | "completed"
  | "failed"
  | "exhausted"
  | "superseded"
  | "cancelled";

export interface ProviderAttemptInfo {
  id: string;
  providerId: string;
  model?: string;
  attemptNumber: number;
  retryCount?: number;
  state: ProviderAttemptState;
  startedAt: number;
  firstTokenAt?: number;
  completedAt?: number;
  ttftMs?: number;
  durationMs?: number;
  tokensEmitted: number;
  usage?: TokenUsage;
  error?: string;
}

export interface ModelProvider {
  id: string;
  readonly model?: string;
  capabilities: ModelCapabilities;
  generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent>;
  getLastRetryCount?(): number;
}
