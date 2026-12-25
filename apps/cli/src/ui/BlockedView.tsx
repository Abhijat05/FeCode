import React from "react";
import { Box, Text, useStdout } from "ink";
import { ModalChoicePrompt } from "./ModalChoicePrompt.js";
import { symbols } from "./symbols.js";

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
  const { stdout } = useStdout();
  const rows = stdout?.rows ?? 24;
  const maxVisibleSteps = Math.max(2, Math.min(5, rows - 16));
  const visibleSteps = affectedSteps.slice(0, maxVisibleSteps);
  const hiddenSteps = Math.max(0, affectedSteps.length - visibleSteps.length);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="red"
      paddingX={1}
      marginY={rows <= 24 ? 0 : 1}
    >
      <Box marginBottom={0}>
        <Text bold color="red">
          {symbols.warning} Plan execution blocked
        </Text>
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Text color="gray">Reason:</Text>
        <Text color="red" wrap="wrap">
          {reason}
        </Text>
      </Box>

      {affectedSteps.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="gray">Affected steps:</Text>
          {visibleSteps.map((s, i) => (
            <Box key={`aff-${i}`} marginLeft={2} flexDirection="row">
              <Box flexShrink={0}>
                <Text color="gray">{symbols.bullet} </Text>
              </Box>
              <Box flexShrink={1}>
                <Text color="white" wrap="wrap">
                  {s}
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

      {(planId || stepInfo) && (
        <Box marginTop={1} flexDirection="column">
          {stepInfo && (
            <Text wrap="wrap">
              <Text color="gray">Step: </Text>
              <Text color="white">{stepInfo}</Text>
            </Text>
          )}
          {planId && (
            <Text wrap="wrap">
              <Text color="gray">Plan: </Text>
              <Text color="white" bold>
                {planId}
              </Text>
            </Text>
          )}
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
