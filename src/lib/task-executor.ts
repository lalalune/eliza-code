import {
  type AgentRuntime,
  ModelType,
} from "@elizaos/core";
import * as fs from "fs/promises";
import * as path from "path";
import { exec } from "child_process";
import { promisify } from "util";
import { getTaskManager } from "./task-manager.js";
import { getCwd } from "../plugin/providers/cwd.js";
import type { Task } from "../types.js";

const execAsync = promisify(exec);

// ============================================================================
// Tool Definitions - The actual tools the executor can use
// ============================================================================

interface ToolResult {
  success: boolean;
  output: string;
  data?: Record<string, unknown>;
}

/**
 * Read a file and return its contents
 */
async function readFile(filepath: string): Promise<ToolResult> {
  try {
    const fullPath = path.resolve(getCwd(), filepath);
    const content = await fs.readFile(fullPath, "utf-8");
    return {
      success: true,
      output: `File ${filepath} (${content.length} chars):\n${content.substring(0, 2000)}${content.length > 2000 ? "\n...(truncated)" : ""}`,
      data: { filepath, size: content.length },
    };
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    return {
      success: false,
      output: `Error reading ${filepath}: ${error.code === "ENOENT" ? "File not found" : error.message}`,
    };
  }
}

/**
 * Write content to a file (create or overwrite)
 */
async function writeFile(filepath: string, content: string): Promise<ToolResult> {
  try {
    const fullPath = path.resolve(getCwd(), filepath);
    // Ensure directory exists
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf-8");
    return {
      success: true,
      output: `Created/wrote ${filepath} (${content.length} chars)`,
      data: { filepath, size: content.length },
    };
  } catch (err) {
    const error = err as Error;
    return {
      success: false,
      output: `Error writing ${filepath}: ${error.message}`,
    };
  }
}

/**
 * Edit a file by replacing text
 */
async function editFile(filepath: string, oldStr: string, newStr: string): Promise<ToolResult> {
  try {
    const fullPath = path.resolve(getCwd(), filepath);
    const content = await fs.readFile(fullPath, "utf-8");
    
    if (!content.includes(oldStr)) {
      return {
        success: false,
        output: `Could not find the specified text in ${filepath}`,
      };
    }
    
    const newContent = content.replace(oldStr, newStr);
    await fs.writeFile(fullPath, newContent, "utf-8");
    return {
      success: true,
      output: `Edited ${filepath}: replaced ${oldStr.length} chars with ${newStr.length} chars`,
      data: { filepath },
    };
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    return {
      success: false,
      output: `Error editing ${filepath}: ${error.code === "ENOENT" ? "File not found" : error.message}`,
    };
  }
}

/**
 * List files in a directory
 */
async function listFiles(dirPath: string): Promise<ToolResult> {
  try {
    const fullPath = path.resolve(getCwd(), dirPath);
    const entries = await fs.readdir(fullPath, { withFileTypes: true });
    const items = entries
      .filter(e => !e.name.startsWith("."))
      .map(e => `${e.isDirectory() ? "📁" : "📄"} ${e.name}${e.isDirectory() ? "/" : ""}`)
      .join("\n");
    return {
      success: true,
      output: `Contents of ${dirPath}:\n${items}`,
      data: { path: dirPath, count: entries.length },
    };
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    return {
      success: false,
      output: `Error listing ${dirPath}: ${error.code === "ENOENT" ? "Directory not found" : error.message}`,
    };
  }
}

/**
 * Execute a shell command
 */
async function executeShell(command: string): Promise<ToolResult> {
  // Safety check - block dangerous commands
  const blocked = ["rm -rf /", "rm -rf ~", "sudo rm", "mkfs", "dd if=/dev"];
  if (blocked.some(b => command.toLowerCase().includes(b))) {
    return {
      success: false,
      output: `Blocked dangerous command: ${command}`,
    };
  }

  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd: getCwd(),
      timeout: 30000,
      maxBuffer: 5 * 1024 * 1024,
    });
    return {
      success: true,
      output: `$ ${command}\n${stdout}${stderr ? `\nstderr: ${stderr}` : ""}`.substring(0, 2000),
      data: { command, exitCode: 0 },
    };
  } catch (err) {
    const error = err as Error & { stderr?: string; code?: number };
    return {
      success: false,
      output: `Command failed: ${command}\n${error.stderr || error.message}`.substring(0, 1000),
      data: { command, exitCode: error.code },
    };
  }
}

