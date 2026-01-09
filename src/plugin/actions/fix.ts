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
import { DEBUG_SYSTEM_PROMPT, createFileContextBlock } from "../../lib/prompts.js";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";
import { createFileNotFoundError, formatErrorForDisplay } from "../../lib/errors.js";

/**
 * Extract file path from message
 */
function extractFilePath(text: string): string {
  const patterns = [
    /(?:fix|debug|repair|solve)\s+(?:the\s+)?(?:bug\s+in\s+)?(?:file\s+)?["']?([^\s"']+\.[a-zA-Z]+)["']?/i,
    /(?:in|for)\s+["']?([^\s"']+\.[a-zA-Z]+)["']?/i,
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
 * Extract issue description from message
 */
function extractIssue(text: string): string {
  // Try to extract issue after common patterns
  const patterns = [
    /(?:issue|problem|bug|error)[:\s]+(.+)/i,
    /(?:fix|debug|solve)[^.]+[.]\s*(.+)/i,
    /(?:it|the code|this)\s+(.+?(?:not|doesn't|won't|can't|fails|errors|crashes|breaks)[^.]+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  return "";
}

/**
 * FIX Action - Fix bugs in code
 * 
 * Claude Code style action for debugging and fixing code.
 */
export const fixAction: Action = {
  name: "FIX",
  similes: ["DEBUG", "REPAIR", "SOLVE", "FIX_BUG"],
  description: "Fix bugs or issues in code. Analyzes the code, identifies the problem, and provides a solution.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("fix") ||
      text.includes("debug") ||
      text.includes("repair") ||
      text.includes("solve") ||
      text.includes("bug") ||
      text.includes("error") ||
      text.includes("broken") ||
      text.includes("not working")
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
    const issue = extractIssue(text);

    if (!filePath) {
      const errorMsg = "Could not determine which file to fix. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.isAbsolute(filePath) 
      ? filePath 
      : path.join(getCwd(), filePath);

    taskManager.logToCurrentTask(`Fixing: ${filePath}`);
    if (issue) {
      taskManager.logToCurrentTask(`Issue: ${issue}`);
    }

    try {
      const content = await fs.readFile(fullPath, "utf-8");
      const fileContext = createFileContextBlock(filePath, content);

      let prompt = `Please fix this code:\n\n${fileContext}`;
      
      if (issue) {
        prompt += `\n\nThe specific issue is: ${issue}`;
      } else {
        prompt += `\n\nAnalyze the code for bugs, errors, or issues and provide fixes.`;
      }

      prompt += `\n\nProvide:\n1. What the issue is\n2. Why it's happening\n3. The fixed code\n4. Explanation of the fix`;

      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt,
        system: DEBUG_SYSTEM_PROMPT,
        maxTokens: 4000,
        temperature: 0.3,
      });

      const fix = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate a fix.";

      const response = `## Fix for \`${filePath}\`\n\n${fix}`;
      
      taskManager.logToCurrentTask(`Generated fix for ${filePath}`);
      await callback?.({ text: response });

      return {
        success: true,
        text: response,
        data: { filePath, issue },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      
      if (error.code === "ENOENT") {
        const elizaError = createFileNotFoundError(fullPath);
        const errorMsg = formatErrorForDisplay(elizaError);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const errorMsg = `Error fixing file: ${error.message}`;
      logger.error(`FIX error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "fix the bug in utils.ts" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll analyze the code and fix the issue...", actions: ["FIX"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "debug auth.js - it's not validating tokens correctly" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll investigate the token validation issue...", actions: ["FIX"] },
      },
    ],
  ],
};
