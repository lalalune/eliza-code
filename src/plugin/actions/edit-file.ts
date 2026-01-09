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

interface EditParams {
  filepath: string;
  oldStr: string;
  newStr: string;
}

/**
 * Extract edit parameters from the message
 */
function extractEditParams(text: string): EditParams {
  let filepath = "";
  let oldStr = "";
  let newStr = "";

  // Extract file path
  const pathPatterns = [
    /(?:edit|modify|update|change)\s+(?:file\s+)?["']?([^\s"']+\.[a-zA-Z0-9]+)["']?/i,
    /(?:in|file)\s+["']?([^\s"']+\.[a-zA-Z0-9]+)["']?/i,
  ];

  for (const pattern of pathPatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      filepath = match[1];
      break;
    }
  }

  // Extract old and new strings from code blocks
  // Format: ```old\n...\n``` to ```new\n...\n```
  const codeBlocks = text.match(/```[\w]*\n?([\s\S]*?)```/g);
  if (codeBlocks && codeBlocks.length >= 2) {
    oldStr = codeBlocks[0].replace(/```[\w]*\n?/, "").replace(/```$/, "").trim();
    newStr = codeBlocks[1].replace(/```[\w]*\n?/, "").replace(/```$/, "").trim();
  } else if (codeBlocks && codeBlocks.length === 1) {
    // Single code block might be the new content
    newStr = codeBlocks[0].replace(/```[\w]*\n?/, "").replace(/```$/, "").trim();
  }

  // Alternative: look for "replace X with Y" pattern
  const replaceMatch = text.match(/replace\s+["'](.+?)["']\s+with\s+["'](.+?)["']/i);
  if (replaceMatch) {
    oldStr = replaceMatch[1];
    newStr = replaceMatch[2];
  }

  return { filepath, oldStr, newStr };
}

export const editFileAction: Action = {
  name: "EDIT_FILE",
  similes: ["MODIFY_FILE", "UPDATE_FILE", "CHANGE_FILE", "REPLACE_IN_FILE"],
  description: "Edit an existing file by replacing specific text. Provide the file path, the text to find, and the replacement text.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("edit") ||
      text.includes("modify") ||
      text.includes("update") ||
      text.includes("change") ||
      text.includes("replace")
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

    // Extract params from message
    let { filepath, oldStr, newStr } = extractEditParams(text);

    // Check state for pending edit
    if (state?.pendingEdit) {
      const pending = state.pendingEdit as EditParams;
      filepath = filepath || pending.filepath;
      oldStr = oldStr || pending.oldStr;
      newStr = newStr || pending.newStr;
    }

    if (!filepath) {
      const errorMsg = "Could not determine which file to edit. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.resolve(getCwd(), filepath);
    taskManager.logToCurrentTask(`Editing file: ${fullPath}`);

    try {
      // Read existing content
      const originalContent = await fs.readFile(fullPath, "utf-8");

      // If no oldStr provided, we're appending or replacing entire content
      if (!oldStr && newStr) {
        await fs.writeFile(fullPath, newStr, "utf-8");
        const result = `Replaced entire content of ${filepath}`;
        taskManager.logToCurrentTask(result);
        await callback?.({ text: result });
        return {
          success: true,
          text: result,
          data: { filepath, action: "replace" },
        };
      }

      // Check if oldStr exists in the file
      if (!originalContent.includes(oldStr)) {
        const errorMsg = `Could not find the specified text in ${filepath}. The file may have been modified.`;
        taskManager.logToCurrentTask(`Error: ${errorMsg}`);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      // Perform the replacement (only first occurrence)
      const newContent = originalContent.replace(oldStr, newStr);

      // Write the modified content
      await fs.writeFile(fullPath, newContent, "utf-8");

      const result = `Edited ${filepath}: replaced ${oldStr.length} chars with ${newStr.length} chars`;
      taskManager.logToCurrentTask(result);
      await callback?.({ text: result });

      return {
        success: true,
        text: result,
        data: {
          filepath,
          action: "edit",
          oldLength: oldStr.length,
          newLength: newStr.length,
        },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      let errorMsg: string;

      if (error.code === "ENOENT") {
        errorMsg = `File not found: ${filepath}`;
      } else if (error.code === "EACCES") {
        errorMsg = `Permission denied: ${filepath}`;
      } else {
        errorMsg = `Error editing file: ${error.message}`;
      }

      taskManager.logToCurrentTask(`Error: ${errorMsg}`);
      logger.error(`EDIT_FILE error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: {
          text: "edit package.json and replace \"version\": \"1.0.0\" with \"version\": \"1.1.0\"",
        },
      },
      {
        name: "{{agent}}",
        content: { text: "Updating version in package.json...", actions: ["EDIT_FILE"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: {
          text: "in src/config.ts, change:\n```\nconst port = 3000;\n```\nto:\n```\nconst port = process.env.PORT || 3000;\n```",
        },
      },
      {
        name: "{{agent}}",
        content: { text: "Editing src/config.ts...", actions: ["EDIT_FILE"] },
      },
    ],
  ],
};
