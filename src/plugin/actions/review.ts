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
import { CODE_REVIEW_SYSTEM_PROMPT, createFileContextBlock } from "../../lib/prompts.js";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";
import { createFileNotFoundError, formatErrorForDisplay } from "../../lib/errors.js";

/**
 * Extract file path from message
 */
function extractFilePath(text: string): string {
  const patterns = [
    /(?:review|check|audit|inspect)\s+(?:the\s+)?(?:file\s+)?["']?([^\s"']+\.[a-zA-Z]+)["']?/i,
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
 * Extract focus areas from message
 */
function extractFocusAreas(text: string): string[] {
  const areas: string[] = [];
  const lower = text.toLowerCase();
  
  if (lower.includes("security") || lower.includes("vulnerab")) areas.push("security");
  if (lower.includes("performance") || lower.includes("speed") || lower.includes("fast")) areas.push("performance");
  if (lower.includes("bug") || lower.includes("error") || lower.includes("issue")) areas.push("bugs");
  if (lower.includes("style") || lower.includes("clean") || lower.includes("readab")) areas.push("readability");
  if (lower.includes("type") || lower.includes("typescript")) areas.push("type safety");
  if (lower.includes("test")) areas.push("testability");
  
  return areas.length > 0 ? areas : ["bugs", "security", "performance", "readability"];
}

/**
 * REVIEW Action - Code review
 * 
 * Claude Code style action for reviewing code.
 */
export const reviewAction: Action = {
  name: "REVIEW",
  similes: ["CODE_REVIEW", "AUDIT", "CHECK_CODE", "INSPECT"],
  description: "Review code for bugs, security issues, performance problems, and style. Provides constructive feedback with specific suggestions.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("review") ||
      text.includes("audit") ||
      text.includes("check") ||
      text.includes("inspect") ||
      text.includes("analyze")
    ) && (
      text.includes("code") ||
      text.includes("file") ||
      text.includes(".")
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
    const focusAreas = extractFocusAreas(text);

    if (!filePath) {
      const errorMsg = "Could not determine which file to review. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.isAbsolute(filePath) 
      ? filePath 
      : path.join(getCwd(), filePath);

    taskManager.logToCurrentTask(`Reviewing: ${filePath}`);
    taskManager.logToCurrentTask(`Focus areas: ${focusAreas.join(", ")}`);

    try {
      const content = await fs.readFile(fullPath, "utf-8");
      const fileContext = createFileContextBlock(filePath, content);

      const prompt = `Please review this code thoroughly:\n\n${fileContext}\n\nFocus areas: ${focusAreas.join(", ")}\n\nProvide specific feedback on:\n1. Bugs or potential issues\n2. Security vulnerabilities\n3. Performance optimizations\n4. Code style and readability\n5. Suggestions for improvement`;

      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt,
        system: CODE_REVIEW_SYSTEM_PROMPT,
        maxTokens: 4000,
        temperature: 0.3,
      });

      const review = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate a review.";

      const response = `## Code Review: \`${filePath}\`\n\n${review}`;
      
      taskManager.logToCurrentTask(`Completed review of ${filePath}`);
      await callback?.({ text: response });

      return {
        success: true,
        text: response,
        data: { filePath, focusAreas },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      
      if (error.code === "ENOENT") {
        const elizaError = createFileNotFoundError(fullPath);
        const errorMsg = formatErrorForDisplay(elizaError);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const errorMsg = `Error reviewing file: ${error.message}`;
      logger.error(`REVIEW error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "review src/auth.ts for security issues" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll review the file for security issues...", actions: ["REVIEW"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "code review utils.js" },
      },
      {
        name: "{{agent}}",
        content: { text: "Performing code review...", actions: ["REVIEW"] },
      },
    ],
  ],
};
