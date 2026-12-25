import React, { useEffect, useRef, useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { symbols } from "./symbols.js";

export interface ModalChoiceOption {
  key: string;
  label: string;
  color?: string;
}

export interface ModalChoicePromptProps {
  prompt?: string;
  note?: string;
  options: ModalChoiceOption[];
  defaultKey: string;
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
  choiceLabel?: string;
  isActive?: boolean;
}

function findDefaultIndex(options: ModalChoiceOption[], defaultKey: string): number {
  const idx = options.findIndex(
    (opt) => opt.key.toLowerCase() === defaultKey.toLowerCase()
  );
  return idx >= 0 ? idx : 0;
}

/**
 * Shared interactive choice selector + typed input bar for blocking modal prompts.
 * Supports ←/→/↑/↓/Tab navigation as well as direct key typing + Enter confirmation.
 */
export const ModalChoicePrompt: React.FC<ModalChoicePromptProps> = ({
  prompt,
  note,
  options,
  defaultKey,
  value,
  onChange,
  onSubmit,
  choiceLabel,
  isActive = true
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number>(() =>
    findDefaultIndex(options, defaultKey)
  );
  const valueRef = useRef(value);
  valueRef.current = value;

  // Reset selection when modal option set or defaultKey changes.
  const optionsSignature = options.map((o) => o.key).join("|") + ":" + defaultKey;
  useEffect(() => {
    setSelectedIndex(findDefaultIndex(options, defaultKey));
  }, [optionsSignature, defaultKey]);

  // Keep highlighted option in sync when typed value matches an option key or prefix.
  useEffect(() => {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) {
      return;
    }
    const exactIdx = options.findIndex((o) => o.key.toLowerCase() === trimmed);
    if (exactIdx >= 0) {
      setSelectedIndex(exactIdx);
      return;
    }
    const prefixIdx = options.findIndex((o) =>
      o.label.toLowerCase().startsWith(trimmed)
    );
    if (prefixIdx >= 0) {
      setSelectedIndex(prefixIdx);
    }
  }, [value, options]);

  useInput(
    (input, key) => {
      // Allow global scroll, abort, and escape handlers in App.tsx to handle these keys.
      if (
        key.escape ||
        (key.ctrl && (input === "c" || input === "u" || input === "d")) ||
        key.pageUp ||
        key.pageDown ||
        (key.shift && (key.upArrow || key.downArrow)) ||
        input.includes("<64;") ||
        input.includes("<65;") ||
        input.startsWith("[<64;") ||
        input.startsWith("[<65;")
      ) {
        return;
      }

      if (options.length > 0 && (key.leftArrow || key.upArrow || (key.tab && key.shift))) {
        setSelectedIndex((prev) => (prev - 1 + options.length) % options.length);
        if (valueRef.current) {
          valueRef.current = "";
          onChange("");
        }
        return;
      }

      if (options.length > 0 && (key.rightArrow || key.downArrow || key.tab)) {
        setSelectedIndex((prev) => (prev + 1) % options.length);
        if (valueRef.current) {
          valueRef.current = "";
          onChange("");
        }
        return;
      }

      if (key.return) {
        const selectedKey = options[selectedIndex]?.key ?? defaultKey;
        const submitValue = valueRef.current.trim() || selectedKey || defaultKey;
        onSubmit(submitValue);
        return;
      }

      if (key.backspace || key.delete) {
        if (valueRef.current.length > 0) {
          const next = valueRef.current.slice(0, -1);
          valueRef.current = next;
          onChange(next);
          if (!next) {
            setSelectedIndex(findDefaultIndex(options, defaultKey));
          }
        }
        return;
      }

      if (input && !key.ctrl && !key.meta) {
        const next = valueRef.current + input;
        valueRef.current = next;
        onChange(next);
        const matchIdx = options.findIndex(
          (o) => o.key.toLowerCase() === next.trim().toLowerCase()
        );
        if (matchIdx >= 0) {
          setSelectedIndex(matchIdx);
        }
      }
    },
    { isActive }
  );

  const { stdout } = useStdout();
  const cols = stdout?.columns ?? 80;
  const effectiveChoiceLabel = choiceLabel ?? `Choice [${defaultKey}]:`;

  return (
    <Box marginTop={1} flexDirection="column">
      {note && (
        <Text color="gray" wrap="wrap">
          {note}
        </Text>
      )}
      {prompt && (
        <Box marginTop={note ? 1 : 0}>
          <Text color="yellow" wrap="wrap">
            {prompt}
          </Text>
        </Box>
      )}

      <Box flexDirection="row" marginTop={1} flexWrap="wrap">
        {options.map((option) => {
          const isSelected = options[selectedIndex]?.key === option.key;
          const activeColor = option.color ?? "cyan";
          return (
            <Box key={option.key} marginRight={2} flexShrink={0}>
              <Text
                color={isSelected ? activeColor : "gray"}
                bold={isSelected}
              >
                {isSelected ? symbols.dot : symbols.circle} [{option.key}]{" "}
                {option.label}
              </Text>
            </Box>
          );
        })}
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Box marginTop={0}>
          <Text>
            <Text color="yellow" bold>
              {effectiveChoiceLabel}{" "}
            </Text>
            {value ? (
              <Text color="white">
                {value}
                {isActive ? <Text inverse> </Text> : null}
              </Text>
            ) : (
              <Text color="gray" dimColor>
                {isActive ? (
                  <>
                    <Text inverse>{defaultKey[0] ?? " "}</Text>
                    {defaultKey.slice(1)}
                  </>
                ) : (
                  defaultKey
                )}
              </Text>
            )}
          </Text>
        </Box>

        <Box marginTop={0}>
          <Text color="gray" dimColor wrap="wrap">
            {cols < 54
              ? `←/→ select ${symbols.bullet} key ${symbols.bullet} Enter`
              : `←/→ to select ${symbols.bullet} type option key ${symbols.bullet} Enter to confirm`}
          </Text>
        </Box>
      </Box>
    </Box>
  );
};
