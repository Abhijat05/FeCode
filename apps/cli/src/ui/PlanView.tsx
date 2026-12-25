import React, { useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { symbols } from "./symbols.js";
import { PlanStep } from "./PlanStep.js";
import { ProgressBar } from "./ProgressBar.js";
import { getRiskColor } from "./toolBadgingUtils.js";
import { truncateText } from "./AppShell.js";

export interface PlanStepItem {
  stepId: string;
  order: number;
  title: string;
  objective?: string;
  status: string;
  riskLevel?: string;
  dependencies?: string[];
  checkpointRequired?: boolean;
  verificationRequired?: boolean;
  durationMs?: number;
  error?: string;
}

export interface PlanViewProps {
  planId?: string;
  objective?: string;
  summary?: string;
  status?: string;
  riskLevel?: string;
  steps?: PlanStepItem[];
  completedCount?: number;
  totalCount?: number;
  formattedOutput?: string;
  terminalRows?: number;
}

export const PlanView: React.FC<PlanViewProps> = ({
  objective,
  summary,
  status = "ready",
  riskLevel,
  steps = [],
  completedCount,
  totalCount,
  formattedOutput,
  terminalRows
}) => {
  const { stdout } = useStdout();
  const effectiveRows = terminalRows ?? stdout?.rows ?? 24;
  const cols = stdout?.columns ?? 80;

  const formattedLines = formattedOutput ? formattedOutput.split(/\r?\n/) : [];
  const maxFormattedLines = Math.max(5, effectiveRows - 10);
  const hasFormattedOverflow =
    Boolean(formattedOutput) && formattedLines.length > maxFormattedLines;

  const maxVisibleSteps = Math.max(3, effectiveRows - 12);
  const hasStepsOverflow = !formattedOutput && steps.length > maxVisibleSteps;

  const [scrollOffset, setScrollOffset] = useState<number>(() => {
    if (!formattedOutput && steps.length > maxVisibleSteps) {
      const activeIdx = steps.findIndex(
        (s) => s.status === "in_progress" || s.status === "executing"
      );
      if (activeIdx >= maxVisibleSteps) {
        return Math.min(
          Math.max(0, activeIdx - Math.floor(maxVisibleSteps / 2)),
          steps.length - maxVisibleSteps
        );
      }
    }
    return 0;
  });

  const maxOffset = formattedOutput
    ? Math.max(0, formattedLines.length - maxFormattedLines)
    : Math.max(0, steps.length - maxVisibleSteps);
  const safeOffset = Math.max(0, Math.min(scrollOffset, maxOffset));

  useInput(
    (_input, key) => {
      if (!hasFormattedOverflow && !hasStepsOverflow) return;
      const pageStep = formattedOutput ? Math.max(1, maxFormattedLines - 2) : Math.max(1, maxVisibleSteps - 1);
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
    { isActive: hasFormattedOverflow || hasStepsOverflow }
  );

  if (formattedOutput) {
    const visibleLines = hasFormattedOverflow
      ? formattedLines.slice(safeOffset, safeOffset + maxFormattedLines)
      : formattedLines;
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="blue"
        paddingX={1}
        marginY={1}
      >
        <Box marginBottom={0} justifyContent="space-between">
          <Text bold color="blue">Task Plan</Text>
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

  const total = totalCount ?? steps.length;
  const completed =
    completedCount ?? steps.filter((s) => s.status === "completed").length;

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="blue"
      paddingX={1}
      marginY={effectiveRows <= 24 ? 0 : 1}
    >
      <Box
        flexDirection="row"
        flexWrap="wrap"
        justifyContent="space-between"
        columnGap={2}
        marginBottom={0}
      >
        <Box flexShrink={1}>
          <Text wrap="wrap">
            <Text bold color="blue">
              Plan:{" "}
            </Text>
            <Text bold color="white">
              {truncateText(objective || summary || "Task Plan", Math.max(20, cols - 34))}
            </Text>
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text>
            {riskLevel && (
              <Text color={getRiskColor(riskLevel)}>
                {riskLevel.toLowerCase()} {symbols.rule}{" "}
              </Text>
            )}
            <Text color="gray">
              {completed}/{total} {symbols.rule} Status:{" "}
            </Text>
            <Text bold color="cyan">
              {status.toLowerCase()}
            </Text>
          </Text>
        </Box>
      </Box>

      {/* Deterministic Unicode Progress Bar */}
      <Box marginY={0}>
        <ProgressBar
          completed={completed}
          total={total}
          width={Math.min(24, Math.max(8, cols - 28))}
        />
      </Box>

      {steps.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          {hasStepsOverflow && safeOffset > 0 && (
            <Text color="gray" dimColor>
              ▲ {safeOffset} earlier step{safeOffset === 1 ? "" : "s"} [↑/↓ or PgUp/PgDn to scroll]
            </Text>
          )}
          {(hasStepsOverflow
            ? steps.slice(safeOffset, safeOffset + maxVisibleSteps)
            : steps
          ).map((step, idx) => (
            <PlanStep
              key={step.stepId || `step-${safeOffset + idx}`}
              stepIndex={step.order || safeOffset + idx + 1}
              totalSteps={total}
              title={step.title}
              status={step.status}
              riskLevel={step.riskLevel}
              dependencies={step.dependencies}
              checkpointRequired={step.checkpointRequired}
              verificationRequired={step.verificationRequired}
              durationMs={step.durationMs}
              error={step.error}
              objective={step.objective}
            />
          ))}
          {hasStepsOverflow && safeOffset + maxVisibleSteps < steps.length && (
            <Text color="gray" dimColor>
              ▼ {steps.length - (safeOffset + maxVisibleSteps)} more step
              {steps.length - (safeOffset + maxVisibleSteps) === 1 ? "" : "s"} [↑/↓ or PgUp/PgDn to scroll]
            </Text>
          )}
        </Box>
      ) : (
        <Box marginTop={1}>
          <Text color="gray">No steps defined in this plan.</Text>
        </Box>
      )}
    </Box>
  );
};
