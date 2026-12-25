import React, { useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { symbols } from "./symbols.js";
import { PlanView, type PlanStepItem } from "./PlanView.js";
import { getToolBadgeInfo } from "./toolBadgingUtils.js";

export interface ExecutionViewProps {
  runId?: string;
  status?: string;
  userRequest?: string;
  activePlan?: {
    planId?: string;
    objective?: string;
    summary?: string;
    status?: string;
    riskLevel?: string;
    steps?: PlanStepItem[];
    completedStepsCount?: number;
    totalStepsCount?: number;
  };
  activeTool?: {
    toolName: string;
    target?: string;
    callId?: string;
  };
  activeVerification?: {
    command: string;
    attempt?: number;
  };
  activeRecovery?: {
    strategy: string;
    recoveryId?: string;
  };
  streamedOutput?: string;
  completionSummary?: {
    status?: string;
    completedFiles?: string[];
    verifiedCommands?: string[];
    completedRequirements?: string[];
    remainingRequirements?: string[];
    blockedReason?: string;
  };
  error?: string;
}

export const ExecutionView: React.FC<ExecutionViewProps> = ({
  runId,
  status = "idle",
  userRequest,
  activePlan,
  activeTool,
  activeVerification,
  activeRecovery,
  streamedOutput,
  completionSummary,
  error
}) => {
  const { stdout } = useStdout();
  const rows = stdout?.rows ?? 24;
  const [outputExpanded, setOutputExpanded] = useState(false);
  const [outputScrollOffset, setOutputScrollOffset] = useState<number | null>(null);

  const outputLines = React.useMemo(
    () => (streamedOutput ? streamedOutput.split(/\r?\n/) : []),
    [streamedOutput]
  );
  const collapsedCap = 15;
  const maxVisibleWindow = outputExpanded
    ? Math.max(collapsedCap, rows - 6)
    : collapsedCap;
  const maxScrollOffset = Math.max(0, outputLines.length - maxVisibleWindow);

  useInput((input, key) => {
    if (!streamedOutput || outputLines.length <= collapsedCap) return;
    if (input === "o" || input === "O") {
      setOutputExpanded((prev) => !prev);
      setOutputScrollOffset(null);
      return;
    }
    if (key.upArrow || key.pageUp) {
      const step = key.pageUp ? Math.max(1, maxVisibleWindow - 2) : 1;
      setOutputScrollOffset((prev) => {
        const base = prev === null ? maxScrollOffset : prev;
        return Math.max(0, base - step);
      });
    } else if (key.downArrow || key.pageDown) {
      const step = key.pageDown ? Math.max(1, maxVisibleWindow - 2) : 1;
      setOutputScrollOffset((prev) => {
        const base = prev === null ? maxScrollOffset : prev;
        return Math.min(maxScrollOffset, base + step);
      });
    }
  });

  return (
    <Box flexDirection="column" marginY={0}>
      {/* Active Run Header */}
      {runId && (
        <Box marginBottom={0} flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Box flexShrink={0}>
            <Text>
              <Text color="gray">Run: </Text>
              <Text color="white" bold>{runId.slice(0, 16)}</Text>
            </Text>
          </Box>
          <Box flexShrink={0}>
            <Text>
              <Text color="gray">{symbols.rule} Status: </Text>
              <Text
                bold
                color={
                  status === "executing"
                    ? "green"
                    : status === "completed"
                      ? "green"
                      : status === "failed"
                        ? "red"
                        : status === "blocked"
                          ? "red"
                          : "cyan"
                }
              >
                {status.toLowerCase()}
              </Text>
            </Text>
          </Box>
        </Box>
      )}

      {/* User Request */}
      {userRequest && (
        <Box marginBottom={1}>
          <Text wrap="wrap">
            <Text color="gray">Task: </Text>
            <Text color="white">{userRequest}</Text>
          </Text>
        </Box>
      )}

      {/* Active Plan rendering */}
      {activePlan && activePlan.steps && activePlan.steps.length > 0 && (
        <PlanView
          planId={activePlan.planId}
          objective={activePlan.objective}
          summary={activePlan.summary}
          status={activePlan.status}
          riskLevel={activePlan.riskLevel}
          steps={activePlan.steps}
          completedCount={activePlan.completedStepsCount}
          totalCount={activePlan.totalStepsCount}
        />
      )}

      {/* Active Tool Activity — compact single-line activity stream */}
      {activeTool && (
        <Box marginY={0} flexDirection="row">
          <Text color={getToolBadgeInfo(activeTool.toolName).color}>{symbols.dot} </Text>
          <Text bold color="white">{activeTool.toolName}</Text>
          {activeTool.target && (
            <Text color="cyan">({activeTool.target})</Text>
          )}
        </Box>
      )}

      {/* Active Verification Activity — compact borderless activity stream */}
      {activeVerification && (
        <Box marginY={0} flexDirection="row">
          <Text bold color="cyan">{symbols.verifying} </Text>
          <Text bold color="cyan">verifying: </Text>
          <Text bold color="white">{activeVerification.command}</Text>
          {activeVerification.attempt !== undefined && (
            <Text color="gray"> (attempt {activeVerification.attempt})</Text>
          )}
        </Box>
      )}

      {/* Active Recovery Activity — compact borderless activity stream */}
      {activeRecovery && (
        <Box marginY={0} flexDirection="row">
          <Text bold color="yellow">⟳ </Text>
          <Text bold color="yellow">recovery: </Text>
          <Text bold color="white">{activeRecovery.strategy}</Text>
        </Box>
      )}

      {/* Live Streamed Command / Process Output — borderless with per-line left rail & scroll/expand */}
      {streamedOutput && (() => {
        const isOverflowing = outputLines.length > collapsedCap;
        const effectiveOffset =
          outputScrollOffset === null
            ? maxScrollOffset
            : Math.min(outputScrollOffset, maxScrollOffset);
        const visibleLines = isOverflowing
          ? outputLines.slice(effectiveOffset, effectiveOffset + maxVisibleWindow)
          : outputLines;
        const hiddenAbove = effectiveOffset;
        const hiddenBelow = Math.max(0, outputLines.length - (effectiveOffset + visibleLines.length));

        return (
          <Box
            marginY={1}
            flexDirection="column"
          >
            <Box marginBottom={0} flexDirection="row" flexWrap="wrap" columnGap={1}>
              <Text color="gray" dimColor>
                {symbols.rule} Command Output{" "}
                {isOverflowing
                  ? `(${hiddenAbove > 0 ? `${hiddenAbove} earlier` : ""}${hiddenAbove > 0 && hiddenBelow > 0 ? ", " : ""}${hiddenBelow > 0 ? `${hiddenBelow} below` : ""}${(hiddenAbove > 0 || hiddenBelow > 0) ? " · " : ""}[o] ${outputExpanded ? "collapse" : "expand"} · ↑/↓ scroll) `
                  : ""}
                {symbols.rule}
              </Text>
            </Box>
            <Box flexDirection="column">
              {visibleLines.map((line, i) => (
                <Box key={`out-line-${effectiveOffset + i}`} flexDirection="row">
                  <Box flexShrink={0}>
                    <Text color="gray" dimColor>{symbols.rail} </Text>
                  </Box>
                  <Box flexShrink={1}>
                    <Text color="white" wrap="wrap">{line}</Text>
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        );
      })()}

      {/* Completion Summary — borderless inline summary */}
      {completionSummary && (
        <Box
          marginY={1}
          flexDirection="column"
        >
          <Box>
            <Text
              bold
              color={completionSummary.status === "completed" ? "green" : "red"}
            >
              {completionSummary.status === "completed"
                ? `${symbols.tick} Task complete`
                : `${symbols.warning} Task blocked`}
              {completionSummary.completedFiles && completionSummary.completedFiles.length > 0 && (
                <Text color="gray"> {symbols.rule} {completionSummary.completedFiles.length} file{completionSummary.completedFiles.length > 1 ? "s" : ""} changed</Text>
              )}
            </Text>
          </Box>
          {completionSummary.completedFiles &&
            completionSummary.completedFiles.length > 0 && (
              <Box flexDirection="column" marginTop={1}>
                {completionSummary.completedFiles.map((f, i) => (
                  <Box key={`cf-${i}`} marginLeft={2} flexDirection="row">
                    <Box flexShrink={0}><Text color="gray">{symbols.bullet} </Text></Box>
                    <Box flexShrink={1}><Text color="white" wrap="wrap">{f}</Text></Box>
                  </Box>
                ))}
              </Box>
            )}
          {completionSummary.verifiedCommands &&
            completionSummary.verifiedCommands.length > 0 && (
              <Box flexDirection="column" marginTop={1}>
                <Text color="gray">Verified:</Text>
                {completionSummary.verifiedCommands.map((c, i) => (
                  <Box key={`vc-${i}`} marginLeft={2} flexDirection="row">
                    <Box flexShrink={0}><Text color="gray">{symbols.bullet} </Text></Box>
                    <Box flexShrink={1}><Text color="white" wrap="wrap">{c}</Text></Box>
                  </Box>
                ))}
              </Box>
            )}
          {completionSummary.blockedReason && (
            <Box marginTop={1}>
              <Text color="red" wrap="wrap">Reason: {completionSummary.blockedReason}</Text>
            </Box>
          )}
          {completionSummary.remainingRequirements &&
            completionSummary.remainingRequirements.length > 0 && (
              <Box flexDirection="column" marginTop={1}>
                <Text color="yellow">Remaining:</Text>
                {completionSummary.remainingRequirements.map((r, i) => (
                  <Box key={`rr-${i}`} marginLeft={2} flexDirection="row">
                    <Box flexShrink={0}><Text color="yellow">{symbols.bullet} </Text></Box>
                    <Box flexShrink={1}><Text color="white" wrap="wrap">{r}</Text></Box>
                  </Box>
                ))}
              </Box>
            )}
        </Box>
      )}

      {/* Error Output — clean borderless */}
      {error && (
        <Box
          marginY={1}
          flexDirection="column"
        >
          <Text bold color="red">{symbols.cross} Error: {error}</Text>
        </Box>
      )}
    </Box>
  );
};
