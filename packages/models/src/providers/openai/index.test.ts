import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type OpenAI from "openai";
import { OpenAIModelProvider } from "./index.js";
import type { ModelEvent } from "../../types.js";

describe("OpenAIModelProvider (offline unit tests)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.OPENAI_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("throws clear error when OPENAI_API_KEY is missing", () => {
    expect(() => new OpenAIModelProvider()).toThrow(
      "OPENAI_API_KEY is not configured."
    );
  });

  it("does not leak API key in error message", () => {
    try {
      new OpenAIModelProvider({ apiKey: "" });
    } catch (err: unknown) {
      expect((err as Error).message).not.toContain("sk-");
      expect((err as Error).message).toBe("OPENAI_API_KEY is not configured.");
    }
  });

  it("streams text_delta and completed events with mocked client", async () => {
    async function* mockStream() {
      yield {
        choices: [{ delta: { content: "Hello " } }]
      };
      yield {
        choices: [{ delta: { content: "world!" } }]
      };
      yield {
        choices: [],
        usage: {
          prompt_tokens: 12,
          completion_tokens: 8,
          total_tokens: 20
        }
      };
    }

    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue(mockStream())
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      model: "gpt-4o-test",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      system: "System prompt",
      messages: [{ role: "user", content: "Test message" }]
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: "text_delta", content: "Hello " },
      { type: "text_delta", content: "world!" },
      {
        type: "completed",
        usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 }
      }
    ]);

    expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
      {
        model: "gpt-4o-test",
        messages: [
          { role: "system", content: "System prompt" },
          { role: "user", content: "Test message" }
        ],
        stream: true,
        stream_options: { include_usage: true }
      },
      expect.objectContaining({
        signal: expect.any(Object),
        timeout: 60000
      })
    );
  });

  it("handles cancellation via AbortSignal", async () => {
    const controller = new AbortController();
    controller.abort();

    const mockClient = {
      chat: {
        completions: {
          create: vi.fn()
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate(
      { messages: [{ role: "user", content: "Test" }] },
      controller.signal
    )) {
      events.push(event);
    }

    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      type: "error",
      error: expect.any(Error)
    });
    expect((events[0] as { type: "error"; error: Error }).error.message).toContain(
      "aborted"
    );
  });

  it("yields error event when provider fails", async () => {
    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockRejectedValue(new Error("API rate limit exceeded"))
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "Test" }]
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: "error",
        error: new Error("API rate limit exceeded")
      }
    ]);
  });

  it("parses streaming tool call deltas into ModelEvent tool_call", async () => {
    async function* mockToolStream() {
      yield {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "call_abc123",
                  function: { name: "echo", arguments: '{"mess' }
                }
              ]
            }
          }
        ]
      };
      yield {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { arguments: 'age":"hi"}' }
                }
              ]
            }
          }
        ]
      };
      yield {
        choices: [],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      };
    }

    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue(mockToolStream())
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "Run echo tool" }],
      tools: [{ name: "echo", description: "Echo tool", inputSchema: {} }]
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: "tool_call",
        call: {
          id: "call_abc123",
          name: "echo",
          arguments: { message: "hi" }
        }
      },
      {
        type: "completed",
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 }
      }
    ]);
  });

  it("streams reasoning chunks wrapped in <think> tags", async () => {
    async function* mockReasoningStream() {
      yield {
        choices: [{ delta: { reasoning: "Analyzing request" } }]
      };
      yield {
        choices: [{ delta: { reasoning: " and planning" } }]
      };
      yield {
        choices: [{ delta: { content: "Here is the result." } }]
      };
      yield {
        choices: [],
        usage: { prompt_tokens: 5, completion_tokens: 10, total_tokens: 15 }
      };
    }

    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue(mockReasoningStream())
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "Hello" }]
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: "text_delta", content: "<think>" },
      { type: "text_delta", content: "Analyzing request" },
      { type: "text_delta", content: " and planning" },
      { type: "text_delta", content: "</think>" },
      { type: "text_delta", content: "Here is the result." },
      {
        type: "completed",
        usage: { inputTokens: 5, outputTokens: 10, totalTokens: 15 }
      }
    ]);
  });

  it("times out cleanly when chat.completions.create hangs beyond timeoutMs", async () => {
    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockImplementation((_body: unknown, options?: { signal?: AbortSignal }) => {
            return new Promise((_, reject) => {
              if (options?.signal) {
                options.signal.addEventListener("abort", () => {
                  reject(new Error("Request aborted due to timeout"));
                });
              }
            });
          })
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      client: mockClient,
      timeoutMs: 50
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "Hello" }]
    })) {
      events.push(event);
    }

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("error");
    const err = (events[0] as { error: Error }).error;
    expect(err.message.toLowerCase()).toContain("timed out");
  });

  it("times out cleanly when stream stalls mid-stream beyond streamIdleTimeoutMs", async () => {
    async function* stallingStream(signal?: AbortSignal) {
      yield { choices: [{ delta: { content: "Initial chunk" } }] };
      await new Promise((_, reject) => {
        if (signal) {
          signal.addEventListener("abort", () => {
            reject(new Error("Stream aborted due to idle timeout"));
          });
        }
      });
    }

    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockImplementation((_body: unknown, options?: { signal?: AbortSignal }) => {
            return Promise.resolve(stallingStream(options?.signal));
          })
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "sk-fake-key",
      client: mockClient,
      streamIdleTimeoutMs: 50
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "Hello" }]
    })) {
      events.push(event);
    }

    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events[0]).toEqual({ type: "text_delta", content: "Initial chunk" });
    const lastEvent = events[events.length - 1];
    expect(lastEvent.type).toBe("error");
    const err = (lastEvent as { error: Error }).error;
    expect(err.message.toLowerCase()).toMatch(/stalled|timed out/);
  });

  it("configures underlying OpenAI SDK with maxRetries: 0 to avoid nested retries and captures cached/reasoning tokens", async () => {
    const defaultClientProvider = new OpenAIModelProvider({
      apiKey: "test-key",
      model: "gpt-4o",
      maxRetries: 3
    });
    expect(
      (defaultClientProvider as unknown as { client: { maxRetries: number } }).client.maxRetries
    ).toBe(0);

    let capturedBody: Record<string, unknown> | undefined;
    let createCalls = 0;
    const mockClient = {
      chat: {
        completions: {
          create: vi.fn(async (body: Record<string, unknown>) => {
            createCalls++;
            capturedBody = body;
            if (createCalls === 1) {
              throw Object.assign(new Error("Temporary 503"), { status: 503 });
            }
            return (async function* () {
              yield {
                choices: [{ delta: { content: "Ok" } }],
                usage: {
                  prompt_tokens: 40,
                  completion_tokens: 15,
                  total_tokens: 55,
                  prompt_tokens_details: { cached_tokens: 20 },
                  completion_tokens_details: { reasoning_tokens: 7 }
                }
              };
            })();
          })
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: "test-key",
      model: "o3-mini",
      reasoningEffort: "low",
      maxRetries: 2,
      retryDelayMs: 1,
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const ev of provider.generate({ messages: [{ role: "user", content: "Hi" }] })) {
      events.push(ev);
    }

    expect(createCalls).toBe(2);
    expect(provider.getLastRetryCount()).toBe(1);
    expect(capturedBody?.reasoning_effort).toBe("low");
    expect(events).toEqual([
      { type: "text_delta", content: "Ok" },
      {
        type: "completed",
        usage: {
          inputTokens: 40,
          outputTokens: 15,
          totalTokens: 55,
          cachedTokens: 20,
          reasoningTokens: 7
        }
      }
    ]);
  });

  it("preserves HTTP status and scrubs API key on emitted errors", async () => {
    const secretKey = "sk-custom-openai-secret-9876543210";
    const mockClient = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            throw Object.assign(
              new Error(`401 Unauthorized for quota key=${secretKey}`),
              { status: 401, statusCode: 401 }
            );
          })
        }
      }
    } as unknown as OpenAI;

    const provider = new OpenAIModelProvider({
      apiKey: secretKey,
      maxRetries: 0,
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const ev of provider.generate({ messages: [{ role: "user", content: "Hi" }] })) {
      events.push(ev);
    }

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("error");
    if (events[0].type === "error") {
      expect(events[0].error.message).not.toContain(secretKey);
      expect((events[0].error as unknown as { status?: number }).status).toBe(401);
      expect((events[0].error as unknown as { statusCode?: number }).statusCode).toBe(401);
    }
  });

  it("splits static/dynamic system prompts and applies reasoning_effort only safely per model", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockClient = {
      chat: {
        completions: {
          create: vi.fn(async (body: Record<string, unknown>) => {
            capturedBodies.push(body);
            return (async function* () {
              yield { choices: [{ delta: { content: "ok" } }] };
            })();
          })
        }
      }
    } as unknown as OpenAI;

    const reasoningProvider = new OpenAIModelProvider({
      apiKey: "test-key",
      model: "o3-mini",
      client: mockClient
    });
    for await (const ev of reasoningProvider.generate({
      systemPrefixSplit: { staticPrefix: "Static", dynamicSuffix: "Dynamic" },
      reasoningEffort: "low",
      messages: [{ role: "user", content: "Hi" }]
    })) {
      void ev;
    }

    expect(capturedBodies[0].messages).toEqual([
      { role: "system", content: "Static" },
      { role: "system", content: "Dynamic" },
      { role: "user", content: "Hi" }
    ]);
    expect(capturedBodies[0].reasoning_effort).toBe("low");

    const chatProvider = new OpenAIModelProvider({
      apiKey: "test-key",
      model: "gpt-4o",
      client: mockClient
    });
    for await (const ev of chatProvider.generate({
      reasoningEffort: "low",
      messages: [{ role: "user", content: "Hi" }]
    })) {
      void ev;
    }
    expect(capturedBodies[1].reasoning_effort).toBeUndefined();
  });
});
