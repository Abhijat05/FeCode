import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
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
  const effectiveRows =
    terminalRows ??
    (typeof process !== "undefined" && process.stdout?.rows
      ? process.stdout.rows
      : 24);

  const formattedLines = formattedOutput ? formattedOutput.split(/\r?\n/) : [];
  const maxFormattedLines = Math.max(5, effectiveRows - 10);
  const hasFormattedOverflow =
    Boolean(formattedOutput) && formattedLines.length > maxFormattedLines;
  const maxOffset = Math.max(0, formattedLines.length - maxFormattedLines);
  const [scrollOffset, setScrollOffset] = useState(0);
  const safeOffset = Math.max(0, Math.min(scrollOffset, maxOffset));

  useInput(
    (_input, key) => {
      if (!hasFormattedOverflow) return;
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
    { isActive: hasFormattedOverflow }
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
      marginY={1}
    >
      <Box marginBottom={0}>
        <Text bold color="magenta">Diagnostics: </Text>
        <Text bold color="white">Run: {summary.runId}</Text>
      </Box>

      <Box marginTop={0}>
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
          <Text color="gray"> | Duration: {Math.max(0, Math.round(duration / 1000))}s</Text>
        )}
      </Box>

      {summary.totalPlanSteps !== undefined && (
        <Box marginTop={0}>
          <Text color="gray">Plan Steps: </Text>
          <Text color="white">
            {summary.completedPlanSteps ?? 0}/{summary.totalPlanSteps} completed
          </Text>
        </Box>
      )}

      {(summary.providerId || summary.lastUsedProvider || summary.modelName) && (
        <Box marginTop={0}>
          <Text color="gray">Provider: </Text>
          <Text color="white">
            {summary.providerId || summary.lastUsedProvider || "unknown"}
            {summary.modelName ? ` (${summary.modelName})` : ""}
          </Text>
        </Box>
      )}

      {(summary.totalModelRequests !== undefined ||
        summary.averageTtftMs !== undefined ||
        summary.averageModelDurationMs !== undefined) && (
        <Box marginTop={0}>
          <Text color="gray">Model Timing: </Text>
          <Text color="white">
            reqs={summary.totalModelRequests ?? 0}, retries={summary.totalModelRetries ?? 0}, fallbacks={summary.fallbackCount ?? 0}
            {summary.averageTtftMs !== undefined ? `, avg TTFT=${summary.averageTtftMs}ms` : ""}
            {summary.averageModelDurationMs !== undefined ? `, avg dur=${summary.averageModelDurationMs}ms` : ""}
          </Text>
        </Box>
      )}

      {summary.tokenUsage && (
        <Box marginTop={0}>
          <Text color="gray">Tokens: </Text>
          <Text color="white">
            in={summary.tokenUsage.inputTokens ?? 0}, out={summary.tokenUsage.outputTokens ?? 0}, total=
            {summary.tokenUsage.totalTokens ?? (summary.tokenUsage.inputTokens ?? 0) + (summary.tokenUsage.outputTokens ?? 0)}
            {summary.tokenUsage.cachedTokens !== undefined ? `, cached=${summary.tokenUsage.cachedTokens}` : ""}
            {summary.tokenUsage.reasoningTokens !== undefined ? `, reasoning=${summary.tokenUsage.reasoningTokens}` : ""}
          </Text>
        </Box>
      )}

      {summary.userRequestSummary && (
        <Box marginTop={0}>
          <Text color="gray">Request: </Text>
          <Text color="white">
            {summary.userRequestSummary
              .replace(/(?:sk-|key-|AIza)[a-zA-Z0-9_-]{8,}/g, "[REDACTED]")
              .replace(
                /(?:api[_-]?key|secret|token)[\s:=]+([a-zA-Z0-9_.-]+)/gi,
                "[REDACTED]"
              )}
          </Text>
        </Box>
      )}

      {summary.initialRiskLevel && (
        <Box marginTop={0}>
          <Text color="gray">Initial Risk: </Text>
          <Text color={getRiskColor(summary.initialRiskLevel)}>
            {summary.initialRiskLevel.toUpperCase()}
          </Text>
        </Box>
      )}

      {summary.activeSkills && summary.activeSkills.length > 0 && (
        <Box marginTop={0}>
          <Text color="gray">Active Skills: </Text>
          <Text color="cyan">{summary.activeSkills.join(", ")}</Text>
        </Box>
      )}

      {summary.verificationAttempts !== undefined && (
        <Box marginTop={0}>
          <Text color="gray">Verification Attempts: </Text>
          <Text color="white">
            {summary.verificationAttempts}/{summary.maxVerificationAttempts || 3}
          </Text>
        </Box>
      )}

      {summary.recoveryAttempts !== undefined && (
        <Box marginTop={0}>
          <Text color="gray">Recovery Attempts: </Text>
          <Text color="white">
            {summary.recoveryAttempts}/{summary.maxRecoveryAttempts || 1}
          </Text>
        </Box>
      )}

      {summary.tools && summary.tools.length > 0 && (() => {
        const maxToolsVisible = Math.max(3, Math.min(8, effectiveRows - 16));
        const visibleTools = summary.tools.slice(0, maxToolsVisible);
        const hiddenTools = summary.tools.length - visibleTools.length;
        return (
          <Box flexDirection="column" marginTop={0}>
            <Text color="gray">Tool Invocations:</Text>
            {visibleTools.map((t, idx) => (
              <Text key={`diag-tool-${idx}`} color="white">
                {"  "}• {t.toolName} ({t.count || t.calls || 1})
              </Text>
            ))}
            {hiddenTools > 0 && (
              <Text color="gray">
                {"  "}
                {symbols.ellipsis} and {hiddenTools} more tool{hiddenTools === 1 ? "" : "s"}
              </Text>
            )}
          </Box>
        );
      })()}

      {summary.files && (() => {
        const maxFilesVisible = 4;
        const formatFileGroup = (label: string, files?: string[]) => {
          if (!files || files.length === 0) return null;
          const shown = files.slice(0, maxFilesVisible);
          const extra = files.length - shown.length;
          return (
            <Text color="white">
              {"  "}• {label}: {shown.join(", ")}
              {extra > 0 ? ` (${symbols.ellipsis} +${extra} more)` : ""}
            </Text>
          );
        };
        return (
          <Box flexDirection="column" marginTop={0}>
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
