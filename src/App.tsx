import React, { useState, useEffect, useCallback, useRef } from "react";
import { Box, Text, useApp, useInput } from "ink";
import { useStore } from "./lib/store.js";
import { ChatPane } from "./components/ChatPane.js";
import { TaskPane } from "./components/TaskPane.js";
import { StatusBar } from "./components/StatusBar.js";
import { getChatManager } from "./lib/chat-manager.js";
import { getTaskManager } from "./lib/task-manager.js";
import { initTaskExecutor, getTaskExecutor } from "./lib/task-executor.js";
import { initTaskPersistence, getTaskPersistence } from "./lib/task-persistence.js";
import { getCwd, setCwd } from "./plugin/providers/cwd.js";
import type { AgentRuntime } from "@elizaos/core";

interface AppProps {
  runtime: AgentRuntime;
}

export function App({ runtime }: AppProps) {
  const { exit } = useApp();
  const [error, setError] = useState<string | null>(null);

  const {
    focusedPane,
    togglePane,
    createRoom,
    addMessage,
    addTask,
    updateTask,
    appendTaskOutput,
    setLoading,
    setAgentTyping,
    currentRoomId,
  } = useStore();

  // Initialize managers - only once on mount
  useEffect(() => {
    const chatManager = getChatManager();
    const taskManager = getTaskManager();

    // Set runtime
    chatManager.setRuntime(runtime);
    
    // Initialize task executor
    initTaskExecutor(runtime);
    
    // Initialize persistence and restore tasks
    const persistence = initTaskPersistence();
    (async () => {
      await persistence.initialize();
      const restoredCount = await persistence.restoreTasks();
      if (restoredCount > 0) {
        // Sync restored tasks to store
        const tasks = taskManager.getTasks();
        for (const task of tasks) {
          useStore.getState().addTask({ ...task });
        }
        console.log(`Restored ${restoredCount} tasks from database`);
      }
      // Set up auto-save for future changes
      persistence.setupAutoSave();
    })();

    // Get store methods directly to avoid stale closures
    const store = useStore.getState();

    // Listen for task events and sync to store
    const handleTaskCreated = (event: { taskId: string }) => {
      const task = taskManager.getTask(event.taskId);
      if (task) {
        // Use getState to always get fresh store methods
        useStore.getState().addTask({ ...task });
      }
    };

    const handleTaskProgress = (event: { taskId: string }) => {
      const task = taskManager.getTask(event.taskId);
      if (task) {
        useStore.getState().updateTask(event.taskId, { 
          progress: task.progress, 
          status: task.status,
          steps: [...task.steps],
        });
      }
    };

    const handleTaskOutput = (event: { taskId: string; data?: { output?: string[] } }) => {
      const data = event.data;
      if (data?.output) {
        useStore.getState().appendTaskOutput(event.taskId, data.output.join("\n"));
      }
    };

    const handleTaskCompleted = (event: { taskId: string }) => {
      const task = taskManager.getTask(event.taskId);
      if (task) {
        useStore.getState().updateTask(event.taskId, { 
          status: "completed", 
          result: task.result,
          completedAt: task.completedAt,
        });
      }
    };

    const handleTaskFailed = (event: { taskId: string }) => {
      const task = taskManager.getTask(event.taskId);
      if (task) {
        useStore.getState().updateTask(event.taskId, { 
          status: "failed", 
          error: task.error,
          completedAt: task.completedAt,
        });
      }
    };

    // Generic handler for any task event (catches all updates)
    const handleTaskEvent = (event: { taskId: string; type: string }) => {
      const task = taskManager.getTask(event.taskId);
      if (task) {
        // Force a full sync of the task
        const existingTasks = useStore.getState().tasks;
        const exists = existingTasks.some(t => t.id === task.id);
        if (exists) {
          useStore.getState().updateTask(event.taskId, {
            ...task,
            output: [...task.output],
            steps: [...task.steps],
          });
        }
      }
    };

    taskManager.on("task:created", handleTaskCreated);
    taskManager.on("task:progress", handleTaskProgress);
    taskManager.on("task:output", handleTaskOutput);
    taskManager.on("task:completed", handleTaskCompleted);
    taskManager.on("task:failed", handleTaskFailed);
    taskManager.on("task", handleTaskEvent);

    return () => {
      taskManager.off("task:created", handleTaskCreated);
      taskManager.off("task:progress", handleTaskProgress);
      taskManager.off("task:output", handleTaskOutput);
      taskManager.off("task:completed", handleTaskCompleted);
      taskManager.off("task:failed", handleTaskFailed);
      taskManager.off("task", handleTaskEvent);
    };
  }, [runtime]); // Only depend on runtime, not store methods

  // Handle slash commands
  const handleSlashCommand = useCallback(async (command: string, args: string): Promise<boolean> => {
    const taskManager = getTaskManager();
    
    switch (command.toLowerCase()) {
      case "task":
      case "newtask": {
        const name = args.trim() || "New Task";
        
        // Create task with placeholder description
        const task = taskManager.createTask(name, "Generating description...", currentRoomId);
        addMessage(currentRoomId, "system", `✅ Created task: ${name}`);
        
        // Generate AI description and start execution in background
        (async () => {
          try {
            const executor = getTaskExecutor();
            const description = await executor.generateTaskDescription(name, args);
            taskManager.updateTask(task.id, { description });
            
            // Start the task execution
            executor.startTask(task.id);
          } catch (err) {
            taskManager.appendOutput(task.id, `Error: ${(err as Error).message}`);
          }
        })();
        
        return true;
      }
      case "tasks": {
        const tasks = taskManager.getTasks();
        const msg = tasks.length === 0 
          ? "No tasks yet."
          : tasks.map(t => `- [${t.status}] ${t.name}`).join("\n");
        addMessage(currentRoomId, "system", `Tasks:\n${msg}`);
        return true;
      }
      case "cd":
      case "cwd": {
        const targetPath = args.trim();
        if (!targetPath) {
          // Show current directory
          addMessage(currentRoomId, "system", `📁 Current directory: ${getCwd()}`);
          return true;
        }
        // Change directory
        const result = await setCwd(targetPath);
        if (result.success) {
          addMessage(currentRoomId, "system", `📁 Changed to: ${result.path}`);
        } else {
          addMessage(currentRoomId, "system", `❌ ${result.error}`);
        }
        return true;
      }
      case "pwd": {
        addMessage(currentRoomId, "system", `📁 ${getCwd()}`);
        return true;
      }
      case "help": {
        addMessage(currentRoomId, "system", 
          "Commands:\n" +
          "/task <name> - Create a new task\n" +
          "/tasks - List all tasks\n" +
          "/restart [name|id] - Restart a task (or first pending)\n" +
          "/delete <name|id> - Delete a task\n" +
          "/cd <path> - Change directory\n" +
          "/pwd - Show current directory\n" +
          "/clear - Clear chat\n" +
          "/help - Show this help"
        );
        return true;
      }
      case "clear": {
        useStore.getState().clearMessages(currentRoomId);
        return true;
      }
      case "delete":
      case "remove": {
        const taskId = args.trim();
        if (!taskId) {
          addMessage(currentRoomId, "system", "Usage: /delete <task-id or name>");
          return true;
        }
        const task = taskManager.getTasks().find(t => 
          t.id === taskId || t.id.startsWith(taskId) || t.name.toLowerCase().includes(taskId.toLowerCase())
        );
        if (task) {
          // Delete from task manager
          taskManager.deleteTask(task.id);
          // Delete from persistence (triggers save)
          const persistence = getTaskPersistence();
          persistence?.deleteTask(task.id);
          // Remove from store
          useStore.setState(state => ({
            tasks: state.tasks.filter(t => t.id !== task.id),
            currentTaskId: state.currentTaskId === task.id ? null : state.currentTaskId,
          }));
          addMessage(currentRoomId, "system", `🗑️ Deleted task: ${task.name}`);
        } else {
          addMessage(currentRoomId, "system", `Task not found: ${taskId}`);
        }
        return true;
      }
      case "restart":
      case "run": {
        const taskId = args.trim();
        const tasks = taskManager.getTasks();
        
        // Find task by id or name, or get first pending task
        let task;
        if (taskId) {
          task = tasks.find(t => 
            t.id === taskId || t.id.startsWith(taskId) || t.name.toLowerCase().includes(taskId.toLowerCase())
          );
        } else {
          task = tasks.find(t => t.status === "pending");
        }
        
        if (!task) {
          addMessage(currentRoomId, "system", taskId ? `Task not found: ${taskId}` : "No pending tasks to run");
          return true;
        }
        
        if (task.status === "running") {
          addMessage(currentRoomId, "system", `Task "${task.name}" is already running`);
          return true;
        }
        
        // Start the task
        try {
          const executor = getTaskExecutor();
          taskManager.updateTaskStatus(task.id, "pending"); // Reset status
          taskManager.updateTask(task.id, { progress: 0, output: [] }); // Reset progress
          executor.startTask(task.id);
          addMessage(currentRoomId, "system", `🚀 Started task: ${task.name}`);
        } catch (err) {
          addMessage(currentRoomId, "system", `Failed to start task: ${(err as Error).message}`);
        }
        return true;
      }
      default:
        return false;
    }
  }, [currentRoomId, addMessage]);

  // Handle sending messages
  const handleSendMessage = useCallback(async (text: string) => {
    // Check for slash commands first
    if (text.startsWith("/")) {
      const [command, ...argParts] = text.slice(1).split(" ");
      const args = argParts.join(" ");
      const handled = await handleSlashCommand(command, args);
      if (handled) {
        return; // Command handled
      }
    }

    setLoading(true);
    setAgentTyping(true);
    setError(null);

    try {
      // Add user message to store
      addMessage(currentRoomId, "user", text);

      // Send to agent
      const chatManager = getChatManager();
      const response = await chatManager.sendMessage(text);

      // Add agent response to store
      addMessage(currentRoomId, "assistant", response);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      setError(errorMessage);
      addMessage(currentRoomId, "system", `Error: ${errorMessage}`);
    } finally {
      setLoading(false);
      setAgentTyping(false);
    }
  }, [currentRoomId, addMessage, setLoading, setAgentTyping, handleSlashCommand]);

  // Global keyboard shortcuts
  useInput((char, key) => {
    // Quit
    if (char === "q" && key.ctrl) {
      exit();
    }

    // Toggle pane focus
    if (key.tab) {
      togglePane();
    }

    // New room
    if (char === "n" && key.ctrl) {
      const roomNumber = useStore.getState().rooms.length + 1;
      createRoom(`Room ${roomNumber}`);
    }
  });

  return (
    <Box flexDirection="column" height="100%">
      {/* Header */}
      <Box paddingX={1} marginBottom={0}>
        <Text bold color="magenta">
          ⚡ Eliza Code
        </Text>
        <Text dimColor> - Async Coding Agent</Text>
        {error && (
          <Text color="red"> | Error: {error.substring(0, 50)}</Text>
        )}
      </Box>

      {/* Main content area */}
      <Box flexGrow={1} flexDirection="row">
        {/* Chat pane - 60% width */}
        <Box width="60%" borderStyle="single" borderColor={focusedPane === "chat" ? "cyan" : "gray"}>
          <ChatPane 
            onSendMessage={handleSendMessage}
            isFocused={focusedPane === "chat"}
          />
        </Box>

        {/* Task pane - 40% width */}
        <Box width="40%" borderStyle="single" borderColor={focusedPane === "tasks" ? "cyan" : "gray"}>
          <TaskPane isFocused={focusedPane === "tasks"} />
        </Box>
      </Box>

      {/* Status bar */}
      <StatusBar />
    </Box>
  );
}
