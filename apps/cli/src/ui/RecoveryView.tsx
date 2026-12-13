import React from "react";
import { Box, Text } from "ink";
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
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="yellow"
      paddingX={1}
      marginY={1}
    >
      <Box marginBottom={0}>
        <Text bold color="yellow">
          Recovery ({strategy})
        </Text>
      </Box>

      {/* Recovery Steps */}
      {steps.length > 0 && (
        <Box flexDirection="column" marginTop={0}>
          {steps.map((s, idx) => (
            <Box key={`rec-step-${idx}`}>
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
              <Text color="white">{s.title}</Text>
            </Box>
          ))}
        </Box>
      )}

      {/* Verification & Workspace status */}
      {verificationStatus && (
        <Box marginTop={0}>
          <Text color="gray">Verification: </Text>
          <Text
            color={verificationStatus.toUpperCase() === "PASSED" ? "green" : "red"}
            bold
          >
            {verificationStatus.toUpperCase()}
          </Text>
        </Box>
      )}

      {workspaceStatus && (
        <Box marginTop={0}>
          <Text color="gray">Workspace: </Text>
          <Text
            color={workspaceStatus.toUpperCase() === "CONSISTENT" ? "green" : "yellow"}
            bold
          >
            {workspaceStatus.toUpperCase()}
          </Text>
        </Box>
      )}

      {outcome && (
        <Box marginTop={0}>
          <Text color="gray">Outcome: </Text>
          <Text
            color={
              outcome.toUpperCase() === "RECOVERED" || outcome.toUpperCase() === "RECOVERED_WITH_CHANGES"
                ? "green"
                : "red"
            }
            bold
          >
            {outcome.toUpperCase()}
          </Text>
        </Box>
      )}

      {/* Initial Recovery Approval Prompt */}
      {!isAwaitingContinuation && outcome?.toUpperCase() !== "STILL_BLOCKED" && (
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

      {/* Continuation Prompt */}
      {isAwaitingContinuation && (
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
      )}

      {/* Still Blocked Prompt */}
      {outcome?.toUpperCase() === "STILL_BLOCKED" && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="red">
            {symbols.warning} Recovery still blocked.
          </Text>
          {blockers.length > 0 && (
            <Box flexDirection="column" marginTop={0}>
              <Text color="gray">Blockers:</Text>
              {blockers.map((b, i) => (
                <Text key={`rec-b-${i}`} color="red">
                  {"  "}{symbols.bullet} {b}
                </Text>
              ))}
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
      )}
    </Box>
  );
};
