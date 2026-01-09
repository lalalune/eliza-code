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
import { CODE_GENERATION_SYSTEM_PROMPT, createFileContextBlock } from "../../lib/prompts.js";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";
import { createFileNotFoundError, formatErrorForDisplay } from "../../lib/errors.js";

/**
 * Extract file path from message
 */
function extractFilePath(text: string): string {
  const patterns = [
    /(?:refactor|improve|clean up|optimize)\s+(?:the\s+)?(?:file\s+)?["']?([^\s"']+\.[a-zA-Z]+)["']?/i,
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

type RefactorFocus = "readability" | "performance" | "simplicity" | "maintainability" | "types" | "general";

/**
 * Extract refactoring focus from message
 */
function extractFocus(text: string): RefactorFocus {
  const lower = text.toLowerCase();
  
  if (lower.includes("performance") || lower.includes("speed") || lower.includes("fast") || lower.includes("optim")) {
    return "performance";
  }
  if (lower.includes("simple") || lower.includes("simplif")) {
    return "simplicity";
  }
  if (lower.includes("maintain") || lower.includes("modular")) {
    return "maintainability";
  }
  if (lower.includes("type") || lower.includes("typescript")) {
    return "types";
  }
  if (lower.includes("read") || lower.includes("clean")) {
    return "readability";
  }
  
  return "general";
}

/**
 * REFACTOR Action - Refactor code
 * 
 * Claude Code style action for refactoring code with focus options.
 */
export const refactorAction: Action = {
  name: "REFACTOR",
  similes: ["IMPROVE", "CLEAN_UP", "OPTIMIZE", "RESTRUCTURE"],
  description: "Refactor code to improve readability, performance, simplicity, or maintainability. Specify the focus area for targeted improvements.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("refactor") ||
      text.includes("improve") ||
      text.includes("clean up") ||
      text.includes("optimize") ||
      text.includes("restructure")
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
    const focus = extractFocus(text);

    if (!filePath) {
      const errorMsg = "Could not determine which file to refactor. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.isAbsolute(filePath) 
      ? filePath 
      : path.join(getCwd(), filePath);

    taskManager.logToCurrentTask(`Refactoring: ${filePath}`);
    taskManager.logToCurrentTask(`Focus: ${focus}`);

    try {
      const content = await fs.readFile(fullPath, "utf-8");
      const fileContext = createFileContextBlock(filePath, content);

      const focusDescriptions: Record<RefactorFocus, string> = {
        readability: "readability and code clarity - improve naming, add comments, simplify complex expressions",
        performance: "performance - optimize algorithms, reduce unnecessary operations, improve efficiency",
        simplicity: "simplicity - reduce complexity, remove redundant code, simplify logic",
        maintainability: "maintainability - improve structure, add proper error handling, make code more modular",
        types: "type safety - add or improve TypeScript types, fix type issues",
        general: "overall quality - improve readability, maintainability, and fix any issues"
      };

      const prompt = `Please refactor this code to improve its ${focusDescriptions[focus]}:\n\n${fileContext}\n\nProvide the refactored code with explanations of the changes made.`;

      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt,
        system: CODE_GENERATION_SYSTEM_PROMPT,
        maxTokens: 4000,
        temperature: 0.3,
      });

      const refactored = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate refactored code.";

      const response = `## Refactored: \`${filePath}\` (Focus: ${focus})\n\n${refactored}`;
      
      taskManager.logToCurrentTask(`Completed refactoring of ${filePath}`);
      await callback?.({ text: response });

      return {
        success: true,
        text: response,
        data: { filePath, focus },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      
      if (error.code === "ENOENT") {
        const elizaError = createFileNotFoundError(fullPath);
        const errorMsg = formatErrorForDisplay(elizaError);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const errorMsg = `Error refactoring file: ${error.message}`;
      logger.error(`REFACTOR error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "refactor utils.ts for performance" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll refactor the file to optimize performance...", actions: ["REFACTOR"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "clean up src/index.js" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll clean up the code for better readability...", actions: ["REFACTOR"] },
      },
    ],
  ],
};
