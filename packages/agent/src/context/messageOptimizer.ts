import type { ModelMessage } from "@fecode/models";
import { estimateTokens } from "../optimization/estimator.js";
import { sanitizeToolResultForContext } from "./toolResultSanitizer.js";

export interface OptimizeModelMessagesResult {
  messages: ModelMessage[];
  compacted: boolean;
  droppedTurnsCount?: number;
  savedTokens?: number;
}

export interface PrepareModelMessagesOptions {
  maxToolResultChars?: number;
  summarizeCompactedTurns?: (messages: ModelMessage[]) => string;
}

function isProtectedSkillToolMessage(msg: ModelMessage): boolean {
  if (msg.role !== "tool" || !msg.content) {
    return false;
  }
  if (
    msg.content.includes('status="already_active"') ||
    msg.content.includes('"alreadyActive":true')
  ) {
    return false;
  }
  return msg.name === "activate_skill" || msg.content.includes("<skill_content");
}

function extractAllSkillBlocksFromText(
  rawContent: string,
  bySkill: Map<string, string>
): void {
  let candidate = rawContent;

  try {
    const parsed = JSON.parse(rawContent) as {
      output?: { content?: unknown; alreadyActive?: unknown };
    };
    if (parsed && typeof parsed === "object" && parsed.output) {
      if (parsed.output.alreadyActive === true) {
        return;
      }
      if (typeof parsed.output.content === "string") {
        candidate = parsed.output.content;
      }
    }
  } catch {
    // Plain-text skill or compaction-notice content
  }

  let searchFrom = 0;
  while (searchFrom < candidate.length) {
    const startIdx = candidate.indexOf("<skill_content", searchFrom);
    if (startIdx === -1) break;
    if (candidate.slice(startIdx, startIdx + 120).includes('status="already_active"')) {
      searchFrom = startIdx + 14;
      continue;
    }

    const endTag = "</skill_content>";
    const endIdx = candidate.indexOf(endTag, startIdx);
    if (endIdx === -1) break;

    let blockEnd = endIdx + endTag.length;
    const resTag = "<skill_resources>";
    const resEndTag = "</skill_resources>";
    const between = candidate.slice(blockEnd, blockEnd + 32);
    if (between.includes(resTag)) {
      const resIdx = candidate.indexOf(resTag, blockEnd);
      const resEndIdx = candidate.indexOf(resEndTag, resIdx);
      if (resEndIdx !== -1) {
        blockEnd = resEndIdx + resEndTag.length;
      }
    }

    const block = candidate.slice(startIdx, blockEnd).trim();
    const nameMatch = block.match(/<skill_content[^>]*\bname="([^"]+)"/);
    const key = nameMatch ? nameMatch[1] : block.slice(0, 64);
    bySkill.set(key, block);
    searchFrom = blockEnd;
  }
}

function extractRetainedSkillBlocks(droppedMessages: ModelMessage[]): string {
  const bySkill = new Map<string, string>();
  for (const msg of droppedMessages) {
    if (!msg.content) continue;
    if (
      isProtectedSkillToolMessage(msg) ||
      (msg.role === "user" && msg.content.includes("[Retained Active Skills Across Compaction]"))
    ) {
      extractAllSkillBlocksFromText(msg.content, bySkill);
    }
  }
  if (bySkill.size === 0) {
    return "";
  }
  return `[Retained Active Skills Across Compaction]\n${Array.from(bySkill.values()).join("\n\n")}`;
}

export function extractCompactedHistorySummary(
  droppedMessages: ModelMessage[],
  customSummarizer?: (messages: ModelMessage[]) => string
): string {
  if (customSummarizer) {
    try {
      const custom = customSummarizer(droppedMessages);
      if (custom && custom.trim()) {
        return custom.trim();
      }
    } catch {
      // Fallback to structured extractor
    }
  }

  const userGoals: string[] = [];
  const modifiedFiles = new Set<string>();
  const readFiles = new Set<string>();
  const commandsRun = new Set<string>();

  for (const msg of droppedMessages) {
    if (msg.role === "user" && msg.content) {
      const firstLine = msg.content.trim().split(/\r?\n/)[0]?.trim();
      const taskSummary = firstLine ? firstLine.replace(/^Turn\s+\d+:\s*/i, "").trim() : "";
      if (taskSummary && !firstLine?.startsWith("[Context notice")) {
        userGoals.push(taskSummary.length > 80 ? taskSummary.slice(0, 80) + "..." : taskSummary);
      }
    }

    if (msg.role === "assistant" && msg.toolCalls) {
      for (const tc of msg.toolCalls) {
        const args = (tc.arguments && typeof tc.arguments === "object" ? tc.arguments : {}) as Record<string, unknown>;
        const filePath = (args.path || args.filePath || args.targetFile || args.file) as string | undefined;
        if (filePath && typeof filePath === "string") {
          if (tc.name === "edit_file" || tc.name === "write_file") {
            modifiedFiles.add(filePath);
          } else if (tc.name === "read_file") {
            readFiles.add(filePath);
          }
        }
        if (tc.name === "execute_command" && typeof args.command === "string") {
          commandsRun.add(args.command.length > 50 ? args.command.slice(0, 50) + "..." : args.command);
        }
      }
    }
  }

  const sections: string[] = [];
  if (userGoals.length > 0) {
    sections.push("• Previous Tasks:\n" + userGoals.slice(0, 10).map((g) => `  - ${g}`).join("\n"));
  }
  if (modifiedFiles.size > 0) {
    sections.push("• Modified Files:\n" + Array.from(modifiedFiles).slice(0, 10).map((f) => `  - ${f}`).join("\n"));
  }
  if (readFiles.size > 0) {
    sections.push("• Examined Files:\n" + Array.from(readFiles).slice(0, 10).map((f) => `  - ${f}`).join("\n"));
  }
  if (commandsRun.size > 0) {
    sections.push("• Executed Commands:\n" + Array.from(commandsRun).slice(0, 10).map((c) => `  - ${c}`).join("\n"));
  }

  if (sections.length === 0) {
    return "";
  }

  return `[Structured Context Digest of Compacted Turns]\n${sections.join("\n")}`;
}

