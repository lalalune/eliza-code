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
 * Extract file path and content from message or state
 */
function extractWriteParams(text: string): { filepath: string; content: string } {
  let filepath = "";
  
  // Try multiple patterns in order of specificity
  const pathPatterns = [
    // "at ./path/file.ext" or "at path/file.ext"
    /\bat\s+["']?([./\w\-]+\.[a-zA-Z0-9]+)["']?/i,
    // "to ./path/file.ext" or "to path/file.ext"
    /\bto\s+["']?([./\w\-]+\.[a-zA-Z0-9]+)["']?/i,
    // "called file.ext" or "named file.ext"
    /(?:called|named)\s+["']?([./\w\-]+\.[a-zA-Z0-9]+)["']?/i,
    // "file path/file.ext" or "file: path/file.ext"
    /\bfile[:\s]+["']?([./\w\-]+\.[a-zA-Z0-9]+)["']?/i,
    // "write path/file.ext" or "create path/file.ext"
    /(?:write|create|save)\s+(?:to\s+)?(?:a\s+)?(?:new\s+)?(?:file\s+)?["']?([./\w\-]+\.[a-zA-Z0-9]+)["']?/i,
    // Any path-like string with extension (last resort)
    /["'`]([./\w\-]+\.[a-zA-Z0-9]+)["'`]/,
    // Bare filename with common extensions
    /\b([a-zA-Z][\w\-]*\.(?:js|ts|tsx|jsx|py|html|css|json|md|txt|sh|yaml|yml))\b/,
  ];

  for (const pattern of pathPatterns) {
    const match = text.match(pattern);
    if (match?.[1] && !["a", "the", "an", "to", "at", "in"].includes(match[1].toLowerCase())) {
      filepath = match[1];
      break;
    }
  }

  // Try to extract content between code blocks
  const codeBlockMatch = text.match(/```[\w]*\n?([\s\S]*?)```/);
  const content = codeBlockMatch?.[1]?.trim() ?? "";

  return { filepath, content };
}

export const writeFileAction: Action = {
  name: "WRITE_FILE",
  similes: ["CREATE_FILE", "SAVE_FILE", "NEW_FILE"],
  description: "Create a new file or overwrite an existing file with the specified content. Use this when you need to create or completely replace a file.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("write") ||
      text.includes("create") ||
      text.includes("save") ||
      text.includes("new file")
    );
  },

  handler: async (
    _runtime: IAgentRuntime,
    message: Memory,
    state: State | undefined,
    _options: Record<string, unknown> | undefined,
    callback?: HandlerCallback
  ): Promise<ActionResult> => {
    const taskManager = getTaskManager();
    const text = message.content.text ?? "";
    
    // First try to get params from message
    let { filepath, content } = extractWriteParams(text);

    // If content not in message, check state for pending write
    if (!content && state?.pendingWrite) {
      const pending = state.pendingWrite as { filepath?: string; content?: string };
      filepath = filepath || pending.filepath || "";
      content = pending.content || "";
    }

    if (!filepath) {
      const errorMsg = "Could not determine file path. Please specify where to write.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    if (!content) {
      const errorMsg = "No content provided. Please include the file content in a code block.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.resolve(getCwd(), filepath);
    taskManager.logToCurrentTask(`Writing file: ${fullPath}`);

    try {
      // Ensure directory exists
      const dir = path.dirname(fullPath);
      await fs.mkdir(dir, { recursive: true });

      // Check if file exists (for logging)
      let isNew = true;
      try {
        await fs.access(fullPath);
        isNew = false;
      } catch {
        // File doesn't exist, that's fine
      }

      // Write the file
      await fs.writeFile(fullPath, content, "utf-8");

      const action = isNew ? "Created" : "Overwrote";
      const result = `${action} file: ${filepath} (${content.length} characters)`;

      taskManager.logToCurrentTask(result);
      await callback?.({ text: result });

      return {
        success: true,
        text: result,
        data: { filepath, isNew, size: content.length },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      let errorMsg: string;

      if (error.code === "EACCES") {
        errorMsg = `Permission denied writing to: ${filepath}`;
      } else {
        errorMsg = `Error writing file: ${error.message}`;
      }

      taskManager.logToCurrentTask(`Error: ${errorMsg}`);
      logger.error(`WRITE_FILE error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "create a new file hello.txt with content 'Hello World'" },
      },
      {
        name: "{{agent}}",
        content: { text: "Creating hello.txt...", actions: ["WRITE_FILE"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: {
          text: "write this to src/config.ts:\n```typescript\nexport const config = { port: 3000 };\n```",
        },
      },
      {
        name: "{{agent}}",
        content: { text: "Writing to src/config.ts...", actions: ["WRITE_FILE"] },
      },
    ],
  ],
};
