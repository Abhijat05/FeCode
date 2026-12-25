import React from "react";
import { Box, Text, useStdout } from "ink";
import { ModalChoicePrompt } from "./ModalChoicePrompt.js";
import { getRiskColor } from "./toolBadgingUtils.js";
import { symbols } from "./symbols.js";

export interface ResumeViewProps {
  runId: string;
  status?: string;
  duration?: string;
  originalRequest?: string;
  failureReason?: string;
  workspaceDrift?: string[];
  riskLevel?: string;
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
}

export const ResumeView: React.FC<ResumeViewProps> = ({
  runId,
  status = "FAILED",
  duration,
  originalRequest,
  failureReason,
  workspaceDrift = [],
  riskLevel = "ELEVATED",
  value,
  onChange,
  onSubmit
}) => {
  const { stdout } = useStdout();
  const rows = stdout?.rows ?? 24;
  const maxVisibleDrift = Math.max(2, Math.min(5, rows - 16));
  const visibleDrift = workspaceDrift.slice(0, maxVisibleDrift);
  const hiddenDrift = Math.max(0, workspaceDrift.length - visibleDrift.length);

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
          Historical Run (Resume Request)
        </Text>
      </Box>

      <Box
        marginTop={0}
        flexDirection="row"
        flexWrap="wrap"
        justifyContent="space-between"
        columnGap={2}
      >
        <Box flexShrink={1}>
          <Text wrap="wrap">
            <Text color="gray">ID: </Text>
            <Text color="white" bold>
              {runId}
            </Text>
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text>
            <Text color="gray">Status: </Text>
            <Text
              bold
              color={
                status.toLowerCase() === "completed"
                  ? "green"
                  : status.toLowerCase() === "failed"
                    ? "red"
                    : "yellow"
              }
            >
              {status.toUpperCase()}
            </Text>
            {duration && (
              <Text color="gray">
                {" "}
                {symbols.rail} Duration: {duration}
              </Text>
            )}
          </Text>
        </Box>
      </Box>

      {riskLevel && (
        <Box marginTop={0}>
          <Text>
            <Text color="gray">Risk reassessment: </Text>
            <Text bold color={getRiskColor(riskLevel)}>
              {riskLevel.toUpperCase()}
            </Text>
          </Text>
        </Box>
      )}

      {originalRequest && (
        <Box marginTop={1} flexDirection="column">
          <Text color="gray">Original request:</Text>
          <Text color="white" wrap="wrap">
            {originalRequest}
          </Text>
        </Box>
      )}

      {failureReason && (
        <Box marginTop={1} flexDirection="column">
          <Text color="gray">Failure reason:</Text>
          <Text color="red" wrap="wrap">
            {failureReason}
          </Text>
        </Box>
      )}

      {workspaceDrift.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="gray">Workspace drift:</Text>
          {visibleDrift.map((d, i) => (
            <Box key={`drift-${i}`} marginLeft={2} flexDirection="row">
              <Box flexShrink={0}>
                <Text color="yellow">{symbols.warning} </Text>
              </Box>
              <Box flexShrink={1}>
                <Text color="yellow" wrap="wrap">
                  {d}
                </Text>
              </Box>
            </Box>
          ))}
          {hiddenDrift > 0 && (
            <Box marginLeft={2}>
              <Text color="gray" dimColor>
                {symbols.ellipsis} and {hiddenDrift} more drift item{hiddenDrift === 1 ? "" : "s"}
              </Text>
            </Box>
          )}
        </Box>
      )}

      <ModalChoicePrompt
        note="(Historical approvals/checkpoints must never be reused.)"
        prompt="Resume this task as a new run? [y/N]"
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
    </Box>
  );
};
