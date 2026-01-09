import React, { useState, useEffect, useRef } from "react";
import { Box, Text, useInput, useFocus } from "ink";
import TextInput from "ink-text-input";
import { useStore } from "../lib/store.js";
import { MessageBubble } from "./MessageBubble.js";

interface ChatPaneProps {
  onSendMessage: (text: string) => Promise<void>;
  isFocused: boolean;
}

export function ChatPane({ onSendMessage, isFocused }: ChatPaneProps) {
  const [input, setInput] = useState("");
  const [scrollOffset, setScrollOffset] = useState(0);
  
  const {
    rooms,
    currentRoomId,
    isAgentTyping,
    isLoading,
  } = useStore();

  const currentRoom = rooms.find((r) => r.id === currentRoomId);
  const messages = currentRoom?.messages ?? [];

  // Calculate visible messages (show last N messages based on scroll)
  const maxVisibleMessages = 15;
  const totalMessages = messages.length;
  const startIndex = Math.max(0, totalMessages - maxVisibleMessages - scrollOffset);
  const endIndex = totalMessages - scrollOffset;
  const visibleMessages = messages.slice(startIndex, endIndex);

  // Handle input
  useInput((char, key) => {
    if (!isFocused) return;

    if (key.return && input.trim() && !isLoading) {
      const text = input.trim();
      setInput("");
      onSendMessage(text);
    }

    // Scroll chat history
    if (key.upArrow && key.ctrl) {
      setScrollOffset((prev) => Math.min(prev + 1, totalMessages - maxVisibleMessages));
    }
    if (key.downArrow && key.ctrl) {
      setScrollOffset((prev) => Math.max(prev - 1, 0));
    }
  }, { isActive: isFocused });

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    setScrollOffset(0);
  }, [totalMessages]);

  return (
    <Box flexDirection="column" height="100%" padding={1}>
      {/* Header */}
      <Box marginBottom={1}>
        <Text bold color={isFocused ? "cyan" : "white"}>
          💬 Chat: {currentRoom?.name ?? "Unknown"}
        </Text>
        <Text dimColor> ({messages.length} messages)</Text>
        {scrollOffset > 0 && (
          <Text dimColor> [+{scrollOffset} older]</Text>
        )}
      </Box>

      {/* Messages */}
      <Box flexDirection="column" flexGrow={1} overflow="hidden">
        {visibleMessages.length === 0 ? (
          <Box>
            <Text dimColor italic>
              No messages yet. Start chatting with Eliza!
            </Text>
          </Box>
        ) : (
          visibleMessages.map((msg) => (
            <MessageBubble key={msg.id} message={msg} />
          ))
        )}
        
        {/* Typing indicator */}
        {isAgentTyping && (
          <Box marginTop={1}>
            <Text color="green" dimColor>
              Eliza is typing...
            </Text>
          </Box>
        )}
      </Box>

      {/* Input area */}
      <Box marginTop={1} borderStyle="single" borderColor={isFocused ? "cyan" : "gray"} paddingX={1}>
        {isLoading ? (
          <Text dimColor>Processing...</Text>
        ) : (
          <Box>
            <Text color="cyan">{">"} </Text>
            <TextInput
              value={input}
              onChange={setInput}
              placeholder="Type a message..."
              focus={isFocused}
            />
          </Box>
        )}
      </Box>

      {/* Help text */}
      <Box marginTop={0}>
        <Text dimColor>
          {isFocused ? "Enter: send | /task name | /help | Tab: tasks" : "Tab: focus chat"}
        </Text>
      </Box>
    </Box>
  );
}
