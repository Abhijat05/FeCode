export type ProviderErrorCategory =
  | "quota_exhaustion"
  | "rate_limit"
  | "transient_network"
  | "authentication"
  | "invalid_request"
  | "unsupported_model"
  | "cancelled"
  | "permission_denied"
  | "internal_error";

export interface ProviderErrorClassification {
  category: ProviderErrorCategory;
  isFallbackEligible: boolean;
  isRetryable: boolean;
  statusCode?: number;
  code?: string;
  reason: string;
}

export function sanitizeReason(str: string): string {
  return str
    .replace(/(?:sk-ant-[a-zA-Z0-9_-]{20,})/g, "[REDACTED_API_KEY]")
    .replace(/(?:sk-[a-zA-Z0-9_-]{20,})/g, "[REDACTED_API_KEY]")
    .replace(/(?:sk_[a-zA-Z0-9_-]{16,})/g, "[REDACTED_API_KEY]")
    .replace(/(?:nvapi-[a-zA-Z0-9_-]{10,})/g, "[REDACTED_API_KEY]")
    .replace(/(?:AIza[0-9A-Za-z-_]{30,})/g, "[REDACTED_API_KEY]")
    .replace(/(?:ghp_[a-zA-Z0-9]{20,})/g, "[REDACTED_TOKEN]")
    .replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED_API_KEY]");
}

export function scrubErrorSecret(text: string, apiKey?: string): string {
  let sanitized = sanitizeReason(text);
  if (apiKey) {
    sanitized = sanitized.split(apiKey).join("[REDACTED_API_KEY]");
  }
  return sanitized;
}

export function attachErrorMetadata(outError: Error, source: unknown): Error {
  if (!source || typeof source !== "object") {
    return outError;
  }
  const srcObj = source as Record<string, unknown>;
  const causeObj =
    srcObj.cause && typeof srcObj.cause === "object"
      ? (srcObj.cause as Record<string, unknown>)
      : undefined;

  const status =
    typeof srcObj.status === "number"
      ? srcObj.status
      : typeof causeObj?.status === "number"
        ? causeObj.status
        : undefined;
  const statusCode =
    typeof srcObj.statusCode === "number"
      ? srcObj.statusCode
      : typeof causeObj?.statusCode === "number"
        ? causeObj.statusCode
        : undefined;
  const code =
    typeof srcObj.code === "string"
      ? srcObj.code
      : typeof causeObj?.code === "string"
        ? causeObj.code
        : undefined;

  if (status !== undefined) {
    Object.assign(outError, { status });
  }
  if (statusCode !== undefined) {
    Object.assign(outError, { statusCode });
  } else if (status !== undefined) {
    Object.assign(outError, { statusCode: status });
  }
  if (code !== undefined) {
    Object.assign(outError, { code });
  }
  if (srcObj.cause !== undefined) {
    Object.assign(outError, { cause: srcObj.cause });
  }
  return outError;
}

