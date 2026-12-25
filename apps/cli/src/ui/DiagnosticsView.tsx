import React, { useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { symbols } from "./symbols.js";
import { getRiskColor } from "./toolBadgingUtils.js";

export interface DiagnosticsViewProps {
  summary?: {
    runId: string;
    startedAt: number;
    completedAt?: number;
    durationMs?: number;
    finalStatus?: string;
    cwd?: string;
    userRequestSummary?: string;
    activeSkills?: string[];
    initialRiskLevel?: string;
    riskReasons?: string[];
    requiresCheckpoint?: boolean;
    requiresExplicitApproval?: boolean;
    verificationAttempts?: number;
    maxVerificationAttempts?: number;
    recoveryAttempts?: number;
    maxRecoveryAttempts?: number;
    totalPlanSteps?: number;
    completedPlanSteps?: number;
    tools?: Array<{ toolName: string; count?: number; calls?: number }>;
    commands?: Array<{ command: string; exitCode?: number | null }>;
    files?: { modified?: string[]; created?: string[]; deleted?: string[] };
    lifecycleTransitions?: Array<{ from: string; to: string; reason: string }>;
    providerId?: string;
    modelName?: string;
    lastUsedProvider?: string;
    totalModelRequests?: number;
    totalModelRetries?: number;
    fallbackCount?: number;
    averageTtftMs?: number;
    averageModelDurationMs?: number;
    tokenUsage?: {
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
      cachedTokens?: number;
      reasoningTokens?: number;
    };
  };
  formattedOutput?: string;
  terminalRows?: number;
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({
  summary,
  formattedOutput,
  terminalRows
}) => {
  const { stdout } = useStdout();
  const effectiveRows = terminalRows ?? stdout?.rows ?? 24;

  const formattedLines = formattedOutput ? formattedOutput.split(/\r?\n/) : [];
  const maxFormattedLines = Math.max(5, effectiveRows - 10);
  const hasFormattedOverflow =
    Boolean(formattedOutput) && formattedLines.length > maxFormattedLines;
  const maxOffset = Math.max(0, formattedLines.length - maxFormattedLines);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [showAllDetails, setShowAllDetails] = useState(false);
  const safeOffset = Math.max(0, Math.min(scrollOffset, maxOffset));

  useInput(
    (input, key) => {
      if (!hasFormattedOverflow) {
        if (summary && (input === "x" || input === "X")) {
          setShowAllDetails((prev) => !prev);
        }
        return;
      }
      const pageStep = Math.max(1, maxFormattedLines - 2);
      if (key.upArrow || key.leftArrow) {
        setScrollOffset((prev) => Math.max(0, prev - 1));
      } else if (key.downArrow || key.rightArrow) {
        setScrollOffset((prev) => Math.min(maxOffset, prev + 1));
      } else if (key.pageUp) {
        setScrollOffset((prev) => Math.max(0, prev - pageStep));
      } else if (key.pageDown) {
        setScrollOffset((prev) => Math.min(maxOffset, prev + pageStep));
      }
    },
    { isActive: hasFormattedOverflow || Boolean(summary) }
  );

  if (formattedOutput) {
    const visibleLines = hasFormattedOverflow
      ? formattedLines.slice(safeOffset, safeOffset + maxFormattedLines)
      : formattedLines;
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="magenta"
        paddingX={1}
        marginY={1}
      >
        <Box marginBottom={0} justifyContent="space-between">
          <Text bold color="magenta">Diagnostics & Debug Info</Text>
          {hasFormattedOverflow && (
            <Text color="gray">
              Lines {safeOffset + 1}–{Math.min(formattedLines.length, safeOffset + maxFormattedLines)} of {formattedLines.length} [↑/↓ to scroll]
            </Text>
          )}
        </Box>
        {hasFormattedOverflow && safeOffset > 0 && (
          <Text color="gray" dimColor>▲ {safeOffset} earlier line(s)</Text>
        )}
        <Text color="white">{visibleLines.join("\n")}</Text>
        {hasFormattedOverflow && safeOffset + maxFormattedLines < formattedLines.length && (
          <Text color="gray" dimColor>
            ▼ {formattedLines.length - (safeOffset + maxFormattedLines)} more line(s)
          </Text>
        )}
      </Box>
    );
  }

  if (!summary) {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="gray"
        paddingX={1}
        marginY={1}
      >
        <Text color="gray">
          No diagnostic information available for current run. Submit a task or run /runs to inspect past runs.
        </Text>
      </Box>
    );
  }

  const duration =
    summary.durationMs !== undefined
      ? summary.durationMs
      : summary.completedAt && summary.startedAt
        ? summary.completedAt - summary.startedAt
        : undefined;

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="magenta"
      paddingX={1}
      marginY={effectiveRows <= 24 ? 0 : 1}
    >
      <Box marginBottom={0} flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Text wrap="wrap">
          <Text bold color="magenta">Diagnostics: </Text>
          <Text bold color="white">Run: {summary.runId}</Text>
        </Text>
      </Box>

      {/* Run status & plan progress */}
      <Box flexDirection="column" marginTop={1}>
        <Box marginTop={0} flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Text>
            <Text color="gray">Status: </Text>
            <Text
              bold
              color={
                summary.finalStatus === "completed"
                  ? "green"
                  : summary.finalStatus === "failed"
                    ? "red"
                    : "yellow"
              }
            >
              {summary.finalStatus || "running"}
            </Text>
            {duration !== undefined && (
              <Text color="gray"> {symbols.rail} Duration: {Math.max(0, Math.round(duration / 1000))}s</Text>
            )}
          </Text>
        </Box>

        {summary.totalPlanSteps !== undefined && (
          <Box marginTop={0}>
            <Text wrap="wrap">
              <Text color="gray">Plan Steps: </Text>
              <Text color="white">
                {summary.completedPlanSteps ?? 0}/{summary.totalPlanSteps} completed
              </Text>
            </Text>
          </Box>
        )}
      </Box>

      {/* Primary task request & risk */}
      {(summary.userRequestSummary || summary.initialRiskLevel || (summary.activeSkills && summary.activeSkills.length > 0)) && (
        <Box flexDirection="column" marginTop={1}>
          {summary.userRequestSummary && (
            <Box marginTop={0}>
              <Text wrap="wrap">
                <Text color="gray">Request: </Text>
                <Text color="white">
                  {summary.userRequestSummary
                    .replace(/(?:sk-|key-|AIza)[a-zA-Z0-9_-]{8,}/g, "[REDACTED]")
                    .replace(
                      /(?:api[_-]?key|secret|token)[\s:=]+([a-zA-Z0-9_.-]+)/gi,
                      "[REDACTED]"
                    )}
                </Text>
              </Text>
            </Box>
          )}

          {summary.initialRiskLevel && (
            <Box marginTop={0}>
              <Text>
                <Text color="gray">Initial Risk: </Text>
                <Text color={getRiskColor(summary.initialRiskLevel)}>
                  {summary.initialRiskLevel.toUpperCase()}
                </Text>
              </Text>
            </Box>
          )}

          {summary.activeSkills && summary.activeSkills.length > 0 && (
            <Box marginTop={0}>
              <Text wrap="wrap">
                <Text color="gray">Active Skills: </Text>
                <Text color="cyan">{summary.activeSkills.join(", ")}</Text>
              </Text>
            </Box>
          )}
        </Box>
      )}

      {/* Provider, model timing & token telemetry */}
      {(summary.providerId ||
        summary.lastUsedProvider ||
        summary.modelName ||
        summary.totalModelRequests !== undefined ||
        summary.averageTtftMs !== undefined ||
        summary.averageModelDurationMs !== undefined ||
        summary.tokenUsage ||
        summary.verificationAttempts !== undefined ||
        summary.recoveryAttempts !== undefined) && (
        <Box flexDirection="column" marginTop={1}>
          {(summary.providerId || summary.lastUsedProvider || summary.modelName) && (
            <Box marginTop={0}>
              <Text wrap="wrap">
                <Text color="gray">Provider: </Text>
                <Text color="white">
                  {summary.providerId || summary.lastUsedProvider || "unknown"}
                  {summary.modelName ? ` (${summary.modelName})` : ""}
                </Text>
              </Text>
            </Box>
          )}

          {(summary.totalModelRequests !== undefined ||
            summary.averageTtftMs !== undefined ||
            summary.averageModelDurationMs !== undefined) && (
            <Box marginTop={0}>
              <Text wrap="wrap">
                <Text color="gray">Model Timing: </Text>
                <Text color="white">
                  reqs={summary.totalModelRequests ?? 0}, retries={summary.totalModelRetries ?? 0}, fallbacks={summary.fallbackCount ?? 0}
                  {summary.averageTtftMs !== undefined ? `, avg TTFT=${summary.averageTtftMs}ms` : ""}
                  {summary.averageModelDurationMs !== undefined ? `, avg dur=${summary.averageModelDurationMs}ms` : ""}
                </Text>
              </Text>
            </Box>
          )}

          {summary.tokenUsage && (
            <Box marginTop={0}>
              <Text wrap="wrap">
                <Text color="gray">Tokens: </Text>
                <Text color="white">
                  in={summary.tokenUsage.inputTokens ?? 0}, out={summary.tokenUsage.outputTokens ?? 0}, total=
                  {summary.tokenUsage.totalTokens ?? (summary.tokenUsage.inputTokens ?? 0) + (summary.tokenUsage.outputTokens ?? 0)}
                  {summary.tokenUsage.cachedTokens !== undefined ? `, cached=${summary.tokenUsage.cachedTokens}` : ""}
                  {summary.tokenUsage.reasoningTokens !== undefined ? `, reasoning=${summary.tokenUsage.reasoningTokens}` : ""}
                </Text>
              </Text>
            </Box>
          )}

          {summary.verificationAttempts !== undefined && (
            <Box marginTop={0}>
              <Text>
                <Text color="gray">Verification Attempts: </Text>
                <Text color="white">
                  {summary.verificationAttempts}/{summary.maxVerificationAttempts || 3}
                </Text>
              </Text>
            </Box>
          )}

          {summary.recoveryAttempts !== undefined && (
            <Box marginTop={0}>
              <Text>
                <Text color="gray">Recovery Attempts: </Text>
                <Text color="white">
                  {summary.recoveryAttempts}/{summary.maxRecoveryAttempts || 1}
                </Text>
              </Text>
            </Box>
          )}
        </Box>
      )}

      {/* Tools & file operations */}
      {summary.tools && summary.tools.length > 0 && (() => {
        const maxToolsVisible = Math.max(3, Math.min(8, effectiveRows - 16));
        const visibleTools = showAllDetails
          ? summary.tools
          : summary.tools.slice(0, maxToolsVisible);
        const hiddenTools = summary.tools.length - visibleTools.length;
        return (
          <Box flexDirection="column" marginTop={1}>
            <Text color="gray">
              Tool Invocations{showAllDetails ? " [x: collapse]" : ""}:
            </Text>
            {visibleTools.map((t, idx) => (
              <Box key={`diag-tool-${idx}`} marginLeft={2} flexDirection="row">
                <Box flexShrink={0}><Text color="gray">{symbols.bullet} </Text></Box>
                <Box flexShrink={1}>
                  <Text color="white" wrap="wrap">
                    {t.toolName} ({t.count || t.calls || 1})
                  </Text>
                </Box>
              </Box>
            ))}
            {hiddenTools > 0 && (
              <Box marginLeft={2}>
                <Text color="gray">
                  {symbols.ellipsis} and {hiddenTools} more tool{hiddenTools === 1 ? "" : "s"} [x: show all]
                </Text>
              </Box>
            )}
          </Box>
        );
      })()}

      {summary.files && (() => {
        const maxFilesVisible = 4;
        const formatFileGroup = (label: string, files?: string[]) => {
          if (!files || files.length === 0) return null;
          const shown = showAllDetails ? files : files.slice(0, maxFilesVisible);
          const extra = files.length - shown.length;
          return (
            <Box marginLeft={2} flexDirection="row">
              <Box flexShrink={0}><Text color="gray">{symbols.bullet} </Text></Box>
              <Box flexShrink={1}>
                <Text color="white" wrap="wrap">
                  {label}: {shown.join(", ")}
                  {extra > 0 ? ` (${symbols.ellipsis} +${extra} more · x: show all)` : ""}
                </Text>
              </Box>
            </Box>
          );
        };
        return (
          <Box flexDirection="column" marginTop={1}>
            <Text color="gray">File Operations:</Text>
            {formatFileGroup("Modified", summary.files.modified)}
            {formatFileGroup("Created", summary.files.created)}
            {formatFileGroup("Deleted", summary.files.deleted)}
          </Box>
        );
      })()}
    </Box>
  );
};
