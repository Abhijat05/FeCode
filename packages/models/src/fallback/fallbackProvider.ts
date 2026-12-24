import type {
  ModelCapabilities,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ProviderAttemptInfo
} from "../types.js";
import {
  attachErrorMetadata,
  classifyProviderError,
  sanitizeReason,
  type ProviderErrorCategory
} from "../errors/classification.js";

export interface FallbackCandidate {
  provider: ModelProvider;
  maxRetries?: number;
}

export interface FallbackEvent {
  fromProvider: string;
  toProvider: string;
  reason: string;
  category: ProviderErrorCategory;
  attempt: number;
  maxAttempts: number;
  timestamp: number;
  partialTextInterrupted?: boolean;
  attemptId?: string;
}

export interface FallbackModelProviderOptions {
  candidates: FallbackCandidate[];
  maxTotalFallbackSwitches?: number;
  cooldownMs?: number;
  nowFn?: () => number;
  onFallback?: (event: FallbackEvent) => void;
  onProviderAttempt?: (providerId: string, attempt: number) => void;
}

function resolveDefaultCooldownMs(): number {
  const raw = process.env.FE_FALLBACK_COOLDOWN_MS;
  if (!raw || !raw.trim()) {
    return 30_000;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 30_000;
}

export class FallbackModelProvider implements ModelProvider {
  public readonly id = "fallback";
  private readonly candidates: FallbackCandidate[];
  private activeCandidateIndex = 0;
  private readonly maxTotalFallbackSwitches: number;
  private readonly cooldownMs: number;
  private readonly nowFn: () => number;
  private readonly cooldownUntilByIndex = new Map<number, number>();
  private readonly onFallback?: (event: FallbackEvent) => void;
  private readonly onProviderAttempt?: (providerId: string, attempt: number) => void;

  private readonly attempts: ProviderAttemptInfo[] = [];
  private activeAttemptId?: string;
  private lastRetryCount = 0;

  constructor(options: FallbackModelProviderOptions) {
    if (!options.candidates || options.candidates.length === 0) {
      throw new Error("FallbackModelProvider requires at least one candidate provider.");
    }
    this.candidates = options.candidates;
    this.maxTotalFallbackSwitches =
      typeof options.maxTotalFallbackSwitches === "number"
        ? options.maxTotalFallbackSwitches
        : Math.max(0, this.candidates.length - 1);
    this.cooldownMs =
      typeof options.cooldownMs === "number" && Number.isFinite(options.cooldownMs) && options.cooldownMs >= 0
        ? Math.floor(options.cooldownMs)
        : resolveDefaultCooldownMs();
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.onFallback = options.onFallback;
    this.onProviderAttempt = options.onProviderAttempt;
  }

  public get activeProvider(): ModelProvider {
    const idx = Math.min(this.activeCandidateIndex, this.candidates.length - 1);
    return this.candidates[idx].provider;
  }

  public get model(): string | undefined {
    return this.activeProvider.model;
  }

  public getLastRetryCount(): number {
    return this.lastRetryCount;
  }

  public get capabilities(): ModelCapabilities {
    return this.activeProvider.capabilities;
  }

  public isCandidateInCooldown(index: number): boolean {
    const until = this.cooldownUntilByIndex.get(index);
    if (until === undefined) return false;
    if (this.nowFn() >= until) {
      this.cooldownUntilByIndex.delete(index);
      return false;
    }
    return true;
  }

  public getCandidateCooldownRemainingMs(index: number): number {
    const until = this.cooldownUntilByIndex.get(index);
    if (until === undefined) return 0;
    const remaining = until - this.nowFn();
    if (remaining <= 0) {
      this.cooldownUntilByIndex.delete(index);
      return 0;
    }
    return remaining;
  }

  private findFirstAvailableCandidateIndex(startIndex = 0): number {
    for (let i = startIndex; i < this.candidates.length; i++) {
      if (!this.isCandidateInCooldown(i)) {
        return i;
      }
    }
    return -1;
  }

  public getActiveProviderId(): string {
    return this.activeProvider.id;
  }

  public getActiveAttempt(): ProviderAttemptInfo | undefined {
    return this.attempts.find((a) => a.id === this.activeAttemptId);
  }

  public getAttemptHistory(): ProviderAttemptInfo[] {
    return [...this.attempts];
  }

  public getCandidates(): readonly FallbackCandidate[] {
    return [...this.candidates];
  }

  public resetActiveProvider(): void {
    const availableIndex = this.findFirstAvailableCandidateIndex(0);
    if (availableIndex !== -1) {
      this.activeCandidateIndex = availableIndex;
      return;
    }
    // If all candidates are currently in cooldown, choose the one whose cooldown expires earliest.
    let bestIndex = 0;
    let earliestUntil = Infinity;
    for (let i = 0; i < this.candidates.length; i++) {
      const until = this.cooldownUntilByIndex.get(i) ?? 0;
      if (until < earliestUntil) {
        earliestUntil = until;
        bestIndex = i;
      }
    }
    this.activeCandidateIndex = bestIndex;
  }

  async *generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent> {
    if (signal?.aborted) {
      yield { type: "error", error: new Error("Request aborted") };
      return;
    }

    // Start each request at the highest-priority candidate not currently in cooldown.
    // Once a transient failure's cooldown expires, primary is retried automatically.
    this.resetActiveProvider();
    this.lastRetryCount = 0;

    let totalSwitches = 0;
    let runRetryCount = 0;

    while (this.activeCandidateIndex < this.candidates.length) {
      if (signal?.aborted) {
        yield { type: "error", error: new Error("Request aborted") };
        return;
      }

      const candidate = this.candidates[this.activeCandidateIndex];
      const maxRetries = typeof candidate.maxRetries === "number" ? candidate.maxRetries : 0;
      let candidateAttempt = 0;
      let candidateSucceeded = false;
      let lastError: Error | null = null;
      let lastClassification: ReturnType<typeof classifyProviderError> | null = null;

      while (candidateAttempt <= maxRetries) {
        if (signal?.aborted) {
          yield { type: "error", error: new Error("Request aborted") };
          return;
        }

        candidateAttempt++;
        const startedAt = this.nowFn();
        const attemptId = `att-${candidate.provider.id}-${startedAt}-${candidateAttempt}-${Math.random().toString(36).slice(2, 6)}`;
        const attemptInfo: ProviderAttemptInfo = {
          id: attemptId,
          providerId: candidate.provider.id,
          model: candidate.provider.model,
          attemptNumber: candidateAttempt,
          state: "streaming",
          startedAt,
          tokensEmitted: 0
        };
        this.attempts.push(attemptInfo);
        this.activeAttemptId = attemptId;

        if (this.onProviderAttempt) {
          this.onProviderAttempt(candidate.provider.id, candidateAttempt);
        }

        let streamError: Error | null = null;
        let attemptTokensEmitted = 0;

        try {
          const stream = candidate.provider.generate(request, signal);
          for await (const event of stream) {
            if (signal?.aborted) {
              const abortedAt = this.nowFn();
              attemptInfo.state = "cancelled";
              attemptInfo.completedAt = abortedAt;
              attemptInfo.durationMs = Math.max(0, abortedAt - attemptInfo.startedAt);
              attemptInfo.retryCount =
                (candidate.provider.getLastRetryCount?.() ?? 0) + Math.max(0, candidateAttempt - 1);
              this.lastRetryCount = runRetryCount + attemptInfo.retryCount;
              yield { type: "error", error: new Error("Request aborted") };
              return;
            }

            // Reject late events from superseded attempts
            if (this.activeAttemptId !== attemptId || attemptInfo.state !== "streaming") {
              continue;
            }

            if (event.type === "error") {
              streamError = event.error;
              break;
            } else if (event.type === "text_delta") {
              if (attemptInfo.firstTokenAt === undefined) {
                const firstAt = this.nowFn();
                attemptInfo.firstTokenAt = firstAt;
                attemptInfo.ttftMs = Math.max(0, firstAt - attemptInfo.startedAt);
              }
              attemptTokensEmitted++;
              attemptInfo.tokensEmitted = attemptTokensEmitted;
              yield event;
            } else if (event.type === "tool_call") {
              if (attemptInfo.firstTokenAt === undefined) {
                const firstAt = this.nowFn();
                attemptInfo.firstTokenAt = firstAt;
                attemptInfo.ttftMs = Math.max(0, firstAt - attemptInfo.startedAt);
              }
              yield event;
            } else if (event.type === "completed") {
              const completedAt = this.nowFn();
              attemptInfo.state = "completed";
              attemptInfo.completedAt = completedAt;
              attemptInfo.durationMs = Math.max(0, completedAt - attemptInfo.startedAt);
              attemptInfo.usage = event.usage;
              attemptInfo.retryCount =
                (candidate.provider.getLastRetryCount?.() ?? 0) + Math.max(0, candidateAttempt - 1);
              this.lastRetryCount = runRetryCount + attemptInfo.retryCount;
              yield event;
              candidateSucceeded = true;
              return;
            } else {
              yield event;
            }
          }
        } catch (err: unknown) {
          streamError = err instanceof Error ? err : new Error(String(err));
        }

        if (candidateSucceeded) {
          return;
        }

        const providerRetries = candidate.provider.getLastRetryCount?.() ?? 0;
        attemptInfo.retryCount = providerRetries + (candidateAttempt > 1 ? 1 : 0);
        runRetryCount += providerRetries + (candidateAttempt > 1 ? 1 : 0);
        this.lastRetryCount = runRetryCount;

        if (signal?.aborted) {
          const abortedAt = this.nowFn();
          attemptInfo.state = "cancelled";
          attemptInfo.completedAt = abortedAt;
          attemptInfo.durationMs = Math.max(0, abortedAt - attemptInfo.startedAt);
          yield { type: "error", error: new Error("Request aborted") };
          return;
        }

        lastError = streamError;
        lastClassification = classifyProviderError(streamError);
        attemptInfo.error = streamError ? streamError.message : undefined;

        // If error is transient and this candidate has not already exhausted inner retries, retry once.
        const hadInnerRetries = providerRetries > 0;
        if (lastClassification.isRetryable && !hadInnerRetries && candidateAttempt <= maxRetries) {
          const failedAt = this.nowFn();
          attemptInfo.state = "failed";
          attemptInfo.completedAt = failedAt;
          attemptInfo.durationMs = Math.max(0, failedAt - attemptInfo.startedAt);
          continue;
        }

        break;
      }

      if (candidateSucceeded) {
        return;
      }

      // If we reach here, this candidate failed.
      if (!lastClassification) {
        lastClassification = classifyProviderError(lastError);
      }

      if (lastClassification.isFallbackEligible && this.cooldownMs > 0) {
        this.cooldownUntilByIndex.set(this.activeCandidateIndex, this.nowFn() + this.cooldownMs);
      }

      const nextAvailableCandidateIndex =
        lastClassification.isFallbackEligible && totalSwitches < this.maxTotalFallbackSwitches
          ? this.findFirstAvailableCandidateIndex(this.activeCandidateIndex + 1)
          : -1;
      const nextCandidateIndex =
        nextAvailableCandidateIndex !== -1
          ? nextAvailableCandidateIndex
          : this.activeCandidateIndex + 1 < this.candidates.length
            ? this.activeCandidateIndex + 1
            : -1;

      // Check if eligible for fallback across providers (quota exhaustion / rate limit)
      if (
        lastClassification.isFallbackEligible &&
        nextCandidateIndex !== -1 &&
        totalSwitches < this.maxTotalFallbackSwitches
      ) {
        if (signal?.aborted) {
          yield { type: "error", error: new Error("Request aborted") };
          return;
        }

        const fromProvider = candidate.provider.id;
        const currentAttempt = this.attempts.find((a) => a.id === this.activeAttemptId);
        if (currentAttempt) {
          const exhaustedAt = this.nowFn();
          currentAttempt.state = "exhausted";
          currentAttempt.completedAt = exhaustedAt;
          currentAttempt.durationMs = Math.max(0, exhaustedAt - currentAttempt.startedAt);
        }

        const partialTextInterrupted = (currentAttempt?.tokensEmitted || 0) > 0;

        this.activeCandidateIndex = nextCandidateIndex;
        totalSwitches++;
        const toCandidate = this.candidates[this.activeCandidateIndex];
        const toProvider = toCandidate.provider.id;

        if (currentAttempt) {
          currentAttempt.state = "superseded";
        }

        const fallbackEvent: FallbackEvent = {
          fromProvider,
          toProvider,
          reason: lastClassification.reason,
          category: lastClassification.category,
          attempt: totalSwitches,
          maxAttempts: this.maxTotalFallbackSwitches,
          timestamp: this.nowFn(),
          partialTextInterrupted,
          attemptId: currentAttempt?.id
        };

        if (this.onFallback) {
          this.onFallback(fallbackEvent);
        }

        yield {
          type: "fallback",
          fromProvider,
          toProvider,
          reason: lastClassification.reason,
          category: lastClassification.category,
          attempt: totalSwitches,
          maxAttempts: this.maxTotalFallbackSwitches,
          timestamp: fallbackEvent.timestamp,
          partialTextInterrupted,
          attemptId: currentAttempt?.id
        };

        // Proceed to next candidate in while loop
        continue;
      }

      // If all candidates exhausted due to quota/rate-limit
      if (lastClassification.isFallbackEligible && nextCandidateIndex === -1) {
        const currentAttempt = this.attempts.find((a) => a.id === this.activeAttemptId);
        if (currentAttempt) {
          const exhaustedAt = this.nowFn();
          currentAttempt.state = "exhausted";
          currentAttempt.completedAt = exhaustedAt;
          currentAttempt.durationMs = Math.max(0, exhaustedAt - currentAttempt.startedAt);
        }
        const chain = this.candidates.map((c) => c.provider.id).join(" -> ");
        yield {
          type: "error",
          error: new Error(
            `All configured model providers exhausted (${chain}). Last error: ${lastClassification.reason}`
          )
        };
        return;
      }

      // For all other errors (401 auth, 400 invalid, non-fallback transient after retries, abort, etc.), yield error and terminate
      const currentAttempt = this.attempts.find((a) => a.id === this.activeAttemptId);
      if (currentAttempt) {
        const failedAt = this.nowFn();
        currentAttempt.state = signal?.aborted ? "cancelled" : "failed";
        currentAttempt.completedAt = failedAt;
        currentAttempt.durationMs = Math.max(0, failedAt - currentAttempt.startedAt);
      }
      let outError: Error;
      if (lastError) {
        const scrubbed = sanitizeReason(lastError.message);
        if (scrubbed !== lastError.message) {
          outError = attachErrorMetadata(new Error(scrubbed), lastError);
        } else {
          outError = lastError;
        }
      } else {
        outError = new Error("Provider execution failed");
      }
      yield {
        type: "error",
        error: outError
      };
      return;
    }
  }
}
