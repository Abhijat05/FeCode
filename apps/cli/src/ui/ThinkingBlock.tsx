import React from "react";
import { Box, Text, useStdout } from "ink";
import { symbols } from "./symbols.js";

export interface ThinkingBlockProps {
  durationMs: number;
  tokenCount?: number;
  summary?: string;
  expanded?: boolean;
  columns?: number;
}

const formatSummary = (
  raw: string | undefined,
  maxLength: number,
  expanded: boolean
): { text: string; extraLines: number } | null => {
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const firstLine = lines[0];
  if (firstLine.toLowerCase() === "thinking...") return null;

  if (expanded) {
    return { text: lines.join("\n"), extraLines: 0 };
  }

  const extraLines = Math.max(0, lines.length - 1);
  const suffix = extraLines > 0 ? ` (+${extraLines} line${extraLines === 1 ? "" : "s"})` : "";
  const textBudget = Math.max(16, maxLength - suffix.length);
  const truncatedFirst =
    firstLine.length > textBudget
      ? firstLine.slice(0, textBudget - 1) + symbols.ellipsis
      : firstLine;

  return {
    text: `${truncatedFirst}${suffix}`,
    extraLines
  };
};

const ThinkingBlockComponent: React.FC<ThinkingBlockProps> = ({
  durationMs,
  tokenCount,
  summary,
  expanded = false,
  columns: explicitColumns
}) => {
  const { stdout } = useStdout();
  const cols = explicitColumns ?? stdout?.columns ?? 80;
  if (!durationMs || isNaN(durationMs) || durationMs <= 0) return null;

  const seconds = (durationMs / 1000).toFixed(1);
  const tokenText =
    typeof tokenCount === "number" && !isNaN(tokenCount) && tokenCount > 0
      ? `, ${tokenCount} tokens`
      : "";
  const header = `Thought for ${seconds}s${tokenText}`;
  const formatted = formatSummary(summary, Math.min(70, Math.max(20, cols - 4)), expanded);

  return (
    <Box flexDirection="column" marginBottom={0}>
      <Box flexDirection="row">
        <Box flexShrink={0}>
          <Text color="cyan" dimColor>⟳ </Text>
        </Box>
        <Box flexShrink={1}>
          <Text color="gray" dimColor italic wrap="wrap">{header}</Text>
        </Box>
      </Box>
      {formatted && (
        <Box marginLeft={2}>
          <Text color="gray" dimColor italic wrap="wrap">
            {formatted.text}
          </Text>
        </Box>
      )}
    </Box>
  );
};

export const ThinkingBlock = React.memo(ThinkingBlockComponent);

