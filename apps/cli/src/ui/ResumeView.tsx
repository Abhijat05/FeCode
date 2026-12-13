import React from "react";
import { Box, Text } from "ink";
import { ModalChoicePrompt } from "./ModalChoicePrompt.js";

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
  const getRiskColor = (risk: string) => {
    switch (risk.toLowerCase()) {
      case "critical":
        return "red";
      case "elevated":
      case "high":
        return "yellow";
      case "low":
        return "green";
      case "normal":
      default:
        return "cyan";
    }
  };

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
          Historical Run (Resume Request)
        </Text>
      </Box>

      <Box marginTop={0} justifyContent="space-between">
        <Box>
          <Text color="gray">ID: </Text>
          <Text color="white" bold>
            {runId}
          </Text>
        </Box>
        <Box>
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
          {duration && <Text color="gray"> | Duration: {duration}</Text>}
        </Box>
      </Box>

      {originalRequest && (
        <Box marginTop={0} flexDirection="column">
          <Text color="gray">Original request:</Text>
          <Text color="white" wrap="wrap">{originalRequest}</Text>
        </Box>
      )}

      {failureReason && (
        <Box marginTop={0} flexDirection="column">
          <Text color="gray">Failure reason:</Text>
          <Text color="red" wrap="wrap">{failureReason}</Text>
        </Box>
      )}

      {workspaceDrift.length > 0 && (
        <Box flexDirection="column" marginTop={0}>
          <Text color="gray">Workspace drift:</Text>
          {workspaceDrift.map((d, i) => (
            <Text key={`drift-${i}`} color="yellow" wrap="wrap">
              {"  "}⚠ {d}
            </Text>
          ))}
        </Box>
      )}

      {riskLevel && (
        <Box marginTop={0}>
          <Text color="gray">Risk reassessment: </Text>
          <Text bold color={getRiskColor(riskLevel)}>
            {riskLevel.toUpperCase()}
          </Text>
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
