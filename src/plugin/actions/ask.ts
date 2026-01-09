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
import { CODE_ASSISTANT_SYSTEM_PROMPT } from "../../lib/prompts.js";
import { getTaskManager } from "../../lib/task-manager.js";

/**
 * ASK Action - Ask a coding question
 * 
 * Claude Code style action for general coding questions.
 */
export const askAction: Action = {
  name: "ASK",
  similes: ["QUESTION", "HELP", "QUERY"],
  description: "Ask a coding question and get an intelligent answer. Use this for general programming questions, best practices, or conceptual explanations.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("?") ||
      text.includes("how") ||
      text.includes("what") ||
      text.includes("why") ||
      text.includes("explain") ||
      text.includes("help")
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
    const question = message.content.text ?? "";

    taskManager.logToCurrentTask(`Asking: ${question.substring(0, 100)}...`);

    try {
      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt: question,
        system: CODE_ASSISTANT_SYSTEM_PROMPT,
        maxTokens: 2000,
        temperature: 0.7,
      });

      const answer = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate a response.";

      taskManager.logToCurrentTask(`Answered question`);
      await callback?.({ text: answer });

      return {
        success: true,
        text: answer,
      };
    } catch (err) {
      const error = err as Error;
      const errorMsg = `Failed to answer question: ${error.message}`;
      
      logger.error(`ASK error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "How do I implement a binary search tree in TypeScript?" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll explain how to implement a binary search tree...", actions: ["ASK"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "What's the difference between let and const?" },
      },
      {
        name: "{{agent}}",
        content: { text: "Let me explain the difference...", actions: ["ASK"] },
      },
    ],
  ],
};
