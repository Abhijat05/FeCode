import React from "react";
import { Box, Text, useStdout } from "ink";
import type { ExecutionMode } from "@fecode/agent";
import { symbols } from "./symbols.js";
import { createRule } from "./AppShell.js";
import { EnhancedTextInput } from "./EnhancedTextInput.js";
import { CommandPalette } from "./CommandPalette.js";
import type { CommandDef } from "../commands.js";

export interface TaskInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  isDisabled?: boolean;
  placeholder?: string;
  label?: string;
  pendingQuery?: string | null;
  suggestions?: CommandDef[];
  selectedSuggestion?: number;
  maxSuggestionsVisible?: number;
  columns?: number;
  executionMode?: ExecutionMode;
  showDefaultModeNotice?: boolean;
}

export const TaskInput: React.FC<TaskInputProps> = ({
  value,
  onChange,
  onSubmit,
  isDisabled = false,
  placeholder = "Describe task or type /help...",
  label,
  pendingQuery,
  suggestions,
  selectedSuggestion = 0,
  maxSuggestionsVisible,
  columns: explicitColumns,
  executionMode,
  showDefaultModeNotice = false
}) => {
  const { stdout } = useStdout();
  const cols = explicitColumns ?? stdout?.columns ?? 80;
  const separator = createRule(cols, 80, 2);

  const renderModeStrip = () => {
    if (!executionMode || (suggestions && suggestions.length > 0) || pendingQuery) {
      return null;
    }

    const modeGlyph =
      executionMode === "plan"
        ? symbols.verifying
        : executionMode === "accept_edits"
          ? symbols.play
          : symbols.dot;

    const modeColor =
      executionMode === "plan"
        ? "cyan"
        : executionMode === "accept_edits"
          ? "yellow"
          : "green";

    const modeLabel =
      cols < 55
        ? executionMode === "plan"
          ? "Plan"
          : executionMode === "accept_edits"
            ? "Accept Edits"
            : "Auto"
        : executionMode === "plan"
          ? "Plan mode (read-only)"
          : executionMode === "accept_edits"
            ? "Accept Edits"
            : showDefaultModeNotice
              ? "Auto (default)"
              : "Auto mode";

    const hint =
      cols < 55
        ? ""
        : showDefaultModeNotice && executionMode === "auto"
          ? cols >= 75
            ? " · shift+tab to switch · secrets ask approval"
            : " · shift+tab to switch"
          : cols >= 65
            ? " · shift+tab to cycle"
            : "";

    return (
      <Box marginLeft={2}>
        <Text bold color={modeColor}>
          {modeGlyph} {modeLabel}
        </Text>
        {hint ? (
          <Text color="gray" dimColor>
            {hint}
          </Text>
        ) : null}
      </Box>
    );
  };

  const handleInputSubmit = (submittedValue: string) => {
    if (suggestions && suggestions.length > 0) {
      const clamped = Math.max(0, Math.min(selectedSuggestion, suggestions.length - 1));
      const selected = suggestions[clamped];
      if (selected) {
        onSubmit(selected.command);
        return;
      }
    }
    onSubmit(submittedValue);
  };

  return (
    <Box flexDirection="column" marginY={0}>
      {!label && (
        <Box marginBottom={0}>
          <Text color="gray" dimColor>{separator}</Text>
        </Box>
      )}
      {label && (
        <Box marginBottom={0}>
          <Text bold color="white">{label}</Text>
        </Box>
      )}

      <Box flexDirection="row">
        <Box flexShrink={0}>
          <Text color="cyan" bold>{symbols.prompt} </Text>
        </Box>
        <Box flexGrow={1} flexShrink={1}>
          {isDisabled ? (
            <Text color="gray" wrap="wrap">
              {pendingQuery ? "Waiting for current task to complete..." : (value || placeholder)}
            </Text>
          ) : (
            <EnhancedTextInput
              value={value}
              onChange={onChange}
              onSubmit={handleInputSubmit}
              placeholder={placeholder}
            />
          )}
        </Box>
      </Box>

      {/* Command Palette — shown below input when typing a slash command */}
      {suggestions && suggestions.length > 0 && (
        <Box marginTop={0}>
          <CommandPalette
            suggestions={suggestions}
            selectedIndex={selectedSuggestion}
            maxVisible={maxSuggestionsVisible}
          />
        </Box>
      )}

      {renderModeStrip()}

      {isDisabled && pendingQuery && (
        <Box marginTop={0}>
          <Text color="yellow">⏎ Queued: </Text>
          <Text color="white">{pendingQuery}</Text>
          <Text color="gray">  (Ctrl+C to cancel)</Text>
        </Box>
      )}
    </Box>
  );
};
