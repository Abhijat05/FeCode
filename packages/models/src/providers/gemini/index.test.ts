import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import { GeminiModelProvider } from "./index.js";
import type { ModelEvent } from "../../types.js";

describe("GeminiModelProvider (offline unit tests)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("throws clear error when GEMINI_API_KEY is missing", () => {
    expect(() => new GeminiModelProvider()).toThrow(
      "GEMINI_API_KEY is not configured."
    );
  });

  it("does not leak API key in error message", () => {
    try {
      new GeminiModelProvider({ apiKey: "" });
    } catch (err: unknown) {
      expect((err as Error).message).not.toContain("AIza");
      expect((err as Error).message).toBe("GEMINI_API_KEY is not configured.");
    }
  });

  it("streams text_delta and completed events with mocked client", async () => {
    async function* mockStream() {
      yield {
        text: "Hello ",
        usageMetadata: {
          promptTokenCount: 15,
          candidatesTokenCount: 10,
          totalTokenCount: 25
        }
      };
      yield {
        text: "Gemini!",
        usageMetadata: {
          promptTokenCount: 15,
          candidatesTokenCount: 10,
          totalTokenCount: 25
        }
      };
    }

    const mockClient = {
      models: {
        generateContentStream: vi.fn().mockResolvedValue(mockStream())
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "fake-gemini-key",
      model: "gemini-2.5-flash",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      system: "System instruction",
      messages: [{ role: "user", content: "Hi" }]
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: "text_delta", content: "Hello " },
      { type: "text_delta", content: "Gemini!" },
      {
        type: "completed",
        usage: { inputTokens: 15, outputTokens: 10, totalTokens: 25 }
      }
    ]);
  });

  it("converts functionCalls from Gemini chunks into ModelEvent tool_call", async () => {
    async function* mockStream() {
      yield {
        functionCalls: [
          {
            name: "list_directory",
            args: { path: "src" }
          }
        ]
      };
    }

    const mockClient = {
      models: {
        generateContentStream: vi.fn().mockResolvedValue(mockStream())
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "fake-gemini-key",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "List files in src" }],
      tools: [{ name: "list_directory", description: "List dir", inputSchema: {} }]
    })) {
      events.push(event);
    }

    expect(events).toHaveLength(2);
    expect(events[0].type).toBe("tool_call");
    if (events[0].type === "tool_call") {
      expect(events[0].call.name).toBe("list_directory");
      expect(events[0].call.arguments).toEqual({ path: "src" });
    }
    expect(events[1].type).toBe("completed");
  });

  it("handles cancellation via AbortSignal", async () => {
    const controller = new AbortController();
    controller.abort();

    const mockClient = {
      models: {
        generateContentStream: vi.fn()
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "fake-gemini-key",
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
    expect(events[0].type).toBe("error");
    if (events[0].type === "error") {
      expect(events[0].error.message).toContain("aborted");
    }
  });

  it("coalesces multiple consecutive tool responses into a single user turn", async () => {
    let capturedContents: unknown = null;
    const mockClient = {
      models: {
        generateContentStream: vi.fn().mockImplementation((req: { contents: unknown }) => {
          capturedContents = req.contents;
          return (async function* () {
            yield { text: "Done analyzing" };
          })();
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "fake-gemini-key",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [
        { role: "user", content: "Check codebase" },
        {
          role: "assistant",
          toolCalls: [
            { id: "call-1", name: "list_directory", arguments: {} },
            { id: "call-2", name: "search_files", arguments: { query: "App" } }
          ]
        },
        {
          role: "tool",
          toolCallId: "call-1",
          name: "list_directory",
          content: JSON.stringify({ success: true, output: { path: ".", entries: [] } })
        },
        {
          role: "tool",
          toolCallId: "call-2",
          name: "search_files",
          content: JSON.stringify({ success: true, output: { query: "App", matches: [] } })
        }
      ]
    })) {
      events.push(event);
    }

    expect(Array.isArray(capturedContents)).toBe(true);
    const contents = capturedContents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    expect(contents).toHaveLength(3); // user (prompt), model (2 tool calls), user (2 tool responses coalesced)
    expect(contents[0].role).toBe("user");
    expect(contents[1].role).toBe("model");
    expect(contents[2].role).toBe("user");
    expect(contents[2].parts).toHaveLength(2);
    expect(contents[2].parts[0].functionResponse).toBeDefined();
    expect(contents[2].parts[1].functionResponse).toBeDefined();
  });

  it("preserves strict user-model alternation when empty assistant turns are followed by user nudge", async () => {
    let capturedContents: unknown = null;
    const mockClient = {
      models: {
        generateContentStream: vi.fn().mockImplementation((req: { contents: unknown }) => {
          capturedContents = req.contents;
          return (async function* () {
            yield { text: "Analysis completed" };
          })();
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "fake-gemini-key",
      client: mockClient
    });

    for await (const _ of provider.generate({
      messages: [
        { role: "user", content: "Inspect codebase" },
        {
          role: "assistant",
          toolCalls: [{ id: "call-1", name: "list_directory", arguments: {} }]
        },
        {
          role: "tool",
          toolCallId: "call-1",
          name: "list_directory",
          content: JSON.stringify({ success: true, output: { path: ".", entries: [] } })
        },
        // Model returned 0 tokens, so an empty assistant turn was stored:
        {
          role: "assistant",
          content: undefined
        },
        // Nudge prompt sent as user turn:
        {
          role: "user",
          content: "Please provide your analysis and answer based on the tool results above."
        }
      ]
    })) {
      // consume stream
    }

    expect(Array.isArray(capturedContents)).toBe(true);
    const contents = capturedContents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;

    // Verify that contents strictly alternate between user and model (no consecutive duplicate roles)
    for (let i = 1; i < contents.length; i++) {
      expect(contents[i].role).not.toBe(contents[i - 1].role);
    }
  });

  it("passes thinkingConfig, wraps thought parts in <think> tags, and extracts cached/reasoning tokens", async () => {
    let capturedConfig: Record<string, unknown> | undefined;
    const mockClient = {
      models: {
        generateContentStream: vi.fn(async (params: { config?: Record<string, unknown> }) => {
          capturedConfig = params.config;
          return (async function* () {
            yield {
              candidates: [
                {
                  content: {
                    parts: [
                      { text: "Reasoning trace", thought: true },
                      { text: "Final answer" }
                    ]
                  }
                }
              ],
              usageMetadata: {
                promptTokenCount: 100,
                candidatesTokenCount: 25,
                totalTokenCount: 125,
                cachedContentTokenCount: 60,
                thoughtsTokenCount: 15
              }
            };
          })();
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      thinkingBudget: 512,
      includeThoughts: true,
      thinkingLevel: "LOW",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const ev of provider.generate({ messages: [{ role: "user", content: "Hi" }] })) {
      events.push(ev);
    }

    expect(capturedConfig?.thinkingConfig).toEqual({
      thinkingBudget: 512,
      includeThoughts: true,
      thinkingLevel: "LOW"
    });
    expect(events).toEqual([
      { type: "text_delta", content: "<think>" },
      { type: "text_delta", content: "Reasoning trace" },
      { type: "text_delta", content: "</think>" },
      { type: "text_delta", content: "Final answer" },
      {
        type: "completed",
        usage: {
          inputTokens: 100,
          outputTokens: 25,
          totalTokens: 125,
          cachedTokens: 60,
          reasoningTokens: 15
        }
      }
    ]);
  });

  it("enforces request timeoutMs on stalled initial request and retries transient failure", async () => {
    let calls = 0;
    const mockClient = {
      models: {
        generateContentStream: vi.fn(async () => {
          calls++;
          if (calls === 1) {
            return new Promise<never>(() => {
              // Hang indefinitely until request timeout triggers
            });
          }
          return (async function* () {
            yield { text: "Recovered after timeout" };
          })();
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "test-key",
      timeoutMs: 25,
      maxRetries: 1,
      retryDelayMs: 5,
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const ev of provider.generate({ messages: [{ role: "user", content: "Hi" }] })) {
      events.push(ev);
    }

    expect(calls).toBe(2);
    expect(provider.getLastRetryCount()).toBe(1);
    expect(events).toEqual([
      { type: "text_delta", content: "Recovered after timeout" },
      { type: "completed", usage: undefined }
    ]);
  });

  it("enforces streamIdleTimeoutMs when mid-stream stops emitting chunks without retrying", async () => {
    let calls = 0;
    const mockClient = {
      models: {
        generateContentStream: vi.fn(async () => {
          calls++;
          return (async function* () {
            yield { text: "Partial" };
            await new Promise<void>(() => {
              // Stall mid-stream
            });
          })();
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "test-key",
      timeoutMs: 1000,
      streamIdleTimeoutMs: 25,
      maxRetries: 2,
      retryDelayMs: 5,
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const ev of provider.generate({ messages: [{ role: "user", content: "Hi" }] })) {
      events.push(ev);
    }

    expect(calls).toBe(1);
    expect(events[0]).toEqual({ type: "text_delta", content: "Partial" });
    expect(events[1].type).toBe("error");
    if (events[1].type === "error") {
      expect(events[1].error.message).toMatch(/timed out/i);
    }
  });

  it("scrubs Gemini API keys and preserves HTTP status on emitted errors", async () => {
    const secretKey = "AIzaSySecretMockKey1234567890abcdefghij";
    const mockClient = {
      models: {
        generateContentStream: vi.fn(async () => {
          throw Object.assign(
            new Error(`401 Unauthorized calling endpoint?key=${secretKey} with ${secretKey}`),
            { status: 401 }
          );
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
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
      expect(events[0].error.message).toContain("[REDACTED_API_KEY]");
      expect((events[0].error as unknown as { status?: number }).status).toBe(401);
    }
  });

  it("does not self-retry 429 quota errors and applies bounded thinkingBudget on low reasoningEffort hints", async () => {
    let calls = 0;
    let capturedConfig: Record<string, unknown> | undefined;
    const mockClient = {
      models: {
        generateContentStream: vi.fn(async (params: { config?: Record<string, unknown> }) => {
          calls++;
          capturedConfig = params.config;
          throw Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
        })
      }
    } as unknown as GoogleGenAI;

    const provider = new GeminiModelProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      maxRetries: 3,
      retryDelayMs: 5,
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const ev of provider.generate({
      systemPrefixSplit: { staticPrefix: "Static base", dynamicSuffix: "Dynamic ctx" },
      reasoningEffort: "low",
      messages: [{ role: "user", content: "Check git log" }]
    })) {
      events.push(ev);
    }

    // 429 fails fast on first attempt so FallbackModelProvider can switch immediately
    expect(calls).toBe(1);
    expect(capturedConfig?.systemInstruction).toBe("Static base\n\nDynamic ctx");
    expect(capturedConfig?.thinkingConfig).toEqual({ thinkingBudget: 1024 });
    expect(events[0].type).toBe("error");
  });
});
