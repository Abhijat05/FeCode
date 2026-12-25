import React from "react";
import { Box, Text, useStdout } from "ink";
import { ModalChoicePrompt } from "./ModalChoicePrompt.js";
import { symbols } from "./symbols.js";

export interface RecoveryStepItem {
  title: string;
  status: "pending" | "running" | "completed" | "failed";
}

export interface RecoveryViewProps {
  strategy?: string;
  steps?: RecoveryStepItem[];
  verificationStatus?: "PASSED" | "FAILED" | "PENDING" | string;
  workspaceStatus?: "CONSISTENT" | "INCONSISTENT" | string;
  outcome?:
    | "RECOVERED"
    | "RECOVERED_WITH_CHANGES"
    | "STILL_BLOCKED"
    | "FAILED"
    | "CANCELLED"
    | string;
  blockers?: string[];
  remainingStepsCount?: number;
  isAwaitingContinuation?: boolean;
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
}

export const RecoveryView: React.FC<RecoveryViewProps> = ({
  strategy = "checkpoint_restore",
  steps = [],
  verificationStatus,
  workspaceStatus,
  outcome,
  blockers = [],
  remainingStepsCount,
  isAwaitingContinuation = false,
  value,
  onChange,
  onSubmit
}) => {
  const { stdout } = useStdout();
  const rows = stdout?.rows ?? 24;
  const maxVisibleList = Math.max(2, Math.min(5, rows - 16));
  const visibleSteps = steps.slice(0, maxVisibleList);
  const hiddenSteps = Math.max(0, steps.length - visibleSteps.length);
  const visibleBlockers = blockers.slice(0, maxVisibleList);
  const hiddenBlockers = Math.max(0, blockers.length - visibleBlockers.length);

  const isStillBlocked = outcome?.toUpperCase() === "STILL_BLOCKED";
  const hasSummary = Boolean(outcome || verificationStatus || workspaceStatus);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="yellow"
      paddingX={1}
      marginY={rows <= 24 ? 0 : 1}
    >
      <Box marginBottom={0}>
        <Text bold color="yellow">
          Recovery ({strategy})
        </Text>
      </Box>

      {/* Primary outcome & verification summary */}
      {hasSummary && (
        <Box flexDirection="column" marginTop={1}>
          {outcome && (
            <Box marginTop={0}>
              <Text>
                <Text color="gray">Outcome: </Text>
                <Text
                  color={
                    outcome.toUpperCase() === "RECOVERED" ||
                    outcome.toUpperCase() === "RECOVERED_WITH_CHANGES"
                      ? "green"
                      : "red"
                  }
                  bold
                >
                  {outcome.toUpperCase()}
                </Text>
              </Text>
            </Box>
          )}
          {verificationStatus && (
            <Box marginTop={0}>
              <Text>
                <Text color="gray">Verification: </Text>
                <Text
                  color={verificationStatus.toUpperCase() === "PASSED" ? "green" : "red"}
                  bold
                >
                  {verificationStatus.toUpperCase()}
                </Text>
              </Text>
            </Box>
          )}
          {workspaceStatus && (
            <Box marginTop={0}>
              <Text>
                <Text color="gray">Workspace: </Text>
                <Text
                  color={workspaceStatus.toUpperCase() === "CONSISTENT" ? "green" : "yellow"}
                  bold
                >
                  {workspaceStatus.toUpperCase()}
                </Text>
              </Text>
            </Box>
          )}
        </Box>
      )}

      {/* Recovery Steps */}
      {steps.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          {visibleSteps.map((s, idx) => (
            <Box key={`rec-step-${idx}`} flexDirection="row">
              <Box flexShrink={0}>
                <Text
                  color={
                    s.status === "completed"
                      ? "green"
                      : s.status === "failed"
                        ? "red"
                        : "yellow"
                  }
                >
                  {s.status === "completed"
                    ? symbols.check
                    : s.status === "failed"
                      ? symbols.fail
                      : symbols.dot}{" "}
                </Text>
              </Box>
              <Box flexShrink={1}>
                <Text color="white" wrap="wrap">
                  {s.title}
                </Text>
              </Box>
            </Box>
          ))}
          {hiddenSteps > 0 && (
            <Box marginLeft={2}>
              <Text color="gray" dimColor>
                {symbols.ellipsis} and {hiddenSteps} more step{hiddenSteps === 1 ? "" : "s"}
              </Text>
            </Box>
          )}
        </Box>
      )}

      {/* Mutually exclusive primary modal prompts */}
      {isStillBlocked ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color="red">
            {symbols.warning} Recovery still blocked.
          </Text>
          {blockers.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="gray">Blockers:</Text>
              {visibleBlockers.map((b, i) => (
                <Box key={`rec-b-${i}`} marginLeft={2} flexDirection="row">
                  <Box flexShrink={0}>
                    <Text color="red">{symbols.bullet} </Text>
                  </Box>
                  <Box flexShrink={1}>
                    <Text color="red" wrap="wrap">
                      {b}
                    </Text>
                  </Box>
                </Box>
              ))}
              {hiddenBlockers > 0 && (
                <Box marginLeft={2}>
                  <Text color="gray" dimColor>
                    {symbols.ellipsis} and {hiddenBlockers} more blocker{hiddenBlockers === 1 ? "" : "s"}
                  </Text>
                </Box>
              )}
            </Box>
          )}
          <ModalChoicePrompt
            options={[
              { key: "r", label: "Replan", color: "cyan" },
              { key: "c", label: "Re-check", color: "green" },
              { key: "x", label: "Cancel (Default)", color: "gray" }
            ]}
            defaultKey="x"
            value={value}
            onChange={onChange}
            onSubmit={onSubmit}
          />
        </Box>
      ) : isAwaitingContinuation ? (
        <ModalChoicePrompt
          prompt={
            remainingStepsCount !== undefined && remainingStepsCount > 0
              ? `Continue remaining ${remainingStepsCount} plan step(s)? [y/N]`
              : "Continue remaining plan steps? [y/N]"
          }
          options={[
            { key: "y", label: "Yes", color: "green" },
            { key: "n", label: "No (Default)", color: "red" }
          ]}
          defaultKey="n"
          choiceLabel="Choice [N]:"
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
        />
      ) : (
        <ModalChoicePrompt
          prompt="Proceed with recovery? [y/N]"
          options={[
            { key: "y", label: "Yes", color: "green" },
            { key: "n", label: "No (Default)", color: "red" }
          ]}
          defaultKey="n"
          choiceLabel="Choice [N]:"
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
        />
      )}
    </Box>
  );
};
