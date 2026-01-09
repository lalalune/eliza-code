import * as fs from "fs/promises";
import * as path from "path";
import { getTaskManager } from "./task-manager.js";
import type { Task } from "../types.js";

const DATA_DIR = path.join(process.cwd(), ".eliza-code");
const TASKS_FILE = path.join(DATA_DIR, "tasks.json");

/**
 * TaskPersistence handles saving and loading tasks from a JSON file
 */
export class TaskPersistence {
  private initialized = false;
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;
  private pendingSave = false;

  constructor() {}

  /**
   * Initialize the data directory
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      // Create data directory if it doesn't exist
      await fs.mkdir(DATA_DIR, { recursive: true });
      
      // Check if tasks file exists, create empty one if not
      try {
        await fs.access(TASKS_FILE);
      } catch {
        await fs.writeFile(TASKS_FILE, "[]", "utf-8");
      }

      this.initialized = true;
      console.log("✅ Task persistence initialized");
    } catch (error) {
      console.error("Failed to initialize task persistence:", error);
    }
  }

  /**
   * Save all tasks to file (debounced to avoid too many writes)
   */
  async saveTasks(): Promise<void> {
    if (!this.initialized) return;

    // Debounce saves - wait 500ms after last change before saving
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    
    this.pendingSave = true;
    
    this.saveTimeout = setTimeout(async () => {
      if (!this.pendingSave) return;
      
      try {
        const taskManager = getTaskManager();
        const tasks = taskManager.getTasks();
        
        // Convert to serializable format
        const serializable = tasks.map(task => ({
          ...task,
          createdAt: task.createdAt?.toISOString(),
          startedAt: task.startedAt?.toISOString(),
          completedAt: task.completedAt?.toISOString(),
          steps: task.steps.map(step => ({
            ...step,
            startedAt: step.startedAt?.toISOString(),
            completedAt: step.completedAt?.toISOString(),
          })),
        }));

        await fs.writeFile(TASKS_FILE, JSON.stringify(serializable, null, 2), "utf-8");
        this.pendingSave = false;
      } catch (error) {
        console.error("Failed to save tasks:", error);
      }
    }, 500);
  }

  /**
   * Load all tasks from file
   */
  async loadTasks(): Promise<Task[]> {
    if (!this.initialized) return [];

    try {
      const content = await fs.readFile(TASKS_FILE, "utf-8");
      const data = JSON.parse(content);
      
      if (!Array.isArray(data)) return [];

      // Convert from serialized format
      const tasks: Task[] = data.map((item: Record<string, unknown>) => ({
        id: item.id as string,
        name: item.name as string,
        description: item.description as string || "",
        status: item.status as Task["status"],
        progress: item.progress as number || 0,
        output: (item.output as string[]) || [],
        steps: ((item.steps as Record<string, unknown>[]) || []).map(step => ({
          id: step.id as string,
          description: step.description as string,
          status: step.status as Task["status"],
          output: step.output as string | undefined,
          startedAt: step.startedAt ? new Date(step.startedAt as string) : undefined,
          completedAt: step.completedAt ? new Date(step.completedAt as string) : undefined,
        })),
        roomId: item.roomId as string,
        error: item.error as string | undefined,
        createdAt: new Date(item.createdAt as string || Date.now()),
        startedAt: item.startedAt ? new Date(item.startedAt as string) : undefined,
        completedAt: item.completedAt ? new Date(item.completedAt as string) : undefined,
        result: item.result as Task["result"],
      }));

      return tasks;
    } catch (error) {
      console.error("Failed to load tasks:", error);
      return [];
    }
  }

  /**
   * Delete a task (triggers save)
   */
  async deleteTask(taskId: string): Promise<void> {
    // The task should already be removed from TaskManager
    // Just trigger a save to persist the removal
    await this.saveTasks();
  }

  /**
   * Set up listeners to auto-save tasks on changes
   */
  setupAutoSave(): void {
    const taskManager = getTaskManager();

    // Save on any task event
    const saveHandler = () => {
      this.saveTasks();
    };

    taskManager.on("task:created", saveHandler);
    taskManager.on("task:progress", saveHandler);
    taskManager.on("task:output", saveHandler);
    taskManager.on("task:completed", saveHandler);
    taskManager.on("task:failed", saveHandler);
    taskManager.on("task:paused", saveHandler);
    taskManager.on("task:resumed", saveHandler);
  }

  /**
   * Restore tasks into the task manager
   * Running tasks are reset to pending since they weren't completed
   */
  async restoreTasks(): Promise<number> {
    const tasks = await this.loadTasks();
    const taskManager = getTaskManager();

    for (const task of tasks) {
      // Reset running/paused tasks to pending since they weren't completed
      if (task.status === "running" || task.status === "paused") {
        task.status = "pending";
        task.progress = 0;
        task.output.push("--- Task was interrupted, reset to pending ---");
      }
      
      // Restore task to manager (bypass normal creation)
      taskManager.restoreTask(task);
    }

    return tasks.length;
  }
}

// Singleton
let persistenceInstance: TaskPersistence | null = null;

export function initTaskPersistence(): TaskPersistence {
  persistenceInstance = new TaskPersistence();
  return persistenceInstance;
}

export function getTaskPersistence(): TaskPersistence | null {
  return persistenceInstance;
}
