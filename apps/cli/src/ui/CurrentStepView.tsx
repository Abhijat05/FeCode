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
  durationMs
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
  const cols = stdout?.columns ?? 80;
  const maxContentLen = Math.max(24, cols - 20);
  const sanitizeSingleLine = (val?: string) =>
    val ? sanitizeUiText(val, { singleLine: true }).replace(/\s+/g, " ").trim() : undefined;
  const headerLabel = truncateText(
    sanitizeSingleLine(title || toolName || command) || "",
    Math.max(24, cols - 32)
  );
  const compactInvocation = truncateText(
    sanitizeSingleLine(formatCompactToolInvocation(toolName || "", target, command)) || "",
    maxContentLen
  );
  const compactObjective = objective
    ? truncateText(sanitizeSingleLine(objective) || "", maxContentLen)
    : undefined;

  return (
    <Box
      flexDirection="column"
      paddingLeft={1}
      marginY={0}
    >
      <Box justifyContent="space-between">
        <Box>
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
        <Box>
          <Text color="gray">Risk: </Text>
          <Text bold color={getRiskColor(riskLevel)}>
            {riskLevel.toLowerCase()}
          </Text>
        </Box>
      </Box>

      {compactObjective && (
        <Box marginTop={0}>
          <Text color="gray">Goal: </Text>
          <Text color="white">{compactObjective}</Text>
        </Box>
      )}

      <Box marginTop={0} flexWrap="wrap">
        {toolName && (
          <Box marginRight={2}>
            <Text color={getToolBadgeInfo(toolName).color} bold>
              [{getToolBadgeInfo(toolName).label.toUpperCase()}]{" "}
            </Text>
            <Text bold color="white">{compactInvocation}</Text>
          </Box>
        )}
        {!toolName && command && (
          <Box marginRight={2}>
            <Text color="yellow">{symbols.dot} {truncateText(`bash(${sanitizeSingleLine(command) || ""})`, maxContentLen)}</Text>
          </Box>
        )}
        {checkpointRequired && (
          <Box marginRight={2}>
            <Text color="yellow">{symbols.bullet} checkpoint required</Text>
          </Box>
        )}
        {verificationRequired && (
          <Box marginRight={2}>
            <Text color="cyan">{symbols.bullet} verify required</Text>
          </Box>
        )}
        {durationMs !== undefined && durationMs > 0 && (
          <Box>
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