function buildCompactionNotice(
  droppedMessages: ModelMessage[],
  customSummarizer?: (messages: ModelMessage[]) => string
): string {
  const summary = extractCompactedHistorySummary(droppedMessages, customSummarizer);
  const retainedSkills = extractRetainedSkillBlocks(droppedMessages);
  const parts = [
    `[Context notice: Earlier conversation history was compacted to fit within the model context budget.]`
  ];
  if (summary) parts.push(summary);
  if (retainedSkills) parts.push(retainedSkills);
  return parts.join("\n\n");
}

/**
 * Strips <think>...</think> and <thinking>...</thinking> blocks in strictly linear O(N) time
 * using index slicing without regular expressions, eliminating polynomial ReDoS vulnerabilities.
 */
export function stripThinkingTags(content: string): string {
  if (!content) return content;
  const tags = [
    { open: "<think>", close: "</think>" },
    { open: "<thinking>", close: "</thinking>" }
  ];

  let result = content;
  for (const { open, close } of tags) {
    const lowerOpen = open.toLowerCase();
    const lowerClose = close.toLowerCase();
    while (true) {
      const lower = result.toLowerCase();
      const startIdx = lower.indexOf(lowerOpen);
      if (startIdx === -1) break;

      const endIdx = lower.indexOf(lowerClose, startIdx + lowerOpen.length);
      if (endIdx === -1) {
        result = result.slice(0, startIdx);
        break;
      }

      result = result.slice(0, startIdx) + result.slice(endIdx + lowerClose.length);
    }
  }
  return result;
}

