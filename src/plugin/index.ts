import type { Plugin } from "@elizaos/core";

// File operations
import { readFileAction } from "./actions/read-file.js";
import { writeFileAction } from "./actions/write-file.js";
import { editFileAction } from "./actions/edit-file.js";
import { listFilesAction } from "./actions/list-files.js";
import { searchFilesAction } from "./actions/search-files.js";
import { changeDirectoryAction } from "./actions/change-directory.js";

// Code intelligence (Claude Code style)
import { askAction } from "./actions/ask.js";
import { explainAction } from "./actions/explain.js";
import { reviewAction } from "./actions/review.js";
import { refactorAction } from "./actions/refactor.js";
import { fixAction } from "./actions/fix.js";
import { generateAction } from "./actions/generate.js";
import { testAction } from "./actions/test.js";

// Execution
import { executeShellAction } from "./actions/execute-shell.js";
import { gitAction } from "./actions/git.js";
import { createTaskAction } from "./actions/create-task.js";

// Providers
import { taskContextProvider } from "./providers/task-context.js";
import { cwdProvider } from "./providers/cwd.js";

/**
 * Eliza Code Plugin - Claude Code Style
 * 
 * Comprehensive coding assistant capabilities:
 * - File operations (read, write, edit, list, search)
 * - Code intelligence (ask, explain, review, refactor, fix, generate, test)
 * - Unrestricted shell command execution
 * - Git version control
 * - Background task management
 */
export const elizaCodePlugin: Plugin = {
  name: "eliza-code",
  description: "Claude Code style coding assistant with full filesystem and shell access",

  actions: [
    // File operations
    readFileAction,
    writeFileAction,
    editFileAction,
    listFilesAction,
    searchFilesAction,
    changeDirectoryAction,
    
    // Code intelligence
    askAction,
    explainAction,
    reviewAction,
    refactorAction,
    fixAction,
    generateAction,
    testAction,
    
    // Execution
    executeShellAction,
    gitAction,
    createTaskAction,
  ],

  providers: [
    cwdProvider,
    taskContextProvider,
  ],
};

// Export all actions for direct use
export {
  // File operations
  readFileAction,
  writeFileAction,
  editFileAction,
  listFilesAction,
  searchFilesAction,
  changeDirectoryAction,
  
  // Code intelligence
  askAction,
  explainAction,
  reviewAction,
  refactorAction,
  fixAction,
  generateAction,
  testAction,
  
  // Execution
  executeShellAction,
  gitAction,
  createTaskAction,
  
  // Providers
  taskContextProvider,
  cwdProvider,
};

// Export CWD utilities
export { getCwd, setCwd } from "./providers/cwd.js";

// Export prompts and errors
export * from "../lib/prompts.js";
export * from "../lib/errors.js";

export default elizaCodePlugin;
