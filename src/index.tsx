#!/usr/bin/env node
import "dotenv/config";
import React from "react";
import { render } from "ink";
import { App } from "./App.js";
import { initializeAgent, shutdownAgent } from "./lib/agent.js";
import { resetTaskManager } from "./lib/task-manager.js";
import { resetChatManager } from "./lib/chat-manager.js";

// Check if running in interactive mode
const isInteractive = process.stdin.isTTY && process.stdout.isTTY;

async function main() {
  console.log("⚡ Starting Eliza Code...\n");

  if (!isInteractive) {
    console.error("❌ Eliza Code requires an interactive terminal.");
    console.error("   Please run this command directly in your terminal (not via script or pipe).");
    process.exit(1);
  }

  let runtime;
  let inkInstance;

  try {
    // Initialize the agent
    runtime = await initializeAgent();
    console.log("✅ Agent ready!\n");

    // Render the app
    inkInstance = render(<App runtime={runtime} />);

    // Wait for the app to exit
    await inkInstance.waitUntilExit();

  } catch (error) {
    console.error("❌ Failed to start Eliza Code:");
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  } finally {
    // Cleanup
    if (runtime) {
      await shutdownAgent(runtime);
    }
    resetTaskManager();
    resetChatManager();
    console.log("\n👋 Eliza Code closed.");
  }
}

// Handle uncaught errors
process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
  process.exit(1);
});

// Run the app
main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
