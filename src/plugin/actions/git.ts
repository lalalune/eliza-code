import {
  type Action,
  type ActionResult,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  logger,
} from "@elizaos/core";
import { exec } from "child_process";
import { promisify } from "util";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";
import { createGitError, formatErrorForDisplay } from "../../lib/errors.js";

const execAsync = promisify(exec);

/**
 * Extract git operation from message
 */
function extractGitOperation(text: string): string {
  // Match patterns like "git status", "git log", etc.
  const patterns = [
    /git\s+(.+)/i,
    /(?:run|execute|do)\s+git\s+(.+)/i,
    /(?:show|get)\s+(?:the\s+)?git\s+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  // Handle shorthand commands
  const lower = text.toLowerCase();
  if (lower.includes("status")) return "status";
  if (lower.includes("log")) return "log --oneline -10";
  if (lower.includes("diff")) return "diff";
  if (lower.includes("branch")) return "branch";
  if (lower.includes("commit")) return "commit";
  if (lower.includes("push")) return "push";
  if (lower.includes("pull")) return "pull";
  if (lower.includes("stash")) return "stash";

  return "";
}

/**
 * GIT Action - Run git commands
 * 
 * Claude Code style action for git operations.
 */
export const gitAction: Action = {
  name: "GIT",
  similes: ["GIT_COMMAND", "VERSION_CONTROL", "REPO"],
  description: "Run git commands for version control operations. Supports all standard git operations.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("git") ||
      text.includes("commit") ||
      text.includes("branch") ||
      text.includes("merge") ||
      text.includes("push") ||
      text.includes("pull") ||
      text.includes("stash")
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
    const text = message.content.text ?? "";
    const operation = extractGitOperation(text);

    if (!operation) {
      const errorMsg = "Could not determine git operation. Please specify a git command.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    taskManager.logToCurrentTask(`$ git ${operation}`);

    try {
      // Check if git is available
      try {
        await execAsync("git --version");
      } catch {
        const errorMsg = "Git is not installed or not in PATH.";
        await callback?.({ text: errorMsg });
        return { success: false, text: errorMsg };
      }

      const startTime = Date.now();
      const { stdout, stderr } = await execAsync(`git ${operation}`, {
        cwd: getCwd(),
        timeout: 60000,
        maxBuffer: 10 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      });
      const duration = Date.now() - startTime;

      // Log output
      if (stdout) {
        taskManager.logToCurrentTask(stdout);
      }
      if (stderr && !stderr.includes("warning:")) {
        taskManager.logToCurrentTask(`stderr: ${stderr}`);
      }

      // Format result
      let resultText = `**Command:** \`git ${operation}\`\n**Duration:** ${duration}ms\n\n`;

      if (stdout) {
        const truncated = stdout.length > 3000 
          ? stdout.substring(0, 3000) + "\n... (truncated)"
          : stdout;
        resultText += `**Output:**\n\`\`\`\n${truncated}\n\`\`\`\n`;
      }

      if (stderr && !stderr.includes("warning:")) {
        resultText += `**Info:**\n\`\`\`\n${stderr}\n\`\`\`\n`;
      }

      if (!stdout && !stderr) {
        resultText += "Command completed successfully with no output.";
      }

      await callback?.({ text: resultText });

      return {
        success: true,
        text: resultText,
        data: { operation, stdout, stderr, duration },
      };
    } catch (err) {
      const error = err as Error & { code?: string | number; stdout?: string; stderr?: string };
      
      taskManager.logToCurrentTask(`Error: ${error.message}`);
      
      const elizaError = createGitError(operation, error.stderr || error.message);
      const errorMsg = formatErrorForDisplay(elizaError);
      
      if (error.stdout) {
        taskManager.logToCurrentTask(error.stdout);
      }

      let fullError = `**Git command failed:** \`git ${operation}\`\n\n`;
      fullError += errorMsg;
      
      if (error.stdout) {
        fullError += `\n\n**Partial output:**\n\`\`\`\n${error.stdout}\n\`\`\``;
      }

      logger.error(`GIT error: ${error.message}`);
      await callback?.({ text: fullError });

      return {
        success: false,
        text: fullError,
        data: { operation, exitCode: error.code },
      };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "git status" },
      },
      {
        name: "{{agent}}",
        content: { text: "Checking git status...", actions: ["GIT"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "show me the recent commits" },
      },
      {
        name: "{{agent}}",
        content: { text: "Getting recent git log...", actions: ["GIT"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "git diff HEAD~1" },
      },
      {
        name: "{{agent}}",
        content: { text: "Showing diff from last commit...", actions: ["GIT"] },
      },
    ],
  ],
};
