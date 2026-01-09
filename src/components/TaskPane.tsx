import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import { useStore } from "../lib/store.js";
import type { TaskStatus } from "../types.js";

interface TaskPaneProps {
  isFocused: boolean;
}

function getStatusIcon(status: TaskStatus): string {
  switch (status) {
    case "pending": return "⏳";
    case "running": return "🔄";
    case "completed": return "✅";
    case "failed": return "❌";
    case "paused": return "⏸️";
    default: return "❓";
  }
}

function getStatusColor(status: TaskStatus): string {
  switch (status) {
    case "pending": return "gray";
    case "running": return "yellow";
    case "completed": return "green";
    case "failed": return "red";
    case "paused": return "blue";
    default: return "white";
  }
}

export function TaskPane({ isFocused }: TaskPaneProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [outputScrollOffset, setOutputScrollOffset] = useState(0);

  // Use individual selectors for better reactivity
  const tasks = useStore((state) => state.tasks);
  const currentTaskId = useStore((state) => state.currentTaskId);
  const setCurrentTask = useStore((state) => state.setCurrentTask);

  const currentTask = tasks.find((t) => t.id === currentTaskId);
  
  // Auto-scroll to bottom when task is running and output changes
  React.useEffect(() => {
    if (currentTask?.status === "running") {
      setOutputScrollOffset(0); // Always show latest output
    }
  }, [currentTask?.output.length, currentTask?.status]);

  // Handle keyboard navigation
  useInput((char, key) => {
    if (!isFocused) return;

    // Navigate task list
    if (key.upArrow && !key.ctrl) {
      setSelectedIndex((prev) => Math.max(0, prev - 1));
    }
    if (key.downArrow && !key.ctrl) {
      setSelectedIndex((prev) => Math.min(tasks.length - 1, prev + 1));
    }

    // Select task with Enter
    if (key.return && tasks[selectedIndex]) {
      setCurrentTask(tasks[selectedIndex].id);
      setOutputScrollOffset(0);
    }

    // Scroll output
    if (key.upArrow && key.ctrl && currentTask) {
      setOutputScrollOffset((prev) => 
        Math.min(prev + 1, Math.max(0, currentTask.output.length - 10))
      );
    }
    if (key.downArrow && key.ctrl) {
      setOutputScrollOffset((prev) => Math.max(0, prev - 1));
    }
  }, { isActive: isFocused });

  // Ensure selected index is valid
  const validSelectedIndex = Math.min(selectedIndex, Math.max(0, tasks.length - 1));

  // Get visible output lines - show more lines
  const maxOutputLines = 18;
  const outputLines = currentTask?.output ?? [];
  const outputStart = Math.max(0, outputLines.length - maxOutputLines - outputScrollOffset);
  const outputEnd = outputLines.length - outputScrollOffset;
  const visibleOutput = outputLines.slice(outputStart, outputEnd);

  return (
    <Box flexDirection="column" height="100%" padding={1}>
      {/* Header */}
      <Box marginBottom={1}>
        <Text bold color={isFocused ? "cyan" : "white"}>
          📋 Tasks
        </Text>
        <Text dimColor> ({tasks.length})</Text>
      </Box>

      {/* Task List */}
      <Box flexDirection="column" height={8} overflow="hidden">
        {tasks.length === 0 ? (
          <Text dimColor italic>
            No tasks yet. Ask Eliza to implement something!
          </Text>
        ) : (
          tasks.map((task, index) => {
            const isSelected = index === validSelectedIndex && isFocused;
            const isCurrent = task.id === currentTaskId;

            return (
              <Box key={task.id}>
                <Text
                  color={isSelected ? "cyan" : isCurrent ? "yellow" : "white"}
                  bold={isCurrent}
                  inverse={isSelected}
                >
                  {isSelected ? "▶ " : "  "}
                  {getStatusIcon(task.status)} {task.name.substring(0, 30)}
                  {task.name.length > 30 ? "..." : ""}
                  <Text dimColor> ({task.progress}%)</Text>
                </Text>
              </Box>
            );
          })
        )}
      </Box>

      {/* Current Task Details */}
      {currentTask && (
        <Box 
          flexDirection="column" 
          marginTop={1} 
          borderStyle="single" 
          borderColor={isFocused ? "cyan" : "gray"}
          flexGrow={1}
          padding={1}
        >
          {/* Task Header */}
          <Box>
            <Text bold color={getStatusColor(currentTask.status)}>
              {getStatusIcon(currentTask.status)} {currentTask.name}
            </Text>
          </Box>
          
          {/* Progress Bar */}
          <Box marginY={0}>
            <Text dimColor>Progress: </Text>
            <ProgressBar progress={currentTask.progress} width={20} />
            <Text> {currentTask.progress}%</Text>
          </Box>

          {/* Description */}
          {currentTask.description && currentTask.description !== "Generating description..." && (
            <Box marginY={0}>
              <Text dimColor wrap="wrap">{currentTask.description.substring(0, 100)}</Text>
            </Box>
          )}

          {/* Output */}
          <Box flexDirection="column" marginTop={1} flexGrow={1} overflow="hidden">
            <Text dimColor bold>
              Output {currentTask.status === "running" ? "🔴 LIVE" : ""}:
            </Text>
            {visibleOutput.length === 0 ? (
              <Text dimColor italic>Waiting for output...</Text>
            ) : (
              visibleOutput.map((line, i) => {
                // Color code different types of output
                const isThinking = line.startsWith("💭");
                const isStep = line.startsWith("▶️") || line.startsWith("✓");
                const isError = line.startsWith("❌") || line.startsWith("⚠️");
                const isSuccess = line.startsWith("🎉") || line.startsWith("✅");
                
                let color: string | undefined;
                if (isThinking) color = "cyan";
                else if (isError) color = "red";
                else if (isSuccess) color = "green";
                else if (isStep) color = "yellow";
                
                return (
                  <Text key={i} color={color} dimColor={!color} wrap="truncate">
                    {line.substring(0, 70)}
                  </Text>
                );
              })
            )}
            {outputScrollOffset > 0 && (
              <Text dimColor>[↓ {outputScrollOffset} newer lines]</Text>
            )}
          </Box>

          {/* Error Display */}
          {currentTask.error && (
            <Box marginTop={1}>
              <Text color="red" bold>Error: </Text>
              <Text color="red">{currentTask.error.substring(0, 100)}</Text>
            </Box>
          )}
        </Box>
      )}

      {/* Help text */}
      <Box marginTop={0}>
        <Text dimColor>
          {isFocused 
            ? "↑↓: select | Enter: switch task | Ctrl+↑↓: scroll output" 
            : "Tab: focus tasks"}
        </Text>
      </Box>
    </Box>
  );
}

// Simple progress bar component
function ProgressBar({ progress, width }: { progress: number; width: number }) {
  const filled = Math.round((progress / 100) * width);
  const empty = width - filled;
  
  return (
    <Text>
      <Text color="green">{"█".repeat(filled)}</Text>
      <Text dimColor>{"░".repeat(empty)}</Text>
    </Text>
  );
}
