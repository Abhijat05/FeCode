import type { DurableRunRecord } from "./types.js";

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    // OpenAI / Anthropic / Sarvam API keys
    pattern: /\b(?:sk-ant-|sk-|sk_)[a-zA-Z0-9_-]{16,}\b/g,
    replacement: "[REDACTED_API_KEY]"
  },
  {
    // NVIDIA NIM / NGC API keys
    pattern: /\bnvapi-[a-zA-Z0-9_-]{10,}\b/g,
    replacement: "[REDACTED_API_KEY]"
  },
  {
    // Gemini API keys
    pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    replacement: "[REDACTED_API_KEY]"
  },
  {
    // GitHub personal/app tokens
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{20,}\b/g,
    replacement: "[REDACTED_TOKEN]"
  },
  {
    // Bearer tokens
    pattern: /\bBearer\s+[a-zA-Z0-9_.-]{16,}\b/gi,
    replacement: "Bearer [REDACTED_TOKEN]"
  },
  {
    // URL query string API keys
    pattern: /([?&]key=)[^&\s"']+/gi,
    replacement: "$1[REDACTED_API_KEY]"
  },
  {
    // Embedded URL user:pass credentials
    pattern: /(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
    replacement: "$1[REDACTED_CREDENTIALS]@"
  },
  {
    // RSA / OpenSSH / EC private keys
    pattern: /-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+)?PRIVATE KEY-----/g,
    replacement: "[REDACTED_PRIVATE_KEY]"
  },
  {
    // AWS Access Key IDs
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: "[REDACTED_API_KEY]"
  },
  {
    // Generic API Key / Token / Secret / Password / FE_* provider key assignments
    pattern:
      /(?:OPENAI_API_KEY|OPENAI_COMPATIBLE_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|SARVAM_API_KEY|DEEPSEEK_API_KEY|GROQ_API_KEY|GITHUB_TOKEN|AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|FE_[A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|KEY)|SECRET_KEY|API_KEY|AUTHORIZATION|ACCESS_TOKEN|PASSWORD|PASS|TOKEN)\s*[:=]\s*["']?[^\s,;"']+/gi,
    replacement: "[REDACTED_ENV_VAR]"
  }
];

export function sanitizeHistoryString(str: string): string {
  if (!str || typeof str !== "string") return str;
  let result = str;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export function sanitizeObject<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;

  if (typeof obj === "string") {
    return sanitizeHistoryString(obj) as unknown as T;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObject(item)) as unknown as T;
  }

  if (typeof obj === "object") {
    const copy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      copy[key] = sanitizeObject(value);
    }
    return copy as T;
  }

  return obj;
}

export function sanitizeDurableRunRecord(
  record: DurableRunRecord
): DurableRunRecord {
  const cloned = JSON.parse(JSON.stringify(record)) as DurableRunRecord;
  return sanitizeObject(cloned);
}
