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
import { CODE_GENERATION_SYSTEM_PROMPT } from "../../lib/prompts.js";
import { getTaskManager } from "../../lib/task-manager.js";

/**
 * Extract language/framework from message
 */
function extractLanguage(text: string): string {
  const lower = text.toLowerCase();
  
  const languages = [
    { pattern: /typescript|\.ts\b/i, name: "TypeScript" },
    { pattern: /javascript|\.js\b/i, name: "JavaScript" },
    { pattern: /python|\.py\b/i, name: "Python" },
    { pattern: /rust|\.rs\b/i, name: "Rust" },
    { pattern: /go(lang)?|\.go\b/i, name: "Go" },
    { pattern: /java\b|\.java\b/i, name: "Java" },
    { pattern: /c\+\+|cpp|\.cpp\b/i, name: "C++" },
    { pattern: /c#|csharp|\.cs\b/i, name: "C#" },
    { pattern: /ruby|\.rb\b/i, name: "Ruby" },
    { pattern: /php|\.php\b/i, name: "PHP" },
    { pattern: /swift|\.swift\b/i, name: "Swift" },
    { pattern: /kotlin|\.kt\b/i, name: "Kotlin" },
    { pattern: /react/i, name: "React/TypeScript" },
    { pattern: /vue/i, name: "Vue.js" },
    { pattern: /angular/i, name: "Angular" },
    { pattern: /express/i, name: "Express.js" },
    { pattern: /node/i, name: "Node.js" },
  ];
  
  for (const { pattern, name } of languages) {
    if (pattern.test(lower)) {
      return name;
    }
  }
  
  return "TypeScript";
}

/**
 * Extract what to generate from message
 */
function extractTask(text: string): string {
  // Remove common prefixes
  let task = text
    .replace(/^(generate|create|write|make|build)\s+(me\s+)?(a\s+)?(some\s+)?/i, "")
    .replace(/\s+(in|using|with)\s+(typescript|javascript|python|etc)\.?$/i, "")
    .trim();
  
  return task || text;
}

/**
 * GENERATE Action - Generate code from description
 * 
 * Claude Code style action for generating code based on requirements.
 */
export const generateAction: Action = {
  name: "GENERATE",
  similes: ["CREATE_CODE", "WRITE_CODE", "MAKE", "BUILD"],
  description: "Generate code based on a description. Specify what you want and optionally the language/framework.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("generate") ||
      text.includes("create") ||
      text.includes("write") ||
      text.includes("make me") ||
      text.includes("build me") ||
      (text.includes("code") && (text.includes("for") || text.includes("that")))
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
    const language = extractLanguage(text);
    const task = extractTask(text);

    taskManager.logToCurrentTask(`Generating ${language} code`);
    taskManager.logToCurrentTask(`Task: ${task}`);

    try {
      const prompt = `Generate ${language} code that ${task}.\n\nRequirements:\n- Write clean, efficient, well-documented code\n- Follow ${language} best practices\n- Include helpful comments\n- Handle edge cases appropriately\n\nProvide the code with a brief explanation of how it works.`;

      const result = await runtime.useModel(ModelType.TEXT_LARGE, {
        prompt,
        system: CODE_GENERATION_SYSTEM_PROMPT,
        maxTokens: 4000,
        temperature: 0.5,
      });

      const generated = typeof result === "string" 
        ? result.trim() 
        : (result as { text?: string })?.text?.trim() || "I couldn't generate code.";

      const response = `## Generated ${language} Code\n\n${generated}`;
      
      taskManager.logToCurrentTask(`Generated ${language} code`);
      await callback?.({ text: response });

      return {
        success: true,
        text: response,
        data: { language, task },
      };
    } catch (err) {
      const error = err as Error;
      const errorMsg = `Error generating code: ${error.message}`;
      
      logger.error(`GENERATE error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "generate a function that sorts an array using quicksort" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll generate a quicksort implementation...", actions: ["GENERATE"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "create a REST API endpoint for user authentication in Express" },
      },
      {
        name: "{{agent}}",
        content: { text: "I'll generate the authentication endpoint...", actions: ["GENERATE"] },
      },
    ],
  ],
};
