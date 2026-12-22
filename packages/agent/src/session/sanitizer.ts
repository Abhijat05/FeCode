import type { ModelMessage } from "@fecode/models";

const EXTRA_SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern:
      /\b(OPENAI_API_KEY|OPENAI_COMPATIBLE_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|SARVAM_API_KEY|DEEPSEEK_API_KEY|GROQ_API_KEY|GITHUB_TOKEN|AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|FE_[A-Z0-9_]*(?:API_KEY|KEY|TOKEN|SECRET)|API_KEY|AUTHORIZATION|ACCESS_TOKEN|SECRET_KEY)\s*[:=]\s*["']?([^"' \n\r\t,;]{6,})["']?/gi,
    replacement: "$1=[REDACTED_SECRET]"
  },
  {
    pattern: /\b(?:sk-ant-|sk-|sk_)[a-zA-Z0-9_-]{16,}\b/g,
    replacement: "[REDACTED_SECRET]"
  },
  {
    pattern: /\bnvapi-[a-zA-Z0-9_-]{10,}\b/g,
    replacement: "[REDACTED_SECRET]"
  },
  {
    pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    replacement: "[REDACTED_SECRET]"
  },
  {
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{20,}\b/g,
    replacement: "[REDACTED_SECRET]"
  },
  {
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: "[REDACTED_SECRET]"
  },
  {
    pattern:
      /-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+)?PRIVATE KEY-----/g,
    replacement: "[REDACTED_SECRET]"
  },
  {
    pattern: /([?&]key=)[^&\s"']+/gi,
    replacement: "$1[REDACTED_SECRET]"
  },
  {
    pattern: /(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
    replacement: "$1[REDACTED_SECRET]@"
  },
  {
    pattern: /\bBearer\s+[a-zA-Z0-9_.-]{16,}\b/gi,
    replacement: "Bearer [REDACTED_SECRET]"
  }
];

export function sanitizeText(text: string): string {
  if (!text) return text;
  let sanitized = text;
  for (const { pattern, replacement } of EXTRA_SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

export function sanitizeSessionValue<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "string") {
    return sanitizeText(obj) as unknown as T;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeSessionValue(item)) as unknown as T;
  }
  if (typeof obj === "object") {
    const copy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      copy[key] = sanitizeSessionValue(value);
    }
    return copy as T;
  }
  return obj;
}

export function sanitizeMessage(message: ModelMessage): ModelMessage {
  const sanitized: ModelMessage = {
    ...message
  };

  if (typeof sanitized.content === "string") {
    sanitized.content = sanitizeText(sanitized.content);
  }

  if (sanitized.toolCalls && sanitized.toolCalls.length > 0) {
    sanitized.toolCalls = sanitized.toolCalls.map((call) => {
      let argsString = "";
      try {
        argsString = JSON.stringify(call.arguments);
      } catch {
        argsString = String(call.arguments);
      }
      const sanitizedArgs = sanitizeText(argsString);
      let parsedArgs = call.arguments;
      try {
        parsedArgs = JSON.parse(sanitizedArgs);
      } catch {
        // retain sanitized string representation
      }

      return {
        ...call,
        arguments: parsedArgs
      };
    });
  }

  return sanitized;
}

export function sanitizeMessages(messages: ModelMessage[]): ModelMessage[] {
  return messages.map((m) => sanitizeMessage(m));
}
