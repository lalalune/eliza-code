import {
  type Action,
  type ActionResult,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  logger,
} from "@elizaos/core";
import * as fs from "fs/promises";
import * as path from "path";
import { getTaskManager } from "../../lib/task-manager.js";
import { getCwd } from "../providers/cwd.js";

interface FileEntry {
  name: string;
  type: "file" | "directory";
  size?: number;
}

/**
 * Extract directory path from message
 */
function extractDirPath(text: string): string {
  const patterns = [
    /(?:list|ls|show|dir)\s+(?:files?\s+)?(?:in\s+)?["']?([^\s"']+)["']?/i,
    /(?:what'?s?\s+in|contents?\s+of)\s+["']?([^\s"']+)["']?/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1] && !match[1].includes("director")) {
      return match[1];
    }
  }

  // Default to current directory
  return ".";
}

export const listFilesAction: Action = {
  name: "LIST_FILES",
  similes: ["LS", "DIR", "SHOW_DIRECTORY", "LIST_DIRECTORY"],
  description: "List files and directories in a specified path. Use this to explore the project structure.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("list") ||
      text.includes("ls") ||
      text.includes("dir") ||
      text.includes("what's in") ||
      text.includes("show files") ||
      text.includes("show folder") ||
      text.includes("structure")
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
    const dirPath = extractDirPath(message.content.text ?? "");
    const fullPath = path.resolve(getCwd(), dirPath);

    taskManager.logToCurrentTask(`Listing files in: ${fullPath}`);

    try {
      const entries = await fs.readdir(fullPath, { withFileTypes: true });
      const files: FileEntry[] = [];

      for (const entry of entries) {
        // Skip hidden files by default
        if (entry.name.startsWith(".")) continue;

        const entryPath = path.join(fullPath, entry.name);
        const fileEntry: FileEntry = {
          name: entry.name,
          type: entry.isDirectory() ? "directory" : "file",
        };

        if (entry.isFile()) {
          try {
            const stats = await fs.stat(entryPath);
            fileEntry.size = stats.size;
          } catch {
            // Ignore stat errors
          }
        }

        files.push(fileEntry);
      }

      // Sort: directories first, then files, alphabetically
      files.sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === "directory" ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });

      // Format output
      const lines = files.map((f) => {
        if (f.type === "directory") {
          return `📁 ${f.name}/`;
        }
        const sizeStr = f.size !== undefined ? ` (${formatSize(f.size)})` : "";
        return `📄 ${f.name}${sizeStr}`;
      });

      const result = `**Directory: ${dirPath}**\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n\n${files.length} items`;

      taskManager.logToCurrentTask(`Found ${files.length} items`);
      await callback?.({ text: result });

      return {
        success: true,
        text: result,
        data: { path: dirPath, files },
      };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      let errorMsg: string;

      if (error.code === "ENOENT") {
        errorMsg = `Directory not found: ${dirPath}`;
      } else if (error.code === "ENOTDIR") {
        errorMsg = `${dirPath} is not a directory`;
      } else if (error.code === "EACCES") {
        errorMsg = `Permission denied: ${dirPath}`;
      } else {
        errorMsg = `Error listing directory: ${error.message}`;
      }

      taskManager.logToCurrentTask(`Error: ${errorMsg}`);
      logger.error(`LIST_FILES error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "list files in src" },
      },
      {
        name: "{{agent}}",
        content: { text: "Here are the files in src/:", actions: ["LIST_FILES"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "what's in the current directory?" },
      },
      {
        name: "{{agent}}",
        content: { text: "Let me show you the project structure:", actions: ["LIST_FILES"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "ls" },
      },
      {
        name: "{{agent}}",
        content: { text: "Listing current directory:", actions: ["LIST_FILES"] },
      },
    ],
  ],
};

/**
 * Format file size in human-readable format
 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
