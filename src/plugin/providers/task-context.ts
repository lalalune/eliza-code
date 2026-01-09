import type {
  IAgentRuntime,
  Memory,
  Provider,
  ProviderResult,
  State,
} from "@elizaos/core";
import { getTaskManager } from "../../lib/task-manager.js";

/**
 * Task Context Provider
 * 
 * Injects the current task's status and recent output into the agent's context.
 * This allows the agent to be aware of ongoing work and respond appropriately
 * when users ask about progress.
 */
export const taskContextProvider: Provider = {
  name: "TASK_CONTEXT",
  description: "Provides context about the current active task and recent task activity",
  dynamic: true,

  get: async (
    _runtime: IAgentRuntime,
    _message: Memory,
    _state?: State
  ): Promise<ProviderResult> => {
    const taskManager = getTaskManager();
    const currentTask = taskManager.getCurrentTask();
    const allTasks = taskManager.getTasks();

    // If no tasks at all
    if (allTasks.length === 0) {
      return {
        text: "No tasks have been created yet.",
        values: {
          hasTask: false,
          taskCount: 0,
        },
        data: {
          currentTask: null,
          tasks: [],
        },
      };
    }

    // Build context string
    let contextText = "";

    // Current task details
    if (currentTask) {
      contextText += `## Current Task: ${currentTask.name}\n`;
      contextText += `**Status:** ${getStatusEmoji(currentTask.status)} ${currentTask.status}\n`;
      contextText += `**Progress:** ${currentTask.progress}%\n`;
      contextText += `**Description:** ${currentTask.description}\n\n`;

      // Steps
      if (currentTask.steps.length > 0) {
        contextText += "### Steps:\n";
        for (const step of currentTask.steps) {
          contextText += `- [${getStatusEmoji(step.status)}] ${step.description}\n`;
        }
        contextText += "\n";
      }

      // Recent output
      if (currentTask.output.length > 0) {
        const recentOutput = currentTask.output.slice(-15).join("\n");
        contextText += "### Recent Output:\n```\n" + recentOutput + "\n```\n\n";
      }

      // Error if failed
      if (currentTask.error) {
        contextText += `### Error:\n\`\`\`\n${currentTask.error}\n\`\`\`\n\n`;
      }

      // Result if completed
      if (currentTask.result) {
        contextText += "### Result:\n";
        contextText += `- Success: ${currentTask.result.success}\n`;
        contextText += `- Summary: ${currentTask.result.summary}\n`;
        if (currentTask.result.filesModified.length > 0) {
          contextText += `- Files Modified: ${currentTask.result.filesModified.join(", ")}\n`;
        }
        if (currentTask.result.filesCreated.length > 0) {
          contextText += `- Files Created: ${currentTask.result.filesCreated.join(", ")}\n`;
        }
        contextText += "\n";
      }
    }

    // Summary of other tasks
    const otherTasks = allTasks.filter(t => t.id !== currentTask?.id);
    if (otherTasks.length > 0) {
      contextText += "## Other Tasks:\n";
      for (const task of otherTasks.slice(0, 5)) {
        contextText += `- [${getStatusEmoji(task.status)}] **${task.name}** (${task.progress}%)\n`;
      }
      if (otherTasks.length > 5) {
        contextText += `- ... and ${otherTasks.length - 5} more tasks\n`;
      }
      contextText += "\n";
    }

    // Statistics
    const running = allTasks.filter(t => t.status === "running").length;
    const completed = allTasks.filter(t => t.status === "completed").length;
    const failed = allTasks.filter(t => t.status === "failed").length;
    const pending = allTasks.filter(t => t.status === "pending").length;

    contextText += `## Task Summary:\n`;
    contextText += `- Running: ${running}\n`;
    contextText += `- Completed: ${completed}\n`;
    contextText += `- Failed: ${failed}\n`;
    contextText += `- Pending: ${pending}\n`;

    return {
      text: contextText.trim(),
      values: {
        hasTask: currentTask !== null,
        taskCount: allTasks.length,
        currentTaskId: currentTask?.id ?? null,
        currentTaskStatus: currentTask?.status ?? null,
        currentTaskProgress: currentTask?.progress ?? 0,
        runningTasks: running,
        completedTasks: completed,
        failedTasks: failed,
        pendingTasks: pending,
      },
      data: {
        currentTask: currentTask ? {
          id: currentTask.id,
          name: currentTask.name,
          status: currentTask.status,
          progress: currentTask.progress,
        } : null,
        tasks: allTasks.map(t => ({
          id: t.id,
          name: t.name,
          status: t.status,
          progress: t.progress,
        })),
      },
    };
  },
};

/**
 * Get emoji for task status
 */
function getStatusEmoji(status: string): string {
  switch (status) {
    case "pending": return "⏳";
    case "running": return "🔄";
    case "completed": return "✅";
    case "failed": return "❌";
    case "paused": return "⏸️";
    default: return "❓";
  }
}
