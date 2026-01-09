import {
  type Action,
  type ActionResult,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  logger,
} from "@elizaos/core";
import { getTaskManager } from "../../lib/task-manager.js";
import { getChatManager } from "../../lib/chat-manager.js";
import { getTaskExecutor } from "../../lib/task-executor.js";

interface TaskRequest {
  name: string;
  description: string;
  steps: string[];
}

/**
 * Extract task details from message
 */
function parseTaskRequest(text: string): TaskRequest {
  let name = "";
  let description = "";
  const steps: string[] = [];

  // Try explicit task name patterns first
  const explicitPatterns = [
    /(?:create|start|new)\s+(?:a\s+)?task\s*[:\-]?\s*["']?([^"'\n]+)["']?/i,
    /(?:task|job)\s*[:\-]?\s*["']?([^"'\n]+)["']?/i,
  ];

  for (const pattern of explicitPatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      name = match[1].trim().substring(0, 100);
      break;
    }
  }

  // If no explicit task name, extract the main subject from the request
  if (!name) {
    // Try patterns like "make X", "build X", "implement X", "create X"
    const implicitPatterns = [
      /(?:make|build|implement|create|develop|write)\s+(?:a\s+)?(?:me\s+)?["']?([^"'\n,.]+)["']?/i,
      /(?:can you|please|could you)\s+(?:make|build|implement|create)\s+(?:a\s+)?["']?([^"'\n,.]+)["']?/i,
    ];

    for (const pattern of implicitPatterns) {
      const match = text.match(pattern);
      if (match?.[1]) {
        // Clean up the match - remove trailing words like "game", "app" if they're redundant
        let extracted = match[1].trim();
        // Capitalize first letter
        extracted = extracted.charAt(0).toUpperCase() + extracted.slice(1);
        name = extracted.substring(0, 100);
        break;
      }
    }
  }

  // Final fallback: use first few words
  if (!name) {
    const words = text.split(/\s+/).slice(0, 5).join(" ");
    name = words.substring(0, 50) || "New Task";
  }

  // Extract description - everything after the task name or the whole text
  const descMatch = text.match(/(?:description|details?|about)[:\s]+(.+)/i);
  if (descMatch?.[1]) {
    description = descMatch[1].trim();
  } else {
    // Use the whole text as description if no explicit description
    description = text.substring(0, 500);
  }

  // Extract steps if provided
  const stepsMatch = text.match(/(?:steps?|plan)[:\s]+([\s\S]+?)(?:$|description)/i);
  if (stepsMatch?.[1]) {
    const stepLines = stepsMatch[1].split(/\n|(?:\d+\.)/);
    for (const line of stepLines) {
      const cleaned = line.replace(/^[-*•]\s*/, "").trim();
      if (cleaned.length > 0) {
        steps.push(cleaned);
      }
    }
  }

  return { name, description, steps };
}

export const createTaskAction: Action = {
  name: "CREATE_TASK",
  similes: ["START_TASK", "SPAWN_TASK", "NEW_TASK", "BEGIN_TASK"],
  description: "Create a new background task for complex multi-step work. Use this when you need to perform operations that should run asynchronously.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("task") ||
      text.includes("implement") ||
      text.includes("build") ||
      text.includes("create") ||
      text.includes("develop")
    );
  },

  handler: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state: State | undefined,
    _options: Record<string, unknown> | undefined,
    callback?: HandlerCallback
  ): Promise<ActionResult> => {
    logger.info(`CREATE_TASK handler called with message: ${message.content.text?.substring(0, 100)}`);
    
    const taskManager = getTaskManager();
    const chatManager = getChatManager();
    
    const { name, description, steps } = parseTaskRequest(message.content.text ?? "");
    logger.info(`Parsed task - name: "${name}", description: "${description.substring(0, 50)}..."`);
    
    const roomId = chatManager.getCurrentRoomId();

    try {
      // Create the task
      const task = taskManager.createTask(name, description, roomId);
      
      // Add steps if provided
      for (const stepDesc of steps) {
        taskManager.addStep(task.id, stepDesc);
      }

      // Link task to current room
      chatManager.linkTask(task.id);

      // Update task status to running
      taskManager.updateTaskStatus(task.id, "running");
      taskManager.appendOutput(task.id, `Task "${name}" started`);
      taskManager.appendOutput(task.id, `Description: ${description}`);
      
      if (steps.length > 0) {
        taskManager.appendOutput(task.id, `Steps: ${steps.length}`);
        for (let i = 0; i < steps.length; i++) {
          taskManager.appendOutput(task.id, `  ${i + 1}. ${steps[i]}`);
        }
      }

      // Start the task executor in background
      try {
        const executor = getTaskExecutor();
        executor.startTask(task.id);
        logger.info(`Started task executor for: ${task.id}`);
      } catch (execError) {
        logger.warn(`Could not start task executor: ${(execError as Error).message}`);
        // Task still created, just won't auto-execute
      }

      const result = `✅ Created task: **${task.name}** (ID: ${task.id.substring(0, 8)})\n\n` +
        `**Description:** ${description.substring(0, 200)}${description.length > 200 ? "..." : ""}\n` +
        (steps.length > 0 ? `**Steps:** ${steps.length}\n` : "") +
        `\nThe task is now running in the background. You can continue chatting while it executes.`;

      logger.info(`Created task: ${task.id} - ${task.name}`);
      await callback?.({ text: result });

      return {
        success: true,
        text: result,
        data: { 
          taskId: task.id, 
          name: task.name, 
          steps: steps.length 
        },
      };
    } catch (err) {
      const error = err as Error;
      const errorMsg = `Failed to create task: ${error.message}`;

      logger.error(`CREATE_TASK error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "create a task to implement user authentication" },
      },
      {
        name: "{{agent}}",
        content: {
          text: "Creating task for user authentication implementation...",
          actions: ["CREATE_TASK"],
        },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: {
          text: "start task: REST API\nsteps:\n1. Create routes\n2. Add controllers\n3. Write tests",
        },
      },
      {
        name: "{{agent}}",
        content: {
          text: "Starting REST API task with 3 steps...",
          actions: ["CREATE_TASK"],
        },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "implement a file upload feature" },
      },
      {
        name: "{{agent}}",
        content: {
          text: "I'll create a task to implement file upload...",
          actions: ["CREATE_TASK"],
        },
      },
    ],
  ],
};