export function classifyProviderError(err: unknown): ProviderErrorClassification {
  if (!err) {
    return {
      category: "internal_error",
      isFallbackEligible: false,
      isRetryable: false,
      reason: "Unknown empty error"
    };
  }

  const errorObj = err as Record<string, unknown>;
  const name = typeof errorObj.name === "string" ? errorObj.name : "";
  const rawMessage = typeof errorObj.message === "string" ? errorObj.message : String(err);
  const causeObj = errorObj.cause as Record<string, unknown> | undefined;
  const causeMessage = typeof causeObj?.message === "string" ? causeObj.message : "";
  const combinedMessage = causeMessage ? `${rawMessage} (${causeMessage})` : rawMessage;
  const sanitizedMessage = sanitizeReason(combinedMessage);
  const lowerMessage = (rawMessage + " " + causeMessage).toLowerCase();

  // Extract HTTP status code if present
  let statusCode: number | undefined;
  if (typeof errorObj.status === "number") {
    statusCode = errorObj.status;
  } else if (typeof errorObj.statusCode === "number") {
    statusCode = errorObj.statusCode;
  } else if (causeObj && typeof causeObj.status === "number") {
    statusCode = causeObj.status;
  } else if (causeObj && typeof causeObj.statusCode === "number") {
    statusCode = causeObj.statusCode;
  } else {
    const statusMatch = combinedMessage.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
    if (statusMatch) {
      statusCode = parseInt(statusMatch[1], 10);
    }
  }

  // Extract error code if present
  let code: string | undefined;
  if (typeof errorObj.code === "string") {
    code = errorObj.code;
  } else if (causeObj && typeof causeObj.code === "string") {
    code = causeObj.code;
  } else if (errorObj.error && typeof (errorObj.error as Record<string, unknown>).code === "string") {
    code = (errorObj.error as Record<string, unknown>).code as string;
  }

  const isTimeout =
    name === "TimeoutError" ||
    name === "APIConnectionTimeoutError" ||
    statusCode === 408 ||
    code === "ETIMEDOUT" ||
    lowerMessage.includes("timed out") ||
    lowerMessage.includes("timeout") ||
    lowerMessage.includes("stream stalled");

  // 1. Cancellation / Abort
  if (
    !isTimeout &&
    (name === "AbortError" ||
      lowerMessage.includes("aborted") ||
      lowerMessage.includes("cancelled") ||
      lowerMessage.includes("request was aborted"))
  ) {
    return {
      category: "cancelled",
      isFallbackEligible: false,
      isRetryable: false,
      statusCode,
      code,
      reason: "Request was cancelled or aborted"
    };
  }

  // 2. Authentication & Authorization (Non-fallback; evaluated before quota/rate-limit)
  if (
    statusCode === 401 ||
    code === "invalid_api_key" ||
    lowerMessage.includes("unauthorized") ||
    lowerMessage.includes("invalid api key") ||
    lowerMessage.includes("api_key_invalid") ||
    lowerMessage.includes("incorrect api key") ||
    lowerMessage.includes("authentication") ||
    lowerMessage.includes("invalid x-goog-api-key") ||
    (lowerMessage.includes("invalid") && lowerMessage.includes("header") && (lowerMessage.includes("key") || lowerMessage.includes("auth"))) ||
    lowerMessage.includes("bytestring")
  ) {
    return {
      category: "authentication",
      isFallbackEligible: false,
      isRetryable: false,
      statusCode: statusCode ?? 401,
      code: code ?? "unauthorized",
      reason: sanitizedMessage
    };
  }

  if (
    statusCode === 403 ||
    lowerMessage.includes("permission denied") ||
    lowerMessage.includes("forbidden") ||
    lowerMessage.includes("access denied")
  ) {
    return {
      category: "permission_denied",
      isFallbackEligible: false,
      isRetryable: false,
      statusCode: statusCode ?? 403,
      code: code ?? "forbidden",
      reason: sanitizedMessage
    };
  }

  // 3. Invalid Request / Validation (Non-fallback)
  if (
    statusCode === 400 ||
    lowerMessage.includes("bad request") ||
    lowerMessage.includes("invalid parameter") ||
    lowerMessage.includes("validation error")
  ) {
    return {
      category: "invalid_request",
      isFallbackEligible: false,
      isRetryable: false,
      statusCode: statusCode ?? 400,
      code: code ?? "invalid_request",
      reason: sanitizedMessage
    };
  }

  // 4. Fallback-eligible Quota Exhaustion & Rate Limiting
  if (
    code === "insufficient_quota" ||
    lowerMessage.includes("insufficient_quota") ||
    lowerMessage.includes("resource_exhausted") ||
    lowerMessage.includes("resourceexhausted") ||
    lowerMessage.includes("quota exceeded") ||
    lowerMessage.includes("exceeded your current quota") ||
    lowerMessage.includes("billing details")
  ) {
    return {
      category: "quota_exhaustion",
      isFallbackEligible: true,
      isRetryable: false,
      statusCode: statusCode ?? 429,
      code: code ?? "quota_exhausted",
      reason: sanitizedMessage
    };
  }

  if (
    statusCode === 429 ||
    code === "rate_limit_exceeded" ||
    lowerMessage.includes("rate_limit") ||
    lowerMessage.includes("rate limit") ||
    lowerMessage.includes("too many requests")
  ) {
    return {
      category: "rate_limit",
      isFallbackEligible: true,
      isRetryable: false,
      statusCode: 429,
      code: code ?? "rate_limit_exceeded",
      reason: sanitizedMessage
    };
  }

  // 5. Model Availability / Not Found (Non-fallback)
  if (
    statusCode === 404 ||
    lowerMessage.includes("model not found") ||
    lowerMessage.includes("unknown model") ||
    ((statusCode === undefined || statusCode === 404) && lowerMessage.includes("not found"))
  ) {
    return {
      category: "unsupported_model",
      isFallbackEligible: false,
      isRetryable: false,
      statusCode: statusCode ?? 404,
      code: code ?? "model_not_found",
      reason: sanitizedMessage
    };
  }

  // 6. Transient Network Failures (Retryable on same provider, but NOT fallback-required)
  if (
    isTimeout ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    name === "APIConnectionError" ||
    name === "APIConnectionTimeoutError" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "UND_ERR_SOCKET" ||
    lowerMessage.includes("econnreset") ||
    lowerMessage.includes("etimedout") ||
    lowerMessage.includes("econnrefused") ||
    lowerMessage.includes("connection reset") ||
    lowerMessage.includes("connection error") ||
    lowerMessage.includes("socket hang up") ||
    lowerMessage.includes("bad gateway") ||
    lowerMessage.includes("service unavailable") ||
    lowerMessage.includes("gateway timeout") ||
    lowerMessage.includes("network error") ||
    lowerMessage.includes("fetch failed") ||
    lowerMessage.includes("premature close") ||
    lowerMessage.includes("other side closed") ||
    lowerMessage.includes("client network socket disconnected")
  ) {
    return {
      category: "transient_network",
      isFallbackEligible: false,
      isRetryable: true,
      statusCode: statusCode ?? (isTimeout ? 408 : undefined),
      code: code ?? (isTimeout ? "ETIMEDOUT" : undefined),
      reason: sanitizedMessage
    };
  }

  // 7. Generic Internal / Programming Error (Non-fallback)
  return {
    category: "internal_error",
    isFallbackEligible: false,
    isRetryable: false,
    statusCode,
    code,
    reason: sanitizedMessage
  };
}
