import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type OpenAI from "openai";
import {
  SarvamModelProvider,
  DEFAULT_SARVAM_BASE_URL,
  DEFAULT_SARVAM_MODEL
} from "./index.js";
import type { ModelEvent } from "../../types.js";

describe("SarvamModelProvider (offline unit tests)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.SARVAM_API_KEY;
    delete process.env.FE_SARVAM_API_KEY;
    delete process.env.SARVAM_BASE_URL;
    delete process.env.FE_SARVAM_BASE_URL;
    delete process.env.FE_MODEL;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("throws clear error when SARVAM_API_KEY is missing", () => {
    expect(() => new SarvamModelProvider()).toThrow(
      "Sarvam provider requires an API key. Please set SARVAM_API_KEY."
    );
  });

  it("uses expected defaults for baseUrl, model, and context window", () => {
    const provider = new SarvamModelProvider({
      apiKey: "sk_sarvam_test_1234567890"
    });

    expect(provider.id).toBe("sarvam");
    expect(provider.baseUrl).toBe(DEFAULT_SARVAM_BASE_URL);
    expect(provider.model).toBe(DEFAULT_SARVAM_MODEL);
    expect(provider.capabilities.maxContextTokens).toBe(128000);
    expect(provider.capabilities.streaming).toBe(true);
    expect(provider.capabilities.toolCalling).toBe(true);
  });

  it("sets 32k context window for sarvam-105b-conversations", () => {
    const provider = new SarvamModelProvider({
      apiKey: "sk_sarvam_test_1234567890",
      model: "sarvam-105b-conversations"
    });

    expect(provider.capabilities.maxContextTokens).toBe(32000);
  });

  it("rejects non-HTTP base URLs cleanly", () => {
    expect(
      () =>
        new SarvamModelProvider({
          apiKey: "sk_sarvam_test_1234567890",
          baseUrl: "ftp://api.sarvam.ai/v2"
        })
    ).toThrow(/invalid base URL/i);
  });

  it("streams text, reasoning content, tool calls, and empty-choices usage chunk cleanly", async () => {
    async function* mockStream() {
      yield {
        choices: [{ delta: { reasoning_content: "Thinking..." } }]
      };
      yield {
        choices: [{ delta: { content: "Namaste!" } }]
      };
      yield {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "call_sarvam_1",
                  function: { name: "read_file", arguments: '{"path":' }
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
                  function: { arguments: '"README.md"}' }
                }
              ]
            }
          }
        ]
      };
      // Final usage chunk on Sarvam /v2 has empty choices array
      yield {
        choices: [],
        usage: { prompt_tokens: 20, completion_tokens: 15, total_tokens: 35 }
      };
    }

    const createFn = vi.fn().mockResolvedValue(mockStream());
    const mockClient = {
      chat: { completions: { create: createFn } }
    } as unknown as OpenAI;

    const provider = new SarvamModelProvider({
      apiKey: "sk_sarvam_test_1234567890",
      model: "sarvam-105b",
      client: mockClient
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      system: "System prompt",
      messages: [{ role: "user", content: "Hello" }],
      tools: [
        {
          name: "read_file",
          description: "Read file",
          inputSchema: { type: "object", properties: { path: { type: "string" } } }
        }
      ]
    })) {
      events.push(event);
    }

    expect(createFn).toHaveBeenCalledTimes(1);
    expect(events).toEqual([
      { type: "text_delta", content: "<think>" },
      { type: "text_delta", content: "Thinking..." },
      { type: "text_delta", content: "</think>" },
      { type: "text_delta", content: "Namaste!" },
      {
        type: "tool_call",
        call: {
          id: "call_sarvam_1",
          name: "read_file",
          arguments: { path: "README.md" }
        }
      },
      {
        type: "completed",
        usage: { inputTokens: 20, outputTokens: 15, totalTokens: 35 }
      }
    ]);
  });

  it("rewrites error messages to reference Sarvam and SARVAM_API_KEY without leaking raw key", async () => {
    const secretKey = "sk_sarvam_secret_key_abcdef123456";
    const createFn = vi
      .fn()
      .mockRejectedValue(new Error(`401 Unauthorized: invalid key ${secretKey}`));
    const mockClient = {
      chat: { completions: { create: createFn } }
    } as unknown as OpenAI;

    const provider = new SarvamModelProvider({
      apiKey: secretKey,
      client: mockClient,
      maxRetries: 0
    });

    const events: ModelEvent[] = [];
    for await (const event of provider.generate({
      messages: [{ role: "user", content: "Hello" }]
    })) {
      events.push(event);
    }

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("error");
    if (events[0].type === "error") {
      expect(events[0].error.message).toContain("Sarvam");
      expect(events[0].error.message).toContain("SARVAM_API_KEY");
      expect(events[0].error.message).not.toContain("OpenAI-compatible");
      expect(events[0].error.message).not.toContain("OPENAI_API_KEY");
      expect(events[0].error.message).not.toContain(secretKey);
    }
  });
});
