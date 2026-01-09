import {
  type Action,
  type ActionResult,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  ModelType,
  logger,
} from "@elizaos/core";
import * as fs from "fs/promises";
import * as path from "path";
import { CODE_EXPLANATION_SYSTEM_PROMPT, createFileContextBlock } from "../../lib/prompts.js";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";
import { createFileNotFoundError, formatErrorForDisplay } from "../../lib/errors.js";

/**
 * Extract file path from message
 */
function extractFilePath(text: string): string {
  // Match file paths in various formats
  const patterns = [
    /(?:explain|describe|what does|analyze)\s+(?:the\s+)?(?:file\s+)?["']?([^\s"']+\.[a-zA-Z]+)["']?/i,
    /["']([^\s"']+\.[a-zA-Z]+)["']/,
    /`([^\s`]+\.[a-zA-Z]+)`/,
    /([^\s]+\.[a-zA-Z]{1,10})(?:\s|$)/,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1];
    }
  }

  return "";
}

/**
 * EXPLAIN Action - Explain code in a file
 * 
 * Claude Code style action for explaining code.
 */
export const explainAction: Action = {
  name: "EXPLAIN",
  similes: ["EXPLAIN_CODE", "DESCRIBE_CODE", "ANALYZE_CODE", "WHAT_DOES"],
  description: "Explain what code in a file does. Reads the file and provides a clear, educational explanation.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("explain") ||
      text.includes("what does") ||
      text.includes("describe") ||
      text.includes("how does") ||
      text.includes("analyze")
    ) && (
      text.includes(".") || // Has file extension
      text.includes("file") ||
      text.includes("code")
    );
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State | undefined,
    _options: Record<string, unknown> | undefined,
    callback?: HandlerCallback
  ): Promise<ActionResult> => {
    const taskManager = getTaskManager();
    const text = message.content.text ?? "";
    const filePath = extractFilePath(text);

    if (!filePath) {
      const errorMsg = "Could not determine which file to explain. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.isAbsolute(filePath) 
      ? filePath 
      : path.join(getCwd(), filePath);

    taskManager.logToCurrentTask(`Explaining: ${filePath}`);

    try {
      const content = await fs.readFile(fullPath, "utf-8");
      const fileContext = createFileContextBlock(filePath, content);

      const prompt = `Please explain what this code does in a clear, educational manner:\n\n${fileContext}`;

      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt,
        system: CODE_EXPLANATION_SYSTEM_PROMPT,
        maxTokens: 3000,
        temperature: 0.5,
      });

      const explanation = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate an explanation.";

      const response = `## Explanation of \`${filePath}\`\n\n${explanation}`;
      
      taskManager.logToCurrentTask(`Explained ${filePath}`);
      await callback?.({ text: response });

      return {
        success: true,
        text: response,
        data: { filePath, linesOfCode: content.split('\n').length },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      
      if (error.code === "ENOENT") {
        const elizaError = createFileNotFoundError(fullPath);
        const errorMsg = formatErrorForDisplay(elizaError);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const errorMsg = `Error reading file: ${error.message}`;
      logger.error(`EXPLAIN error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "explain src/index.ts" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll explain what this code does...", actions: ["EXPLAIN"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "what does the utils.js file do?" },
      },
      {
        name: "{{agent}}",
        content: { text: "Let me analyze that file...", actions: ["EXPLAIN"] },
      },
    ],
  ],
};
