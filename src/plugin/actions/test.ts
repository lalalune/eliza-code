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
    /(?:test|tests? for)\s+(?:the\s+)?(?:file\s+)?["']?([^\s"']+\.[a-zA-Z]+)["']?/i,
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
 * Extract testing framework from message
 */
function extractFramework(text: string): string {
  const lower = text.toLowerCase();
  
  if (lower.includes("jest")) return "Jest";
  if (lower.includes("vitest")) return "Vitest";
  if (lower.includes("mocha")) return "Mocha";
  if (lower.includes("pytest")) return "pytest";
  if (lower.includes("unittest")) return "unittest";
  if (lower.includes("rspec")) return "RSpec";
  if (lower.includes("go test")) return "Go testing";
  
  // Default based on file extension
  if (lower.includes(".ts") || lower.includes(".js")) return "Vitest";
  if (lower.includes(".py")) return "pytest";
  if (lower.includes(".rb")) return "RSpec";
  if (lower.includes(".go")) return "Go testing";
  
  return "Vitest";
}

/**
 * TEST Action - Generate tests for code
 * 
 * Claude Code style action for generating test code.
 */
export const testAction: Action = {
  name: "TEST",
  similes: ["WRITE_TESTS", "GENERATE_TESTS", "CREATE_TESTS", "UNIT_TEST"],
  description: "Generate tests for code in a file. Specify the testing framework for targeted test generation.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("test") ||
      text.includes("spec") ||
      text.includes("coverage")
    ) && (
      text.includes("write") ||
      text.includes("generate") ||
      text.includes("create") ||
      text.includes("for")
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
    const framework = extractFramework(text);

    if (!filePath) {
      const errorMsg = "Could not determine which file to write tests for. Please specify a file path.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.isAbsolute(filePath) 
      ? filePath 
      : path.join(getCwd(), filePath);

    taskManager.logToCurrentTask(`Generating tests for: ${filePath}`);
    taskManager.logToCurrentTask(`Framework: ${framework}`);

    try {
      const content = await fs.readFile(fullPath, "utf-8");
      const fileContext = createFileContextBlock(filePath, content);

      const prompt = `Please write comprehensive tests for this code:\n\n${fileContext}\n\nTesting framework: ${framework}\n\nRequirements:\n- Cover all public functions/methods\n- Include edge cases and error conditions\n- Use descriptive test names\n- Add setup/teardown if needed\n- Follow ${framework} best practices\n\nProvide the complete test file.`;

      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt,
        system: CODE_GENERATION_SYSTEM_PROMPT,
        maxTokens: 5000,
        temperature: 0.4,
      });

      const tests = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate tests.";

      const response = `## Tests for \`${filePath}\` (${framework})\n\n${tests}`;
      
      taskManager.logToCurrentTask(`Generated tests for ${filePath}`);
      await callback?.({ text: response });

      return {
        success: true,
        text: response,
        data: { filePath, framework },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      
      if (error.code === "ENOENT") {
        const elizaError = createFileNotFoundError(fullPath);
        const errorMsg = formatErrorForDisplay(elizaError);
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const errorMsg = `Error generating tests: ${error.message}`;
      logger.error(`TEST error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "write tests for utils.ts" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll generate tests for that file...", actions: ["TEST"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "create jest tests for auth.js" },
      },
      {
        name: "{{agent}}",
        content: { text: "Generating Jest tests...", actions: ["TEST"] },
      },
    ],
  ],
};