// ============================================================================
// Tool Call Parser - Extract tool calls from LLM response
// ============================================================================

interface ToolCall {
  name: string;
  args: Record<string, string>;
}

/**
 * Find the matching closing parenthesis, handling nested parens and quoted strings
 */
function findMatchingParen(text: string, startIdx: number): number {
  let depth = 1;
  let inString = false;
  let stringChar = "";
  let i = startIdx;
  
  while (i < text.length && depth > 0) {
    const char = text[i];
    const prevChar = i > 0 ? text[i - 1] : "";
    
    if (inString) {
      if (char === stringChar && prevChar !== "\\") {
        inString = false;
      }
    } else {
      if (char === '"' || char === "'" || char === "`") {
        inString = true;
        stringChar = char;
      } else if (char === "(") {
        depth++;
      } else if (char === ")") {
        depth--;
      }
    }
    i++;
  }
  
  return depth === 0 ? i - 1 : -1;
}

/**
 * Parse a quoted string value, handling escaped quotes
 */
function parseQuotedValue(text: string, startIdx: number): { value: string; endIdx: number } | null {
  const quote = text[startIdx];
  if (quote !== '"' && quote !== "'" && quote !== "`") {
    return null;
  }
  
  let value = "";
  let i = startIdx + 1;
  
  while (i < text.length) {
    const char = text[i];
    
    if (char === "\\" && i + 1 < text.length) {
      // Handle escape sequences
      const next = text[i + 1];
      if (next === quote || next === "\\") {
        value += next;
        i += 2;
        continue;
      } else if (next === "n") {
        value += "\n";
        i += 2;
        continue;
      } else if (next === "t") {
        value += "\t";
        i += 2;
        continue;
      }
    }
    
    if (char === quote) {
      return { value, endIdx: i };
    }
    
    value += char;
    i++;
  }
  
  // No closing quote found - return what we have
  return { value, endIdx: i };
}

/**
 * Parse tool calls from LLM response.
 * Supports two formats:
 * 1. TOOL: tool_name(arg1="value1", arg2="value2")
 * 2. TOOL: write_file(filepath="...") followed by ```code block```
 */
