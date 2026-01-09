import {
  type Action,
  type ActionResult,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  logger,
} from "@elizaos/core";
import * as path from "path";
import { getCwd, setCwd } from "../providers/cwd.js";
import { getTaskManager } from "../../lib/task-manager.js";

/**
 * Extract directory path from message
 */
function extractPath(text: string): string {
  // Match patterns like:
  // - "cd src"
  // - "change directory to /Users/foo"
  // - "go to ../parent"
  // - "navigate to ~/projects"
  
  const patterns = [
    /(?:cd|chdir)\s+["']?([^\s"']+)["']?/i,
    /(?:change|switch|go|navigate)\s+(?:to\s+)?(?:directory\s+)?["']?([^\s"']+)["']?/i,
    /(?:directory|folder|path)\s*[:\s]\s*["']?([^\s"']+)["']?/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1];
    }
  }

  return "";
}

export const changeDirectoryAction: Action = {
  name: "CHANGE_DIRECTORY",
  similes: ["CD", "CHDIR", "GO_TO_DIRECTORY", "NAVIGATE"],
  description: "Change the current working directory. Use this to navigate to different parts of the project.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("cd ") ||
      text.includes("chdir") ||
      text.includes("change directory") ||
      text.includes("go to") ||
      text.includes("navigate to")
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
    const targetPath = extractPath(message.content.text ?? "");

    if (!targetPath) {
      // Show current directory
      const cwd = getCwd();
      const result = `Current directory: ${cwd}`;
      await callback?.({ text: result });
      return { success: true, text: result, data: { cwd } };
    }

    const oldCwd = getCwd();
    taskManager.logToCurrentTask(`cd ${targetPath}`);

    // Handle special paths
    let resolvedTarget = targetPath;
    if (targetPath === "~") {
      resolvedTarget = process.env.HOME || "/";
    } else if (targetPath.startsWith("~/")) {
      resolvedTarget = path.join(process.env.HOME || "/", targetPath.slice(2));
    } else if (targetPath === "-") {
      // Go back - for now just go to parent
      resolvedTarget = "..";
    }

    const result = await setCwd(resolvedTarget);

    if (result.success) {
      const msg = `📁 Changed directory:\n   From: ${oldCwd}\n   To: ${result.path}`;
      taskManager.logToCurrentTask(`Changed to: ${result.path}`);
      await callback?.({ text: msg });
      return {
        success: true,
        text: msg,
        data: { oldCwd, newCwd: result.path },
      };
    } else {
      const errorMsg = `❌ ${result.error}`;
      taskManager.logToCurrentTask(`Error: ${result.error}`);
      logger.error(`CHANGE_DIRECTORY error: ${result.error}`);
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "cd src" },
      },
      {
        name: "{{agent}}",
        content: { text: "Changing to src directory...", actions: ["CHANGE_DIRECTORY"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "go to the parent directory" },
      },
      {
        name: "{{agent}}",
        content: { text: "Navigating to parent directory...", actions: ["CHANGE_DIRECTORY"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "change directory to /Users/shaw/projects" },
      },
      {
        name: "{{agent}}",
        content: { text: "Changing to /Users/shaw/projects...", actions: ["CHANGE_DIRECTORY"] },
      },
    ],
  ],
};
