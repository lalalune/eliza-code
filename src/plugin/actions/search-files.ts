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

interface SearchMatch {
  file: string;
  line: number;
  content: string;
}

/**
 * Extract search parameters from message
 */
function extractSearchParams(text: string): { pattern: string; directory: string } {
  let pattern = "";
  let directory = ".";

  // Extract search pattern
  const patternPatterns = [
    /(?:search|find|grep|look)\s+(?:for\s+)?["']([^"']+)["']/i,
    /(?:search|find|grep|look)\s+(?:for\s+)?(\S+)/i,
  ];

  for (const p of patternPatterns) {
    const match = text.match(p);
    if (match?.[1]) {
      pattern = match[1];
      break;
    }
  }

  // Extract directory
  const dirMatch = text.match(/(?:in|within|under)\s+["']?([^\s"']+)["']?/i);
  if (dirMatch?.[1] && !["the", "all", "files"].includes(dirMatch[1].toLowerCase())) {
    directory = dirMatch[1];
  }

  return { pattern, directory };
}

/**
 * Recursively search files for a pattern
 */
async function searchInDirectory(
  dir: string,
  pattern: string,
  matches: SearchMatch[],
  maxMatches: number = 50
): Promise<void> {
  if (matches.length >= maxMatches) return;

  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      if (matches.length >= maxMatches) break;

      // Skip hidden files and common non-code directories
      if (entry.name.startsWith(".")) continue;
      if (["node_modules", "dist", "build", ".git", "coverage"].includes(entry.name)) {
        continue;
      }

      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        await searchInDirectory(fullPath, pattern, matches, maxMatches);
      } else if (entry.isFile()) {
        // Only search text files
        const ext = path.extname(entry.name).toLowerCase();
        const textExtensions = [
          ".ts", ".tsx", ".js", ".jsx", ".json", ".md", ".txt",
          ".html", ".css", ".scss", ".yaml", ".yml", ".toml",
          ".py", ".rb", ".go", ".rs", ".java", ".c", ".cpp", ".h",
          ".sh", ".bash", ".zsh", ".env", ".gitignore", ".dockerignore",
        ];

        if (!textExtensions.includes(ext) && !entry.name.includes(".")) {
          continue;
        }

        try {
          const content = await fs.readFile(fullPath, "utf-8");
          const lines = content.split("\n");

          for (let i = 0; i < lines.length; i++) {
            if (matches.length >= maxMatches) break;

            if (lines[i].toLowerCase().includes(pattern.toLowerCase())) {
              matches.push({
                file: path.relative(getCwd(), fullPath),
                line: i + 1,
                content: lines[i].trim().substring(0, 200),
              });
            }
          }
        } catch {
          // Skip files that can't be read as text
        }
      }
    }
  } catch {
    // Skip directories that can't be read
  }
}

export const searchFilesAction: Action = {
  name: "SEARCH_FILES",
  similes: ["GREP", "FIND_IN_FILES", "SEARCH_CODE"],
  description: "Search for text patterns across files in the project. Use this to find where something is defined or used.",

  validate: async (
    _runtime: IAgentRuntime,
    message: Memory,
    _state?: State
  ): Promise<boolean> => {
    const text = message.content.text?.toLowerCase() ?? "";
    return (
      text.includes("search") ||
      text.includes("find") ||
      text.includes("grep") ||
      text.includes("where is") ||
      text.includes("look for")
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
    const { pattern, directory } = extractSearchParams(message.content.text ?? "");

    if (!pattern) {
      const errorMsg = "Please specify what to search for.";
      await callback?.({ text: errorMsg });
      return { success: false, text: errorMsg };
    }

    const fullPath = path.resolve(getCwd(), directory);
    taskManager.logToCurrentTask(`Searching for "${pattern}" in ${directory}`);

    try {
      const matches: SearchMatch[] = [];
      await searchInDirectory(fullPath, pattern, matches);

      if (matches.length === 0) {
        const result = `No matches found for "${pattern}" in ${directory}`;
        taskManager.logToCurrentTask(result);
        await callback?.({ text: result });
        return { success: true, text: result, data: { pattern, matches: [] } };
      }

      // Group matches by file
      const byFile = new Map<string, SearchMatch[]>();
      for (const match of matches) {
        const existing = byFile.get(match.file) ?? [];
        existing.push(match);
        byFile.set(match.file, existing);
      }

      // Format output
      let resultText = `**Search results for "${pattern}"** (${matches.length} matches in ${byFile.size} files)\n\n`;

      for (const [file, fileMatches] of byFile) {
        resultText += `**${file}**\n`;
        for (const m of fileMatches.slice(0, 5)) {
          resultText += `  Line ${m.line}: \`${m.content}\`\n`;
        }
        if (fileMatches.length > 5) {
          resultText += `  ... and ${fileMatches.length - 5} more matches\n`;
        }
        resultText += "\n";
      }

      taskManager.logToCurrentTask(`Found ${matches.length} matches in ${byFile.size} files`);
      await callback?.({ text: resultText });

      return {
        success: true,
        text: resultText,
        data: { pattern, directory, matches },
      };
    } catch (err) {
      const error = err as Error;
      const errorMsg = `Error searching files: ${error.message}`;

      taskManager.logToCurrentTask(`Error: ${errorMsg}`);
      logger.error(`SEARCH_FILES error: ${error.message}`);
      await callback?.({ text: errorMsg });

      return { success: false, text: errorMsg };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: { text: "search for 'TODO' in the codebase" },
      },
      {
        name: "{{agent}}",
        content: { text: "Searching for TODO comments...", actions: ["SEARCH_FILES"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "find where handleMessage is defined" },
      },
      {
        name: "{{agent}}",
        content: { text: "Searching for handleMessage...", actions: ["SEARCH_FILES"] },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "grep for 'export default' in src" },
      },
      {
        name: "{{agent}}",
        content: { text: "Searching src for exports...", actions: ["SEARCH_FILES"] },
      },
    ],
  ],
};
