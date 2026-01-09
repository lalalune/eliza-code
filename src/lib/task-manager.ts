import { EventEmitter } from "events";
import { v4 as uuidv4 } from "uuid";
import type { Task, TaskStatus, TaskEvent, TaskResult, TaskStep } from "../types.js";

/**
 * TaskManager handles async task execution with event-based UI updates.
 * Tasks run in the background while users can continue chatting.
 */
export class TaskManager extends EventEmitter {
  private tasks: Map<string, Task> = new Map();
  private currentTaskId: string | null = null;
  private pausedTasks: Set<string> = new Set();

  constructor() {
    super();
  }

  /**
   * Get all tasks
   */
  getTasks(): Task[] {
    return Array.from(this.tasks.values());
  }

  /**
   * Get a specific task by ID
   */
  getTask(taskId: string): Task | undefined {
    return this.tasks.get(taskId);
  }

  /**
   * Get the current active task
   */
  getCurrentTask(): Task | null {
    if (!this.currentTaskId) return null;
    return this.tasks.get(this.currentTaskId) ?? null;
  }

  /**
   * Get current task ID
   */
  getCurrentTaskId(): string | null {
    return this.currentTaskId;
  }

  /**
   * Create a new task
   */
  createTask(name: string, description: string, roomId: string): Task {
    const task: Task = {
      id: uuidv4(),
      name,
      description,
      status: "pending",
      progress: 0,
      output: [],
      steps: [],
      createdAt: new Date(),
      roomId,
    };

    this.tasks.set(task.id, task);
    this.emitEvent("task:created", task.id, { task });
    
    // Auto-select if no current task
    if (!this.currentTaskId) {
      this.setCurrentTask(task.id);
    }

    return task;
  }

  /**
   * Restore a task from persistence (doesn't emit created event)
   */
  restoreTask(task: Task): void {
    // Don't overwrite existing tasks
    if (this.tasks.has(task.id)) {
      return;
    }

    this.tasks.set(task.id, task);
    
    // Auto-select if no current task
    if (!this.currentTaskId) {
      this.setCurrentTask(task.id);
    }
  }

  /**
   * Delete a task
   */
  deleteTask(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    this.tasks.delete(taskId);
    this.pausedTasks.delete(taskId);
    
    // Clear current task if it was deleted
    if (this.currentTaskId === taskId) {
      const remaining = Array.from(this.tasks.keys());
      this.currentTaskId = remaining.length > 0 ? remaining[0] : null;
    }
  }

  /**
   * Set the current active task (for context injection)
   */
  setCurrentTask(taskId: string | null): void {
    this.currentTaskId = taskId;
  }

  /**
   * Update a task with partial data
   */
  updateTask(taskId: string, updates: Partial<Task>): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    Object.assign(task, updates);
    this.emitEvent("task:progress", taskId, { updates });
  }

  /**
   * Update a task's status
   */
  updateTaskStatus(taskId: string, status: TaskStatus): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    task.status = status;
    
    if (status === "running" && !task.startedAt) {
      task.startedAt = new Date();
    }
    
    if (status === "completed" || status === "failed") {
      task.completedAt = new Date();
    }

    this.emitEvent(`task:${status}` as TaskEvent["type"], taskId, { status });
  }

  /**
   * Update task progress (0-100)
   */
  updateTaskProgress(taskId: string, progress: number): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    task.progress = Math.min(100, Math.max(0, progress));
    this.emitEvent("task:progress", taskId, { progress: task.progress });
  }

  /**
   * Append output to a task's log
   */
  appendOutput(taskId: string, output: string): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    // Split by newlines and add each line
    const lines = output.split("\n").filter(line => line.length > 0);
    task.output.push(...lines);
    
    // Keep only last 1000 lines to prevent memory issues
    if (task.output.length > 1000) {
      task.output = task.output.slice(-1000);
    }

    this.emitEvent("task:output", taskId, { output: lines });
  }

  /**
   * Log output to the current task (convenience method)
   */
  logToCurrentTask(output: string): void {
    if (this.currentTaskId) {
      this.appendOutput(this.currentTaskId, output);
    }
  }

  /**
   * Add a step to a task
   */
  addStep(taskId: string, description: string): TaskStep {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task ${taskId} not found`);

    const step: TaskStep = {
      id: uuidv4(),
      description,
      status: "pending",
    };

    task.steps.push(step);
    return step;
  }

  /**
   * Update a step's status
   */
  updateStepStatus(taskId: string, stepId: string, status: TaskStatus, output?: string): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    const step = task.steps.find(s => s.id === stepId);
    if (!step) return;

    step.status = status;
    if (output) step.output = output;
    
    if (status === "running") {
      step.startedAt = new Date();
    } else if (status === "completed" || status === "failed") {
      step.completedAt = new Date();
    }

    // Update overall progress based on completed steps
    const completedSteps = task.steps.filter(s => s.status === "completed").length;
    task.progress = Math.round((completedSteps / task.steps.length) * 100);
    
    this.emitEvent("task:progress", taskId, { step, progress: task.progress });
  }

  /**
   * Set task result
   */
  setTaskResult(taskId: string, result: TaskResult): void {
    const task = this.tasks.get(taskId);
    if (!task) return;

    task.result = result;
    task.status = result.success ? "completed" : "failed";
    task.completedAt = new Date();

    if (!result.success && result.error) {
      task.error = result.error;
    }

    this.emitEvent(result.success ? "task:completed" : "task:failed", taskId, { result });
  }

  /**
   * Pause a task
   */
  pauseTask(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== "running") return;

    this.pausedTasks.add(taskId);
    task.status = "paused";
    this.emitEvent("task:paused", taskId);
  }

  /**
   * Resume a paused task
   */
  resumeTask(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== "paused") return;

    this.pausedTasks.delete(taskId);
    task.status = "running";
    this.emitEvent("task:resumed", taskId);
  }

  /**
   * Check if a task is paused
   */
  isTaskPaused(taskId: string): boolean {
    return this.pausedTasks.has(taskId);
  }

  /**
   * Get context string for the current task (for agent injection)
   */
  getCurrentTaskContext(): string {
    const task = this.getCurrentTask();
    if (!task) return "";

    const recentOutput = task.output.slice(-20).join("\n");
    const stepsStatus = task.steps
      .map(s => `  - [${s.status}] ${s.description}`)
      .join("\n");

    return `
## Current Task: ${task.name}
**Status:** ${task.status}
**Progress:** ${task.progress}%
**Description:** ${task.description}

### Steps:
${stepsStatus || "  No steps defined yet."}

### Recent Output:
\`\`\`
${recentOutput || "No output yet."}
\`\`\`
`.trim();
  }

  /**
   * Get tasks for a specific room
   */
  getTasksForRoom(roomId: string): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.roomId === roomId);
  }

  /**
   * Emit a typed task event
   */
  private emitEvent(type: TaskEvent["type"], taskId: string, data?: unknown): void {
    const event: TaskEvent = { type, taskId, data };
    this.emit(type, event);
    this.emit("task", event); // Generic event for any task change
  }
}

// Singleton instance
let taskManagerInstance: TaskManager | null = null;

export function getTaskManager(): TaskManager {
  if (!taskManagerInstance) {
    taskManagerInstance = new TaskManager();
  }
  return taskManagerInstance;
}

export function resetTaskManager(): void {
  taskManagerInstance = null;
}
