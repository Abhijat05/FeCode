import React from "react";
import { Box, Text, useStdout } from "ink";
import {
  getRiskColor,
  getToolBadgeInfo,
  formatCompactToolInvocation
} from "./toolBadgingUtils.js";
import { symbols } from "./symbols.js";
import { truncateText } from "./AppShell.js";
import { useAnimationClock } from "./spinnerUtils.js";
import { ActivitySprite } from "./ThinkingIndicator.js";
import { sanitizeUiText } from "./terminalSanitizer.js";

export interface CurrentStepViewProps {
  stepOrder?: number;
  totalSteps?: number;
  title?: string;
  objective?: string;
  riskLevel?: string;
  checkpointRequired?: boolean;
  verificationRequired?: boolean;
  toolName?: string;
  target?: string;
  command?: string;
  durationMs?: number;
  columns?: number;
}

export const CurrentStepView: React.FC<CurrentStepViewProps> = ({
  stepOrder,
  totalSteps,
  title,
  objective,
  riskLevel = "normal",
  checkpointRequired = false,
  verificationRequired = false,
  toolName,
  target,
  command,
  durationMs,
  columns: explicitColumns
}) => {
  if (!title && !toolName && !command) {
    return null;
  }

  const stepPrefix =
    stepOrder !== undefined && totalSteps !== undefined
      ? `Step ${stepOrder}/${totalSteps}:`
      : "Current Operation:";

  const now = useAnimationClock(true, 90);
  const { stdout } = useStdout();
  const cols = explicitColumns ?? stdout?.columns ?? 80;
  const innerCols = Math.max(20, cols);
  const riskReserve = cols >= 42 ? 6 + riskLevel.length + 2 : 0;
  const headerBudget = Math.max(
    10,
    innerCols - 2 - stepPrefix.length - 1 - riskReserve
  );
  const maxContentLen = Math.max(12, innerCols - 12);
  const sanitizeSingleLine = (val?: string) =>
    val ? sanitizeUiText(val, { singleLine: true }).replace(/\s+/g, " ").trim() : undefined;
  const headerLabel = truncateText(
    sanitizeSingleLine(title || toolName || command) || "",
    headerBudget
  );
  const compactInvocation = truncateText(
    sanitizeSingleLine(formatCompactToolInvocation(toolName || "", target, command)) || "",
    maxContentLen
  );
  const compactObjective = objective
    ? truncateText(sanitizeSingleLine(objective) || "", Math.max(12, innerCols - 8))
    : undefined;

  return (
    <Box
      flexDirection="column"
      marginY={0}
    >
      <Box
        flexDirection="row"
        flexWrap="wrap"
        justifyContent="space-between"
        columnGap={1}
      >
        <Box flexShrink={1}>
          <Text>
            <ActivitySprite
              isActive={true}
              activity="running"
              now={now}
              trailingSpace={true}
            />
            <Text bold color="cyan">{stepPrefix} </Text>
            <Text bold color="white">{headerLabel}</Text>
          </Text>
        </Box>
        {cols >= 42 && (
          <Box flexShrink={0}>
            <Text color="gray">Risk: </Text>
            <Text bold color={getRiskColor(riskLevel)}>
              {riskLevel.toLowerCase()}
            </Text>
          </Box>
        )}
      </Box>

      {compactObjective && (
        <Box marginTop={0}>
          <Text wrap="wrap">
            <Text color="gray">Goal: </Text>
            <Text color="white">{compactObjective}</Text>
          </Text>
        </Box>
      )}

      <Box marginTop={0} flexDirection="row" flexWrap="wrap" columnGap={2}>
        {toolName && (
          <Box flexShrink={1}>
            <Text wrap="wrap">
              <Text color={getToolBadgeInfo(toolName).color} bold>
                [{getToolBadgeInfo(toolName).label.toUpperCase()}]{" "}
              </Text>
              <Text bold color="white">{compactInvocation}</Text>
            </Text>
          </Box>
        )}
        {!toolName && command && (
          <Box flexShrink={1}>
            <Text color="yellow" wrap="wrap">
              {symbols.dot} {truncateText(`bash(${sanitizeSingleLine(command) || ""})`, maxContentLen)}
            </Text>
          </Box>
        )}
        {checkpointRequired && (
          <Box flexShrink={0}>
            <Text color="yellow">{symbols.bullet} checkpoint required</Text>
          </Box>
        )}
        {verificationRequired && (
          <Box flexShrink={0}>
            <Text color="cyan">{symbols.bullet} verify required</Text>
          </Box>
        )}
        {durationMs !== undefined && durationMs > 0 && (
          <Box flexShrink={0}>
            <Text color="gray">
              Elapsed:{" "}
              {durationMs >= 1000
                ? `${(durationMs / 1000).toFixed(1)}s`
                : `${durationMs}ms`}
            </Text>
          </Box>
        )}
      </Box>
    </Box>
  );
};
