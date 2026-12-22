import React, { useState, useEffect, useRef } from "react";
import { Text, useInput, useStdin } from "ink";
import {
  findWordBoundaryLeft,
  findWordBoundaryRight,
  deleteWordLeft,
  deleteWordRight,
  deleteBackward,
  deleteForward,
  killLineLeft,
  killLineRight,
  insertText,
  resolveKeyAction
} from "./textEditingUtils.js";
import { sanitizeUiText } from "./terminalSanitizer.js";

export interface EnhancedTextInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  placeholder?: string;
  focus?: boolean;
  mask?: string;
  highlightPastedText?: boolean;
  showCursor?: boolean;
}

function cleanPastedInput(raw: string, mask?: string): string {
  const withoutWrappers = raw
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[20[01]~/g, "");
  let text = sanitizeUiText(withoutWrappers, { singleLine: Boolean(mask) });
  if (mask) {
    // eslint-disable-next-line no-control-regex
    text = text.replace(/[\r\n\t\x00-\x1F\x7F]/g, "").trim();
  }
  return text;
}

export const EnhancedTextInput: React.FC<EnhancedTextInputProps> = ({
  value: originalValue,
  placeholder = "",
  focus = true,
  mask,
  highlightPastedText = false,
  showCursor = true,
  onChange,
  onSubmit
}) => {
  const [cursorOffset, setCursorOffset] = useState((originalValue || "").length);
  const [cursorWidth, setCursorWidth] = useState(0);
  const [isAllSelected, setIsAllSelected] = useState(false);
  const { internal_eventEmitter } = useStdin();
  const lastRawInputRef = useRef<string>("");

  const originalValueRef = useRef(originalValue);
  originalValueRef.current = originalValue;
  const cursorOffsetRef = useRef(cursorOffset);
  cursorOffsetRef.current = cursorOffset;
  const isAllSelectedRef = useRef(isAllSelected);
  isAllSelectedRef.current = isAllSelected;

  const pasteBufferRef = useRef<string | null>(null);
  const pasteTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (pasteTimerRef.current) {
        clearTimeout(pasteTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!focus) return;
    const handleRaw = (data: string) => {
      if (typeof data === "string" && data.includes("\x1b")) {
        lastRawInputRef.current = data;
      }
    };
    internal_eventEmitter?.on("input", handleRaw);
    return () => {
      internal_eventEmitter?.removeListener("input", handleRaw);
    };
  }, [internal_eventEmitter, focus]);

  useEffect(() => {
    const val = originalValue || "";
    if (val.length === 0 && isAllSelected) {
      setIsAllSelected(false);
    }
    if (cursorOffset > val.length) {
      setCursorOffset(val.length);
      setCursorWidth(0);
    }
  }, [originalValue, cursorOffset, isAllSelected]);

  const cursorActualWidth = highlightPastedText ? cursorWidth : 0;
  const displayValue = mask ? mask.repeat(originalValue.length) : originalValue;

  const renderInputContent = (): React.ReactNode => {
    if (displayValue.length === 0) {
      if (placeholder) {
        if (showCursor && focus) {
          return placeholder.length > 0 ? (
            <>
              <Text inverse>{placeholder[0]}</Text>
              <Text color="gray">{placeholder.slice(1)}</Text>
            </>
          ) : (
            <Text inverse> </Text>
          );
        }
        return <Text color="gray">{placeholder}</Text>;
      }
      return showCursor && focus ? <Text inverse> </Text> : null;
    }

    if (!showCursor || !focus) {
      return displayValue;
    }

    if (isAllSelected) {
      return <Text inverse>{displayValue}</Text>;
    }

    const selStart = Math.max(0, cursorOffset - cursorActualWidth);
    const selEnd = cursorOffset;
    const nodes: React.ReactNode[] = [];
    let buffer = "";
    let i = 0;

    const flushBuffer = (keySuffix: string) => {
      if (buffer) {
        nodes.push(buffer);
        buffer = "";
      }
      void keySuffix;
    };

    for (const char of displayValue) {
      const isCursor = i >= selStart && i <= selEnd;
      if (isCursor) {
        flushBuffer(`pre-${i}`);
        if (char === "\n") {
          nodes.push(
            <Text key={`cur-${i}`} inverse>
              {" "}
            </Text>
          );
          nodes.push("\n");
        } else {
          nodes.push(
            <Text key={`cur-${i}`} inverse>
              {char}
            </Text>
          );
        }
      } else {
        buffer += char;
      }
      i++;
    }
    flushBuffer("tail");

    if (cursorOffset === displayValue.length) {
      nodes.push(
        <Text key="cur-end" inverse>
          {" "}
        </Text>
      );
    }

    return nodes;
  };

  useInput(
    (input, key) => {
      const rawCaptured = lastRawInputRef.current;
      lastRawInputRef.current = "";
      const effectiveInput =
        rawCaptured &&
        (rawCaptured.includes("\x1b[200~") || rawCaptured.includes("\x1b[201~"))
          ? rawCaptured
          : input || rawCaptured;

      // Handle chunked bracketed paste sequences across multiple stdin events
      if (pasteBufferRef.current !== null) {
        if (pasteTimerRef.current) {
          clearTimeout(pasteTimerRef.current);
          pasteTimerRef.current = null;
        }
        pasteBufferRef.current += effectiveInput;
        if (pasteBufferRef.current.includes("\x1b[201~")) {
          const completePaste = cleanPastedInput(pasteBufferRef.current, mask);
          pasteBufferRef.current = null;
          if (isAllSelectedRef.current) {
            setIsAllSelected(false);
            setCursorOffset(completePaste.length);
            setCursorWidth(completePaste.length > 1 ? completePaste.length : 0);
            onChange(completePaste);
          } else {
            const res = insertText(
              originalValueRef.current,
              cursorOffsetRef.current,
              completePaste
            );
            setCursorOffset(res.offset);
            setCursorWidth(completePaste.length > 1 ? completePaste.length : 0);
            onChange(res.text);
          }
        } else {
          pasteTimerRef.current = setTimeout(() => {
            if (pasteBufferRef.current !== null) {
              const flushed = cleanPastedInput(pasteBufferRef.current, mask);
              pasteBufferRef.current = null;
              const res = insertText(
                originalValueRef.current,
                cursorOffsetRef.current,
                flushed
              );
              setCursorOffset(res.offset);
              setCursorWidth(flushed.length > 1 ? flushed.length : 0);
              onChange(res.text);
            }
          }, 300);
        }
        return;
      }

      if (effectiveInput.includes("\x1b[200~")) {
        if (effectiveInput.includes("\x1b[201~")) {
          const completePaste = cleanPastedInput(effectiveInput, mask);
          if (isAllSelectedRef.current) {
            setIsAllSelected(false);
            setCursorOffset(completePaste.length);
            setCursorWidth(completePaste.length > 1 ? completePaste.length : 0);
            onChange(completePaste);
          } else {
            const res = insertText(
              originalValueRef.current,
              cursorOffsetRef.current,
              completePaste
            );
            setCursorOffset(res.offset);
            setCursorWidth(completePaste.length > 1 ? completePaste.length : 0);
            onChange(res.text);
          }
          return;
        }

        pasteBufferRef.current = effectiveInput;
        pasteTimerRef.current = setTimeout(() => {
          if (pasteBufferRef.current !== null) {
            const flushed = cleanPastedInput(pasteBufferRef.current, mask);
            pasteBufferRef.current = null;
            const res = insertText(
              originalValueRef.current,
              cursorOffsetRef.current,
              flushed
            );
            setCursorOffset(res.offset);
            setCursorWidth(flushed.length > 1 ? flushed.length : 0);
            onChange(res.text);
          }
        }, 300);
        return;
      }

      const action = resolveKeyAction(effectiveInput, key);

      switch (action.type) {
        case "submit": {
          if (onSubmit) {
            onSubmit(originalValue);
          }
          break;
        }

        case "select_all": {
          if (originalValue.length === 0) {
            break;
          }
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
          } else {
            setIsAllSelected(true);
          }
          break;
        }

        case "home": {
          setIsAllSelected(false);
          setCursorOffset(0);
          break;
        }

        case "end": {
          setIsAllSelected(false);
          setCursorOffset(originalValue.length);
          break;
        }

        case "word_left": {
          setIsAllSelected(false);
          setCursorOffset(findWordBoundaryLeft(originalValue, cursorOffset));
          break;
        }

        case "word_right": {
          setIsAllSelected(false);
          setCursorOffset(findWordBoundaryRight(originalValue, cursorOffset));
          break;
        }

        case "char_left": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
          } else {
            setCursorOffset(Math.max(0, cursorOffset - 1));
          }
          break;
        }

        case "char_right": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(originalValue.length);
          } else {
            setCursorOffset(Math.min(originalValue.length, cursorOffset + 1));
          }
          break;
        }

        case "delete_word_left": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
            onChange("");
          } else {
            const res = deleteWordLeft(originalValue, cursorOffset);
            setCursorOffset(res.offset);
            if (res.text !== originalValue) {
              onChange(res.text);
            }
          }
          break;
        }

        case "delete_word_right": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
            onChange("");
          } else {
            const res = deleteWordRight(originalValue, cursorOffset);
            setCursorOffset(res.offset);
            if (res.text !== originalValue) {
              onChange(res.text);
            }
          }
          break;
        }

        case "delete_backward": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
            onChange("");
          } else {
            const res = deleteBackward(originalValue, cursorOffset);
            setCursorOffset(res.offset);
            if (res.text !== originalValue) {
              onChange(res.text);
            }
          }
          break;
        }

        case "delete_forward": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
            onChange("");
          } else {
            const res = deleteForward(originalValue, cursorOffset);
            setCursorOffset(res.offset);
            if (res.text !== originalValue) {
              onChange(res.text);
            }
          }
          break;
        }

        case "kill_line_left": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
            onChange("");
          } else {
            const res = killLineLeft(originalValue, cursorOffset);
            setCursorOffset(res.offset);
            if (res.text !== originalValue) {
              onChange(res.text);
            }
          }
          break;
        }

        case "kill_line_right": {
          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(0);
            onChange("");
          } else {
            const res = killLineRight(originalValue, cursorOffset);
            setCursorOffset(res.offset);
            if (res.text !== originalValue) {
              onChange(res.text);
            }
          }
          break;
        }

        case "insert": {
          let inserted = action.text || "";
          if (
            inserted.includes("[200~") ||
            inserted.includes("[201~") ||
            inserted.includes("\x1b")
          ) {
            inserted = cleanPastedInput(inserted, mask);
          } else if (mask) {
            // eslint-disable-next-line no-control-regex
            inserted = inserted.replace(/[\r\n\t\x00-\x1F\x7F]/g, "");
          }
          if (inserted.length === 0) {
            break;
          }

          if (isAllSelected) {
            setIsAllSelected(false);
            setCursorOffset(inserted.length);
            setCursorWidth(inserted.length > 1 ? inserted.length : 0);
            onChange(inserted);
          } else {
            const res = insertText(originalValue, cursorOffset, inserted);
            setCursorOffset(res.offset);
            setCursorWidth(inserted.length > 1 ? inserted.length : 0);
            onChange(res.text);
          }
          break;
        }

        case "escape": {
          if (isAllSelected) {
            setIsAllSelected(false);
          }
          break;
        }

        case "ignore":
        default:
          break;
      }
    },
    { isActive: focus }
  );

  return <Text wrap="wrap">{renderInputContent()}</Text>;
};

export default EnhancedTextInput;

export interface UncontrolledEnhancedTextInputProps
  extends Omit<EnhancedTextInputProps, "value" | "onChange"> {
  initialValue?: string;
  onChange?: (value: string) => void;
}

export function UncontrolledEnhancedTextInput({
  initialValue = "",
  onChange,
  ...props
}: UncontrolledEnhancedTextInputProps) {
  const [value, setValue] = useState(initialValue);
  return (
    <EnhancedTextInput
      {...props}
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
    />
  );
}