function parseToolCalls(text: string): ToolCall[] {
  const calls: ToolCall[] = [];
  
  // Find all TOOL: occurrences
  const toolPattern = /TOOL:\s*(\w+)\s*\(/g;
  let toolMatch;
  
  while ((toolMatch = toolPattern.exec(text)) !== null) {
    const name = toolMatch[1];
    const argsStart = toolMatch.index + toolMatch[0].length;
    const argsEnd = findMatchingParen(text, argsStart);
    
    if (argsEnd === -1) continue;
    
    const argsStr = text.substring(argsStart, argsEnd);
    const args: Record<string, string> = {};
    
    // Parse arguments: key="value" or key='value' or key=`value`
    let i = 0;
    while (i < argsStr.length) {
      // Skip whitespace and commas
      while (i < argsStr.length && /[\s,]/.test(argsStr[i])) i++;
      if (i >= argsStr.length) break;
      
      // Find key
      const keyMatch = argsStr.substring(i).match(/^(\w+)\s*=/);
      if (!keyMatch) {
        i++;
        continue;
      }
      
      const key = keyMatch[1];
      i += keyMatch[0].length;
      
      // Skip whitespace
      while (i < argsStr.length && /\s/.test(argsStr[i])) i++;
      
      // Parse value
      const result = parseQuotedValue(argsStr, i);
      if (result) {
        args[key] = result.value;
        i = result.endIdx + 1;
      } else {
        // Unquoted value - read until comma or end
        let value = "";
        while (i < argsStr.length && argsStr[i] !== ",") {
          value += argsStr[i];
          i++;
        }
        args[key] = value.trim();
      }
    }
    
    // For write_file, extract content from various formats
    if (name === "write_file" || name === "writefile") {
      const afterTool = text.substring(toolMatch.index);
      
      // Try CONTENT_START/CONTENT_END markers first (most reliable)
      const contentMarkerMatch = afterTool.match(/CONTENT_START\n?([\s\S]*?)\n?CONTENT_END/);
      if (contentMarkerMatch) {
        args.content = contentMarkerMatch[1];
      }
      // Try code block format
      else {
        const codeBlockMatch = afterTool.match(/```[\w]*\n?([\s\S]*?)```/);
        if (codeBlockMatch && codeBlockMatch[1].length > 10) {
          args.content = codeBlockMatch[1];
        }
      }
      // Fallback: try inline content (less reliable)
      if (!args.content || args.content.length < 20) {
        const inlineMatch = afterTool.match(/content\s*=\s*["'`]([\s\S]*?)["'`]\s*\)/);
        if (inlineMatch && inlineMatch[1].length > (args.content?.length || 0)) {
          args.content = inlineMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, '"');
        }
      }
    }
    
    calls.push({ name, args });
  }
  
  return calls;
}

/**
 * Execute a parsed tool call
 */
async function executeTool(call: ToolCall): Promise<ToolResult> {
  switch (call.name.toLowerCase()) {
    case "read_file":
    case "readfile":
      return readFile(call.args.filepath || call.args.path || "");
    
    case "write_file":
    case "writefile":
      return writeFile(
        call.args.filepath || call.args.path || "",
        call.args.content || ""
      );
    
    case "edit_file":
    case "editfile":
      return editFile(
        call.args.filepath || call.args.path || "",
        call.args.old_str || call.args.oldStr || "",
        call.args.new_str || call.args.newStr || ""
      );
    
    case "list_files":
    case "listfiles":
    case "ls":
      return listFiles(call.args.path || call.args.dir || ".");
    
    case "shell":
    case "execute":
    case "run":
      return executeShell(call.args.command || call.args.cmd || "");
    
    default:
      return {
        success: false,
        output: `Unknown tool: ${call.name}`,
      };
  }
}

// ============================================================================
// Task Executor - The Real Agent Loop
// ============================================================================

const SYSTEM_PROMPT = `You are a coding assistant. Execute tasks using these tools:

AVAILABLE TOOLS:
1. TOOL: read_file(filepath="path/to/file")
2. TOOL: list_files(path="directory") 
3. TOOL: shell(command="your command")
4. TOOL: edit_file(filepath="file", old_str="find this", new_str="replace with")
5. TOOL: write_file(filepath="path/to/file")
   CONTENT_START
   put file content here - can be multiple lines
   CONTENT_END

IMPORTANT RULES:
- Call ONE tool per response, then wait for the result.
- For write_file: Use CONTENT_START and CONTENT_END markers (not quotes or backticks).
- Write COMPLETE code - never truncate with "..." or comments like "rest of code".
- Say "DONE: summary" when the task is finished.

Working directory: {cwd}`;

export class TaskExecutor {
  private runtime: AgentRuntime;
  private runningTasks: Set<string> = new Set();

  constructor(runtime: AgentRuntime) {
    this.runtime = runtime;
  }

  /**
   * Generate task description
   */
  async generateTaskDescription(taskName: string, userRequest: string): Promise<string> {
    try {
      const result = await this.runtime.useModel(ModelType.TEXT_SMALL, {
        prompt: `Generate a 1-2 sentence description for: ${taskName}\nContext: ${userRequest}\n\nDescription:`,
        maxTokens: 100,
        temperature: 0.3,
      });
      const text = typeof result === "string" ? result : (result as { text?: string })?.text || "";
      return text.trim() || userRequest;
    } catch {
      return userRequest;
    }
  }

  /**
   * Call LLM with conversation context
   */
  private async callLLM(messages: Array<{ role: string; content: string }>): Promise<string> {
    const systemPrompt = SYSTEM_PROMPT.replace("{cwd}", getCwd());
    
    // Build prompt from messages
    const prompt = messages.map(m => 
      m.role === "user" ? `User: ${m.content}` : `Assistant: ${m.content}`
    ).join("\n\n");

    const result = await this.runtime.useModel(ModelType.TEXT_LARGE, {
      prompt: `${systemPrompt}\n\n${prompt}\n\nAssistant:`,
      maxTokens: 4096,
      temperature: 0.2,
    });

    return typeof result === "string" ? result : (result as { text?: string })?.text || "";
  }

  /**
   * Execute a task using the real agent loop
   */
  async executeTask(taskId: string): Promise<void> {
    const taskManager = getTaskManager();
    const task = taskManager.getTask(taskId);

    if (!task) {
      console.error(`Task ${taskId} not found`);
      return;
    }

    if (this.runningTasks.has(taskId)) {
      taskManager.appendOutput(taskId, "⚠️ Task is already running");
      return;
    }

    this.runningTasks.add(taskId);
    taskManager.updateTaskStatus(taskId, "running");
    taskManager.appendOutput(taskId, `🚀 Starting: ${task.name}`);
    taskManager.appendOutput(taskId, `📝 ${task.description}`);
    taskManager.appendOutput(taskId, ``);

    const filesCreated: string[] = [];
    const filesModified: string[] = [];

    try {
      // Initial conversation
      const messages: Array<{ role: string; content: string }> = [
        {
          role: "user",
          content: `Execute this task: ${task.name}\n\nDescription: ${task.description}\n\nStart by examining what's needed, then implement it step by step.`,
        },
      ];

      let iteration = 0;
      const maxIterations = 20; // Safety limit
      let progress = 0;

      // THE CORE AGENT LOOP - from the article
      while (iteration < maxIterations) {
        iteration++;
        
        // Check if paused
        if (taskManager.isTaskPaused(taskId)) {
          taskManager.appendOutput(taskId, "⏸️ Task paused");
          return;
        }

        taskManager.appendOutput(taskId, `\n--- Iteration ${iteration} ---`);

        // Call LLM
        const response = await this.callLLM(messages);
        taskManager.appendOutput(taskId, `🤖 ${response.substring(0, 500)}${response.length > 500 ? "..." : ""}`);

        // Check if done
        if (response.includes("DONE:")) {
          const summary = response.split("DONE:")[1]?.trim() || "Task completed";
          taskManager.appendOutput(taskId, ``);
          taskManager.appendOutput(taskId, `✅ ${summary}`);
          break;
        }

        // Parse and execute tool calls
        const toolCalls = parseToolCalls(response);
        
        if (toolCalls.length === 0) {
          // No tool calls and not done - prompt for action
          messages.push({ role: "assistant", content: response });
          messages.push({ 
            role: "user", 
            content: "Continue with the task. Use TOOL: to call tools, or say DONE: when finished." 
          });
          continue;
        }

        // Execute each tool call
        const results: string[] = [];
        for (const call of toolCalls) {
          taskManager.appendOutput(taskId, `🔧 ${call.name}(${JSON.stringify(call.args).substring(0, 100)}...)`);
          
          const result = await executeTool(call);
          results.push(`[${call.name}] ${result.output}`);
          
          // Track file changes
          if (result.success && result.data?.filepath) {
            const filepath = result.data.filepath as string;
            if (call.name.includes("write")) {
              filesCreated.push(filepath);
            } else if (call.name.includes("edit")) {
              filesModified.push(filepath);
            }
          }
          
          taskManager.appendOutput(taskId, result.success ? `  ✓ ${result.output.substring(0, 200)}` : `  ✗ ${result.output}`);
        }

        // Add to conversation
        messages.push({ role: "assistant", content: response });
        messages.push({ role: "user", content: `Tool results:\n${results.join("\n")}\n\nContinue with the task.` });

        // Update progress
        progress = Math.min(90, progress + Math.round(70 / maxIterations));
        taskManager.updateTaskProgress(taskId, progress);
      }

      // Complete
      taskManager.updateTaskProgress(taskId, 100);
      taskManager.appendOutput(taskId, ``);
      taskManager.appendOutput(taskId, `🎉 Task completed in ${iteration} iterations`);
      taskManager.setTaskResult(taskId, {
        success: true,
        summary: `Completed "${task.name}" - ${filesCreated.length} files created, ${filesModified.length} modified`,
        filesCreated,
        filesModified,
      });

    } catch (error) {
      const err = error as Error;
      taskManager.appendOutput(taskId, `❌ Error: ${err.message}`);
      taskManager.setTaskResult(taskId, {
        success: false,
        summary: `Failed: ${err.message}`,
        filesCreated,
        filesModified,
        error: err.message,
      });
    } finally {
      this.runningTasks.delete(taskId);
    }
  }

  /**
   * Start task in background
   */
  startTask(taskId: string): void {
    this.executeTask(taskId).catch(err => {
      console.error(`Task ${taskId} failed:`, err);
    });
  }
}

// Singleton
let executorInstance: TaskExecutor | null = null;

export function getTaskExecutor(runtime?: AgentRuntime): TaskExecutor {
  if (!executorInstance && runtime) {
    executorInstance = new TaskExecutor(runtime);
  }
  if (!executorInstance) {
    throw new Error("TaskExecutor not initialized");
  }
  return executorInstance;
}

export function initTaskExecutor(runtime: AgentRuntime): TaskExecutor {
  executorInstance = new TaskExecutor(runtime);
  return executorInstance;
}
