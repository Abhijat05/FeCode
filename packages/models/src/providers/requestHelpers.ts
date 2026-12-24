import type OpenAI from "openai";
import type { ModelRequest, ReasoningEffortLevel } from "../types.js";

const EFFORT_RANK: Record<ReasoningEffortLevel, number> = {
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4
};

const KNOWN_REASONING_MODEL_PATTERN = /^(?:o[134](?:$|-)|gpt-5|deepseek-r|deepseek-reasoner)/i;

/**
 * Appends system prompt messages to an OpenAI chat completion request, keeping
 * any static cacheable prefix ahead of dynamic per-task context when split.
 */
export function appendOpenAISystemMessages(
  target: OpenAI.Chat.ChatCompletionMessageParam[],
  request: ModelRequest
): void {
  if (request.systemPrefixSplit?.staticPrefix) {
    target.push({
      role: "system",
      content: request.systemPrefixSplit.staticPrefix
    });
    const dynamic = request.systemPrefixSplit.dynamicSuffix?.trim();
    if (dynamic) {
      target.push({
        role: "system",
        content: dynamic
      });
    }
    return;
  }

  if (request.system) {
    target.push({
      role: "system",
      content: request.system
    });
  }
}

/**
 * Resolves effective reasoning effort without sending `reasoning_effort` to
 * non-reasoning chat models unless explicitly configured by the user.
 */
export function resolveEffectiveOpenAIReasoningEffort(
  configuredEffort: ReasoningEffortLevel | undefined,
  requestEffort: ReasoningEffortLevel | undefined,
  model: string
): ReasoningEffortLevel | undefined {
  if (configuredEffort && requestEffort) {
    return EFFORT_RANK[requestEffort] < EFFORT_RANK[configuredEffort]
      ? requestEffort
      : configuredEffort;
  }
  if (configuredEffort) {
    return configuredEffort;
  }
  if (requestEffort && KNOWN_REASONING_MODEL_PATTERN.test(model.trim())) {
    return requestEffort;
  }
  return undefined;
}
