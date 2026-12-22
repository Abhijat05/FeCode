import { describe, it, expect } from "vitest";
import { classifyProviderError, sanitizeReason } from "./classification.js";

describe("Provider Error Classification", () => {
  describe("Fallback-eligible errors (Quota exhaustion / Rate limit)", () => {
    it("classifies HTTP 429 status code as fallback-eligible quota/rate-limit", () => {
      const err = Object.assign(new Error("Too many requests"), { status: 429 });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(true);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("rate_limit");
      expect(result.statusCode).toBe(429);
    });

    it("classifies RESOURCE_EXHAUSTED message from Gemini as quota_exhaustion", () => {
      const err = new Error("Gemini quota exceeded or rate limit reached (429 ResourceExhausted). Please wait a moment before retrying.");
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(true);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("quota_exhaustion");
    });

    it("classifies OpenAI insufficient_quota error as quota_exhaustion", () => {
      const err = Object.assign(new Error("You exceeded your current quota, please check your plan and billing details."), {
        code: "insufficient_quota",
        status: 429
      });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(true);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("quota_exhaustion");
      expect(result.code).toBe("insufficient_quota");
    });

    it("classifies rate limit reached message as rate_limit", () => {
      const err = new Error("Rate limit reached for requests per minute (429 RateLimit). Please wait a moment before retrying.");
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(true);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("rate_limit");
    });
  });

  describe("Retryable but not fallback-required errors (Transient network)", () => {
    it("classifies 503 Service Unavailable as retryable transient network failure", () => {
      const err = Object.assign(new Error("Service Unavailable"), { status: 503 });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(true);
      expect(result.category).toBe("transient_network");
      expect(result.statusCode).toBe(503);
    });

    it("classifies 502 Bad Gateway as retryable transient network failure", () => {
      const err = Object.assign(new Error("Bad Gateway"), { status: 502 });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(true);
      expect(result.category).toBe("transient_network");
    });

    it("classifies ECONNRESET and ETIMEDOUT network errors as transient", () => {
      const err1 = new Error("read ECONNRESET");
      const res1 = classifyProviderError(err1);
      expect(res1.isFallbackEligible).toBe(false);
      expect(res1.isRetryable).toBe(true);
      expect(res1.category).toBe("transient_network");

      const err2 = new Error("connect ETIMEDOUT 127.0.0.1:11434");
      const res2 = classifyProviderError(err2);
      expect(res2.isFallbackEligible).toBe(false);
      expect(res2.isRetryable).toBe(true);
      expect(res2.category).toBe("transient_network");

      // OpenAI APIConnectionError wrapping ECONNRESET in cause
      const apiConnErr = new Error("Connection error.");
      apiConnErr.name = "APIConnectionError";
      (apiConnErr as unknown as Record<string, unknown>).cause = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
      const resApiConn = classifyProviderError(apiConnErr);
      expect(resApiConn.isFallbackEligible).toBe(false);
      expect(resApiConn.isRetryable).toBe(true);
      expect(resApiConn.category).toBe("transient_network");
      expect(resApiConn.code).toBe("ECONNRESET");
      expect(resApiConn.reason).toContain("read ECONNRESET");

      // Socket hang up
      const hangUpErr = new Error("socket hang up");
      const resHangUp = classifyProviderError(hangUpErr);
      expect(resHangUp.isFallbackEligible).toBe(false);
      expect(resHangUp.isRetryable).toBe(true);
      expect(resHangUp.category).toBe("transient_network");

      // Connection reset by peer
      const rstPeerErr = new Error("connection reset by peer");
      const resRstPeer = classifyProviderError(rstPeerErr);
      expect(resRstPeer.isFallbackEligible).toBe(false);
      expect(resRstPeer.isRetryable).toBe(true);
      expect(resRstPeer.category).toBe("transient_network");
    });

    it("classifies request timeouts and stream stalls as transient network errors", () => {
      // OpenAI APIConnectionTimeoutError pattern
      const openAiTimeout = new Error("Request timed out.");
      openAiTimeout.name = "APIConnectionTimeoutError";
      const resOpenAi = classifyProviderError(openAiTimeout);
      expect(resOpenAi.category).toBe("transient_network");
      expect(resOpenAi.isRetryable).toBe(true);
      expect(resOpenAi.isFallbackEligible).toBe(false);

      // DOMException / AbortController timeout pattern
      const fetchTimeout = new Error("The operation was aborted due to timeout");
      fetchTimeout.name = "TimeoutError";
      const resFetch = classifyProviderError(fetchTimeout);
      expect(resFetch.category).toBe("transient_network");
      expect(resFetch.isRetryable).toBe(true);
      expect(resFetch.isFallbackEligible).toBe(false);

      // FeCode request timeout pattern
      const reqTimeout = new Error("OpenAI-compatible provider request timed out after 60000ms (model: deepseek-ai/deepseek-v4.1-flash)");
      const resReq = classifyProviderError(reqTimeout);
      expect(resReq.category).toBe("transient_network");
      expect(resReq.isRetryable).toBe(true);
      expect(resReq.isFallbackEligible).toBe(false);

      // FeCode stream stalled pattern
      const streamStall = new Error("OpenAI-compatible provider stream stalled: no data received for 45000ms (model: deepseek-ai/deepseek-v4.1-flash)");
      const resStream = classifyProviderError(streamStall);
      expect(resStream.category).toBe("transient_network");
      expect(resStream.isRetryable).toBe(true);
      expect(resStream.isFallbackEligible).toBe(false);
    });
  });

  describe("Non-fallback errors", () => {
    it("classifies 401 Unauthorized / invalid API key as authentication error (non-fallback, non-retryable)", () => {
      const err = Object.assign(new Error("Gemini API key is invalid or unauthorized. Please check your GEMINI_API_KEY"), {
        status: 401
      });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("authentication");
      expect(result.statusCode).toBe(401);
    });

    it("classifies 400 Bad Request as invalid_request error (non-fallback, non-retryable)", () => {
      const err = Object.assign(new Error("Invalid parameters provided: max_tokens out of range"), {
        status: 400
      });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("invalid_request");
    });

    it("classifies 404 Model Not Found as unsupported_model error", () => {
      const err = Object.assign(new Error("Model 'nonexistent-model' not found"), {
        status: 404
      });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("unsupported_model");
    });

    it("classifies cancellation / AbortError as cancelled (non-fallback, non-retryable)", () => {
      const err = new Error("Request aborted");
      err.name = "AbortError";
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("cancelled");
    });

    it("classifies 403 Forbidden / PermissionDenied as permission_denied", () => {
      const err = Object.assign(new Error("Permission denied to model resource"), {
        status: 403
      });
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("permission_denied");
    });

    it("prioritizes 401/403/400 auth and validation errors over quota/rate-limit keywords", () => {
      const authWithQuotaMsg = Object.assign(
        new Error("401 Unauthorized: quota check failed for this key"),
        { status: 401 }
      );
      const authResult = classifyProviderError(authWithQuotaMsg);
      expect(authResult.category).toBe("authentication");
      expect(authResult.isFallbackEligible).toBe(false);

      const forbiddenWithRateMsg = Object.assign(
        new Error("403 Forbidden: rate limit / billing access denied"),
        { status: 403 }
      );
      const forbiddenResult = classifyProviderError(forbiddenWithRateMsg);
      expect(forbiddenResult.category).toBe("permission_denied");
      expect(forbiddenResult.isFallbackEligible).toBe(false);

      const badReqWithQuotaMsg = Object.assign(
        new Error("400 Bad Request: quota tier invalid"),
        { status: 400 }
      );
      const badReqResult = classifyProviderError(badReqWithQuotaMsg);
      expect(badReqResult.category).toBe("invalid_request");
      expect(badReqResult.isFallbackEligible).toBe(false);
    });

    it("classifies unknown generic errors as internal_error", () => {
      const err = new Error("Unexpected parsing token failure");
      const result = classifyProviderError(err);

      expect(result.isFallbackEligible).toBe(false);
      expect(result.isRetryable).toBe(false);
      expect(result.category).toBe("internal_error");
    });
  });

  describe("sanitizeReason", () => {
    it("redacts an Anthropic sk-ant- key from an error message", () => {
      const message = "Request rejected: key sk-ant-abcdefghijklmnopqrstuvwxyz0123 is invalid";
      const sanitized = sanitizeReason(message);

      expect(sanitized).not.toContain("sk-ant-abcdefghijklmnopqrstuvwxyz0123");
      expect(sanitized).toContain("[REDACTED_API_KEY]");
    });

    it("redacts query parameter ?key= secrets from error messages", () => {
      const message = "Request failed for https://generativelanguage.googleapis.com/v1beta/models?key=custom-secret-token-value";
      const sanitized = sanitizeReason(message);
      expect(sanitized).not.toContain("custom-secret-token-value");
      expect(sanitized).toContain("?key=[REDACTED_API_KEY]");
    });
  });
});
