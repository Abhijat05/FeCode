import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import { symbols } from "./symbols.js";

export interface TimelineItemData {
  id: string;
  type: string;
  timestamp: number;
  title: string;
  description?: string;
  status?: string;
}

export interface GroupedTimelineItem extends TimelineItemData {
  count?: number;
}

export function groupConsecutiveTimelineItems(items: TimelineItemData[]): GroupedTimelineItem[] {
  const result: GroupedTimelineItem[] = [];
  for (const item of items) {
    const isTool = item.type === "tool_call" || item.type === "tool" || item.type === "tool_execution";
    const last = result[result.length - 1];
    const lastIsTool = last && (last.type === "tool_call" || last.type === "tool" || last.type === "tool_execution");

    if (isTool && lastIsTool && last.title === item.title) {
      last.count = (last.count || 1) + 1;
      last.timestamp = item.timestamp;
      if (item.description) {
        last.description = item.description;
      }
      if (item.status) {
        last.status = item.status;
      }
    } else {
      result.push({ ...item, count: 1 });
    }
  }
  return result;
}

export interface ExecutionTimelineProps {
  items?: TimelineItemData[];
  maxItems?: number;
  groupToolCalls?: boolean;
}

export const ExecutionTimeline: React.FC<ExecutionTimelineProps> = ({
  items = [],
  maxItems = 8,
  groupToolCalls = true
}) => {
  const grouped = groupToolCalls ? groupConsecutiveTimelineItems(items) : items;
  const maxOffset = Math.max(0, grouped.length - maxItems);
  const [scrollOffset, setScrollOffset] = useState<number | null>(null);

  useInput((_input, key) => {
    if (maxOffset <= 0) return;
    if (key.upArrow || key.pageUp) {
      const step = key.pageUp ? Math.max(1, maxItems - 1) : 1;
      setScrollOffset((prev) => {
        const base = prev === null ? maxOffset : prev;
        return Math.max(0, base - step);
      });
    } else if (key.downArrow || key.pageDown) {
      const step = key.pageDown ? Math.max(1, maxItems - 1) : 1;
      setScrollOffset((prev) => {
        const base = prev === null ? maxOffset : prev;
        return Math.min(maxOffset, base + step);
      });
    }
  });

  if (items.length === 0) {
    return null;
  }

  const effectiveOffset =
    scrollOffset === null ? maxOffset : Math.min(scrollOffset, maxOffset);
  const recentItems = grouped.slice(effectiveOffset, effectiveOffset + maxItems);
  const hiddenEarlier = effectiveOffset;
  const hiddenLater = Math.max(0, grouped.length - (effectiveOffset + recentItems.length));

  const formatTimestamp = (ts: number) => {
    const d = new Date(ts);
    const h = String(d.getHours()).padStart(2, "0");
    const m = String(d.getMinutes()).padStart(2, "0");
    const s = String(d.getSeconds()).padStart(2, "0");
    return `${h}:${m}:${s}`;
  };

  const getStatusIcon = (type: string, status?: string) => {
    if (type === "tool_call" || type === "tool") {
      return <Text color="magenta">{symbols.dot}</Text>;
    }
    if (type === "verification") {
      return <Text color="cyan">{symbols.verifying}</Text>;
    }
    if (type === "approval") {
      return <Text color="yellow">{symbols.warning}</Text>;
    }
    if (type === "run_event") {
      return <Text color="blue">{symbols.dot}</Text>;
    }

    switch (status?.toLowerCase()) {
      case "completed":
      case "approved":
        return <Text color="green">{symbols.tick}</Text>;
      case "running":
      case "in_progress":
      case "pending":
        return <Text color="yellow">{symbols.play}</Text>;
      case "failed":
      case "rejected":
        return <Text color="red">{symbols.cross}</Text>;
      case "skipped":
      case "cancelled":
        return <Text color="gray">{symbols.cancelled}</Text>;
      case "blocked":
        return <Text color="red">{symbols.warning}</Text>;
      default:
        return <Text color="gray">{symbols.bullet}</Text>;
    }
  };

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="gray"
      paddingX={1}
      marginY={1}
    >
      <Box marginBottom={0} flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap={2}>
        <Text bold color="gray">
          Timeline ({recentItems.length} of {grouped.length} events)
        </Text>
        {maxOffset > 0 && (
          <Text color="yellow" dimColor>
            {hiddenEarlier > 0 ? `▲ ${hiddenEarlier} earlier ` : ""}
            {hiddenLater > 0 ? `▼ ${hiddenLater} newer ` : ""}
            [↑/↓]
          </Text>
        )}
      </Box>
      {recentItems.map((item) => (
        <Box key={item.id || `tl-${item.timestamp}`} flexDirection="row" justifyContent="space-between" columnGap={1}>
          <Box flexDirection="row" flexShrink={1}>
            <Box flexShrink={0}>{getStatusIcon(item.type, item.status)}</Box>
            <Box flexShrink={0}><Text color="gray"> </Text></Box>
            <Box flexShrink={1}>
              <Text wrap="wrap">
                <Text color="white">{item.title}</Text>
                {"count" in item && (item as GroupedTimelineItem).count && (item as GroupedTimelineItem).count! > 1 ? (
                  <Text color="cyan" bold> (x{(item as GroupedTimelineItem).count})</Text>
                ) : null}
                {item.description && (
                  <Text color="gray"> — {item.description}</Text>
                )}
              </Text>
            </Box>
          </Box>
          <Box flexShrink={0}>
            <Text color="gray" dimColor>{formatTimestamp(item.timestamp)}</Text>
          </Box>
        </Box>
      ))}
    </Box>
  );
};
