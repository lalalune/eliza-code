import React from "react";
import { Box, Text } from "ink";
import type { Message } from "../types.js";

interface MessageBubbleProps {
  message: Message;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  // Truncate very long messages for display
  const displayContent = message.content.length > 500
    ? message.content.substring(0, 500) + "..."
    : message.content;

  if (isSystem) {
    return (
      <Box marginY={0} paddingX={1}>
        <Text dimColor italic>
          {displayContent}
        </Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" marginY={0}>
      <Box>
        <Text bold color={isUser ? "cyan" : "green"}>
          {isUser ? "You" : "Eliza"}
        </Text>
        <Text dimColor> {formatTime(message.timestamp)}</Text>
        {message.taskId && (
          <Text dimColor> [Task: {message.taskId.substring(0, 8)}]</Text>
        )}
      </Box>
      <Box paddingLeft={2}>
        <Text wrap="wrap">{displayContent}</Text>
      </Box>
    </Box>
  );
}