export function optimizeModelMessages(
  messages: ModelMessage[],
  maxBudgetTokens: number = 16384,
  options: PrepareModelMessagesOptions = {}
): OptimizeModelMessagesResult {
  if (messages.length === 0) {
    return { messages: [], compacted: false };
  }

  const defaultMaxToolChars = Math.max(
    3500,
    Math.min(120_000, Math.floor(maxBudgetTokens * 2.5))
  );
  const maxToolChars = options.maxToolResultChars ?? defaultMaxToolChars;

  // Step 1: Clean each message (strip think tags from assistant, truncate oversized non-skill tool results)
  const cleanedMessages: ModelMessage[] = messages.map((m) => {
    if (m.role === "assistant" && m.content) {
      const sanitized = stripThinkingTags(m.content).trim();
      return {
        ...m,
        content: sanitized || (m.toolCalls?.length ? undefined : "")
      };
    }

    if (
      m.role === "tool" &&
      m.content &&
      m.content.length > maxToolChars &&
      !isProtectedSkillToolMessage(m)
    ) {
      try {
        const parsed = JSON.parse(m.content);
        return {
          ...m,
          content: sanitizeToolResultForContext(parsed, { maxChars: maxToolChars })
        };
      } catch {
        const originalLen = m.content.length;
        const headLen = Math.floor(maxToolChars * 0.65);
        const tailLen = Math.floor(maxToolChars * 0.25);
        const head = m.content.slice(0, headLen);
        const tail = m.content.slice(originalLen - tailLen);
        const omitted = originalLen - (headLen + tailLen);
        const truncatedNotice = `\n... [output truncated for context budget: ${omitted} characters omitted] ...\n`;
        return {
          ...m,
          content: head + truncatedNotice + tail
        };
      }
    }

    return { ...m };
  });

  const estimateMessageTokens = (msgs: ModelMessage[]): number => {
    let total = 0;
    for (const msg of msgs) {
      if (msg.content) {
        total += estimateTokens(msg.content);
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        total += msg.toolCalls.reduce(
          (acc, tc) =>
            acc +
            estimateTokens(
              typeof tc.arguments === "string"
                ? tc.arguments
                : JSON.stringify(tc.arguments || {})
            ) +
            20,
          0
        );
      }
      total += 10;
    }
    return total;
  };

  const initialTokens = estimateMessageTokens(cleanedMessages);
  if (initialTokens <= maxBudgetTokens) {
    return { messages: cleanedMessages, compacted: false };
  }

  let lastUserIdx = -1;
  for (let i = cleanedMessages.length - 1; i >= 0; i--) {
    if (cleanedMessages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  if (lastUserIdx <= 0) {
    const compactedMsgs = compactOlderToolResults(cleanedMessages, maxBudgetTokens, estimateMessageTokens);
    const finalTokens = estimateMessageTokens(compactedMsgs);
    const wasCompacted = finalTokens < initialTokens;
    return {
      messages: compactedMsgs,
      compacted: wasCompacted,
      droppedTurnsCount: 0,
      savedTokens: wasCompacted ? initialTokens - finalTokens : 0
    };
  }

  const userIndices: number[] = [];
  for (let i = 1; i < lastUserIdx; i++) {
    if (cleanedMessages[i].role === "user") {
      userIndices.push(i);
    }
  }

  for (const cutoffIdx of userIndices) {
    const dropped = cleanedMessages.slice(0, cutoffIdx);
    const droppedUserTurns = dropped.filter((m) => m.role === "user").length;
    const noticeContent = buildCompactionNotice(dropped, options.summarizeCompactedTurns);

    const candidateMessages: ModelMessage[] = [
      {
        role: "user",
        content: noticeContent
      },
      {
        role: "assistant",
        content: "Understood. I have absorbed the context of earlier tasks and touched files and will continue."
      },
      ...cleanedMessages.slice(cutoffIdx)
    ];

    const currentTokens = estimateMessageTokens(candidateMessages);
    if (currentTokens <= maxBudgetTokens) {
      return {
        messages: candidateMessages,
        compacted: true,
        droppedTurnsCount: Math.max(1, droppedUserTurns),
        savedTokens: Math.max(0, initialTokens - currentTokens)
      };
    }
  }

  const dropped = cleanedMessages.slice(0, lastUserIdx);
  const droppedUserTurns = dropped.filter((m) => m.role === "user").length;
  const noticeContent = buildCompactionNotice(dropped, options.summarizeCompactedTurns);

  const finalActiveTurn: ModelMessage[] = [
    {
      role: "user",
      content: noticeContent
    },
    {
      role: "assistant",
      content: "Understood. I have absorbed the context of earlier tasks and touched files and will proceed with your latest request."
    },
    ...cleanedMessages.slice(lastUserIdx)
  ];

  const candidateTokens = estimateMessageTokens(finalActiveTurn);
  if (candidateTokens > maxBudgetTokens) {
    const finalMsgs = compactOlderToolResults(finalActiveTurn, maxBudgetTokens, estimateMessageTokens);
    const finalTokens = estimateMessageTokens(finalMsgs);
    return {
      messages: finalMsgs,
      compacted: true,
      droppedTurnsCount: Math.max(1, droppedUserTurns),
      savedTokens: Math.max(0, initialTokens - finalTokens)
    };
  }

  return {
    messages: finalActiveTurn,
    compacted: true,
    droppedTurnsCount: Math.max(1, droppedUserTurns),
    savedTokens: Math.max(0, initialTokens - candidateTokens)
  };
}

export function prepareModelMessages(
  messages: ModelMessage[],
  maxBudgetTokens: number = 16384,
  options: PrepareModelMessagesOptions = {}
): ModelMessage[] {
  return optimizeModelMessages(messages, maxBudgetTokens, options).messages;
}

function compactOlderToolResults(
  msgs: ModelMessage[],
  maxBudgetTokens: number,
  estimateFn: (msgs: ModelMessage[]) => number
): ModelMessage[] {
  let currentTokens = estimateFn(msgs);
  if (currentTokens <= maxBudgetTokens) {
    return msgs;
  }

  const result = msgs.map((m) => ({ ...m }));
  const toolIndices: number[] = [];
  for (let i = 0; i < result.length; i++) {
    if (
      result[i].role === "tool" &&
      result[i].content &&
      !isProtectedSkillToolMessage(result[i])
    ) {
      toolIndices.push(i);
    }
  }

  const limit = Math.max(0, toolIndices.length - 1);
  for (let i = 0; i < limit; i++) {
    const idx = toolIndices[i];
    const msg = result[idx];
    if (!msg.content || msg.content.includes("omitted for context budget")) {
      continue;
    }
    const preview = msg.content.slice(0, 100).trim();
    const compacted = preview
      ? `${preview}\n... [earlier tool output omitted for context budget; tool execution completed]`
      : `[earlier tool output omitted for context budget; tool execution completed]`;

    result[idx] = {
      ...msg,
      content: compacted
    };

    currentTokens = estimateFn(result);
    if (currentTokens <= maxBudgetTokens) {
      break;
    }
  }

  return result;
}
