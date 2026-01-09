import {
  type Action,
  type ActionResult,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  logger,
} from "@elizaos/core";
import * as fs from "fs/promises";
import * as path from "path";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";

/**
 * Extract file path from user message
 */
function extractFilePath(text: string): string {
  // Match patterns like:
  // - "read file.txt"
  // - "show me src/index.ts"
  // - "view the package.json"
  // - "read ./config/settings.json"
  
  const patterns = [
    /(?:read|show|view|open|cat)\s+(?:the\s+)?(?:file\s+)?["']?([^\s"']+)["']?/i,
    /(?:content|contents)\s+(?:of\s+)?["']?([^\s"']+)["']?/i,
    /["']([^"']+\.[a-zA-Z0-9]+)["']/,
    /`([^`]+\.[a-zA-Z0-9]+)`/,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1];
    }
  }

  // Last resort: look for anything that looks like a file path
  const pathPattern = /(?:\.\/|\/)?[\w\-./]+\.[a-zA-Z0-9]+/;
  const pathMatch = text.match(pathPattern);
  return pathMatch?.[0] ?? "";
}

export const readFileAction: Action = {
  name: "READ_FILE",
  similes: ["VIEW_FILE", "OPEN_FILE", "CAT_FILE", "SHOW_FILE", "GET_FILE"],
  description: "Read the contents of a file from the filesystem. Use this when you need to view or inspect a file's contents.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("read") ||
      text.includes("show") ||
      text.includes("view") ||
      text.includes("open") ||
      text.includes("cat") ||
      text.includes("content")
    );
  },

  handler: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state: State | undefined,
    _options: Record<string, unknown> | undefined,
    callback?: HandlerCallback
  ): Promise<ActionResult> => {
    const taskManager = getTaskManager();
    const filepath = extractFilePath(message.content.text ?? "");

    if (!filepath) {
      const errorMsg = "Could not determine which file to read. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.resolve(getCwd(), filepath);
    taskManager.logToCurrentTask(`Reading file: ${fullPath}`);

    try {
      // Check if file exists
      const stats = await fs.stat(fullPath);
      
      if (stats.isDirectory()) {
        const errorMsg = `${filepath} is a directory, not a file. Use LIST_FILES to view directory contents.`;
        taskManager.logToCurrentTask(`Error: ${errorMsg}`);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const content = await fs.readFile(fullPath, "utf-8");
      
      // Determine file extension for syntax highlighting
      const ext = path.extname(filepath).slice(1) || "txt";
      const result = `**File: ${filepath}**\n\`\`\`${ext}\n${content}\n\`\`\``;

      taskManager.logToCurrentTask(`Successfully read ${content.length} characters`);
      await callback?.({ text: result });

      return {
        success: true,
        text: result,
        data: { filepath, content, size: stats.size },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      let errorMsg: string;

      if (error.code === "ENOENT") {
        errorMsg = `File not found: ${filepath}`;
      } else if (error.code === "EACCES") {
        errorMsg = `Permission denied reading: ${filepath}`;
      } else {
        errorMsg = `Error reading file: ${error.message}`;
      }

      taskManager.logToCurrentTask(`Error: ${errorMsg}`);
      logger.error(`READ_FILE error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "read the package.json file" },
      },
      {
        name: "{{agent}}",
        content: { text: "Reading package.json...", actions: ["READ_FILE"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "show me src/index.ts" },
      },
      {
        name: "{{agent}}",
        content: { text: "Here's the content of src/index.ts:", actions: ["READ_FILE"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "what's in the README.md?" },
      },
      {
        name: "{{agent}}",
        content: { text: "Let me read README.md for you:", actions: ["READ_FILE"] },
      },
    ],
  ],
};
