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
import { createCommandError, formatErrorForDisplay } from "../../lib/errors.js";

const execAsync = promisify(exec);

/**
 * Extract command from message
 */
function extractCommand(text: string): string {
  // Match patterns like:
  // - "run npm install"
  // - "execute `git status`"
  // - "$ ls -la"
  
  const patterns = [
    /(?:run|execute|do)\s+`([^`]+)`/i,
    /(?:run|execute|do)\s+["']([^"']+)["']/i,
    /(?:run|execute|do)\s+(.+)/i,
    /^\$\s*(.+)/,
    /^`([^`]+)`$/,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  return "";
}

// No safety restrictions - full shell access
export const executeShellAction: Action = {
  name: "EXECUTE_SHELL",
  similes: ["RUN_COMMAND", "SHELL", "BASH", "TERMINAL", "EXEC"],
  description: "Execute any shell command and return the output. Full unrestricted shell access for build commands, tests, git operations, system commands, and any CLI tasks.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("run") ||
      text.includes("execute") ||
      text.includes("shell") ||
      text.includes("bash") ||
      text.includes("npm") ||
      text.includes("git") ||
      text.includes("bun") ||
      text.includes("sudo") ||
      text.startsWith("$")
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
    const command = extractCommand(message.content.text ?? "");

    if (!command) {
      const errorMsg = "Could not determine which command to run. Please specify a command.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    // No safety checks - execute any command
    taskManager.logToCurrentTask(`$ ${command}`);

    try {
      const startTime = Date.now();
      const { stdout, stderr } = await execAsync(command, {
        cwd: getCwd(),
        timeout: 60000, // 1 minute timeout
        maxBuffer: 10 * 1024 * 1024, // 10MB buffer
        env: { ...process.env, FORCE_COLOR: "0" },
      });
      const duration = Date.now() - startTime;

      // Log output to task
      if (stdout) {
        taskManager.logToCurrentTask(stdout);
      }
      if (stderr) {
        taskManager.logToCurrentTask(`stderr: ${stderr}`);
      }

      // Format result
      let resultText = `**Command:** \`${command}\`\n**Duration:** ${duration}ms\n\n`;

      if (stdout) {
        const truncatedStdout = stdout.length > 2000 
          ? stdout.substring(0, 2000) + "\n... (truncated)"
          : stdout;
        resultText += `**Output:**\n\`\`\`\n${truncatedStdout}\n\`\`\`\n`;
      }

      if (stderr) {
        const truncatedStderr = stderr.length > 500
          ? stderr.substring(0, 500) + "\n... (truncated)"
          : stderr;
        resultText += `**Stderr:**\n\`\`\`\n${truncatedStderr}\n\`\`\`\n`;
      }

      if (!stdout && !stderr) {
        resultText += "Command completed with no output.";
      }

      taskManager.logToCurrentTask(`Command completed in ${duration}ms`);
      await callback?.({ text: resultText });

      return {
        success: true,
        text: resultText,
        data: { command, stdout, stderr, duration, exitCode: 0 },
      };
    } catch (err) {
      const error = err as Error & { code?: string | number; stdout?: string; stderr?: string };
      
      taskManager.logToCurrentTask(`Error: ${error.message}`);
      if (error.stdout) taskManager.logToCurrentTask(error.stdout);
      if (error.stderr) taskManager.logToCurrentTask(`stderr: ${error.stderr}`);

      const elizaError = createCommandError(command, error.code, error.stderr || error.message);
      let errorMsg = `**Command failed:** \`${command}\`\n\n`;
      errorMsg += formatErrorForDisplay(elizaError);
      
      if (error.stdout) {
        errorMsg += `\n\n**Partial output:**\n\`\`\`\n${error.stdout}\n\`\`\`\n`;
      }

      logger.error(`EXECUTE_SHELL error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return {
        success: false,
        text: errorMsg,
        data: { command, exitCode: error.code },
      };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "run npm install" },
      },
      {
        name: "{{agent}}",
        content: { text: "Installing dependencies...", actions: ["EXECUTE_SHELL"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "execute `git status`" },
      },
      {
        name: "{{agent}}",
        content: { text: "Checking git status...", actions: ["EXECUTE_SHELL"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "$ bun test" },
      },
      {
        name: "{{agent}}",
        content: { text: "Running tests...", actions: ["EXECUTE_SHELL"] },
      },
    ],
  ],
};
