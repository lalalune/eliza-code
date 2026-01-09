import React, { useMemo, useState, useEffect } from "react";
import { Box, Text } from "ink";
import { useStore } from "../lib/store.js";
import { getCwd } from "../plugin/providers/cwd.js";

export function StatusBar() {
  const rooms = useStore((state) => state.rooms);
  const currentRoomId = useStore((state) => state.currentRoomId);
  const focusedPane = useStore((state) => state.focusedPane);
  const isLoading = useStore((state) => state.isLoading);
  const tasks = useStore((state) => state.tasks);

  // Track CWD changes
  const [cwd, setCwdState] = useState(getCwd());
  
  // Update CWD display when it changes
  useEffect(() => {
    const interval = setInterval(() => {
      const currentCwd = getCwd();
      if (currentCwd !== cwd) {
        setCwdState(currentCwd);
      }
    }, 500);
    return () => clearInterval(interval);
  }, [cwd]);

  const taskCounts = useMemo(() => ({
    total: tasks.length,
    running: tasks.filter((t) => t.status === "running").length,
    completed: tasks.filter((t) => t.status === "completed").length,
    failed: tasks.filter((t) => t.status === "failed").length,
  }), [tasks]);
  
  const currentRoom = rooms.find((r) => r.id === currentRoomId);

  // Shorten path for display
  const shortCwd = cwd.length > 40 
    ? "..." + cwd.slice(-37)
    : cwd;

  return (
    <Box 
      borderStyle="single" 
      borderColor="gray"
      paddingX={1}
      justifyContent="space-between"
    >
      {/* Left side - CWD */}
      <Box>
        <Text bold color="cyan">
          📁 {shortCwd}
        </Text>
      </Box>

      {/* Center - Task counts */}
      <Box>
        <Text>
          Tasks: 
          <Text color="yellow"> {taskCounts.running}🔄</Text>
          <Text color="green"> {taskCounts.completed}✅</Text>
          <Text color="red"> {taskCounts.failed}❌</Text>
        </Text>
      </Box>

      {/* Right side - Status & shortcuts */}
      <Box>
        {isLoading && (
          <Text color="yellow">⏳ Working... </Text>
        )}
        <Text dimColor>
          /cd /task /help | Ctrl+Q: quit
        </Text>
      </Box>
    </Box>
  );
}
