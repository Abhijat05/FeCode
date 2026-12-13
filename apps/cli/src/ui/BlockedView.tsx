import React from "react";
import { Box, Text } from "ink";
import { ModalChoicePrompt } from "./ModalChoicePrompt.js";

export interface BlockedViewProps {
  planId?: string;
  stepInfo?: string;
  reason?: string;
  affectedSteps?: string[];
  isReconciliation?: boolean;
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
}

export const BlockedView: React.FC<BlockedViewProps> = ({
  planId,
  stepInfo,
  reason = "Workspace changed since approval.",
  affectedSteps = [],
  isReconciliation = false,
  value,
  onChange,
  onSubmit
}) => {
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="red"
      paddingX={1}
      marginY={1}
    >
      <Box marginBottom={0}>
        <Text bold color="red">
          ⚠ Plan execution blocked
        </Text>
      </Box>

      {planId && (
        <Box marginTop={0}>
          <Text color="gray">Plan: </Text>
          <Text color="white" bold>
            {planId}
          </Text>
        </Box>
      )}

      {stepInfo && (
        <Box marginTop={0}>
          <Text color="gray">Step: </Text>
          <Text color="white">{stepInfo}</Text>
        </Box>
      )}

      <Box marginTop={0} flexDirection="column">
        <Text color="gray">Reason:</Text>
        <Text color="red">{reason}</Text>
      </Box>

      {affectedSteps.length > 0 && (
        <Box flexDirection="column" marginTop={0}>
          <Text color="gray">Affected steps:</Text>
          {affectedSteps.map((s, i) => (
            <Text key={`aff-${i}`} color="white">
              {"  "}• {s}
            </Text>
          ))}
        </Box>
      )}

      <ModalChoicePrompt
        prompt="What action would you like to take?"
        options={
          isReconciliation
            ? [
                { key: "r", label: "Recover from checkpoint", color: "yellow" },
                { key: "p", label: "Replan", color: "cyan" },
                { key: "x", label: "Cancel (Default)", color: "gray" }
              ]
            : [
                { key: "c", label: "Continue", color: "green" },
                { key: "r", label: "Replan", color: "cyan" },
                { key: "x", label: "Cancel (Default)", color: "gray" }
              ]
        }
        defaultKey="x"
        value={value}
        onChange={onChange}
        onSubmit={onSubmit}
      />
    </Box>
  );
};
