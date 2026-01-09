import type { UUID, Memory, Content } from "@elizaos/core";

// ============================================================================
// Task Types
// ============================================================================

export type TaskStatus = "pending" | "running" | "completed" | "failed" | "paused";

export interface TaskStep {
  id: string;
  description: string;
  status: TaskStatus;
  output?: string;
  startedAt?: Date;
  completedAt?: Date;
}

export interface TaskResult {
  success: boolean;
  summary: string;
  filesModified: string[];
  filesCreated: string[];
  error?: string;
}

export interface Task {
  id: string;
  name: string;
  description: string;
  status: TaskStatus;
  progress: number; // 0-100
  output: string[]; // Real-time output log
  steps: TaskStep[];
  result?: TaskResult;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  roomId: string; // Which chat room spawned this
  error?: string;
}

// ============================================================================
// Chat/Message Types
// ============================================================================

export type MessageRole = "user" | "assistant" | "system";

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: Date;
  roomId: string;
  taskId?: string; // If message is related to a specific task
  metadata?: {
    actionName?: string;
    actionResult?: Record<string, unknown>;
  };
}

export interface ChatRoom {
  id: string;
  name: string;
  messages: Message[];
  createdAt: Date;
  taskIds: string[]; // Tasks spawned from this room
  elizaRoomId: UUID; // The actual Eliza room UUID
}

// ============================================================================
// UI State Types
// ============================================================================

export type PaneFocus = "chat" | "tasks";

export interface AppState {
  // Rooms
  rooms: Map<string, ChatRoom>;
  currentRoomId: string;
  
  // Tasks
  tasks: Map<string, Task>;
  currentTaskId: string | null;
  
  // UI
  focusedPane: PaneFocus;
  isLoading: boolean;
  inputValue: string;
}

// ============================================================================
// Store Actions
// ============================================================================

export interface ChatActions {
  createRoom: (name: string) => ChatRoom;
  switchRoom: (roomId: string) => void;
  addMessage: (message: Omit<Message, "id" | "timestamp">) => void;
  setInputValue: (value: string) => void;
}

export interface TaskActions {
  createTask: (name: string, description: string, roomId: string) => Task;
  updateTask: (taskId: string, updates: Partial<Task>) => void;
  appendTaskOutput: (taskId: string, output: string) => void;
  setCurrentTask: (taskId: string | null) => void;
  pauseTask: (taskId: string) => void;
  resumeTask: (taskId: string) => void;
}

export interface UIActions {
  setFocusedPane: (pane: PaneFocus) => void;
  setLoading: (loading: boolean) => void;
  togglePane: () => void;
}

export type StoreState = AppState & ChatActions & TaskActions & UIActions;

// ============================================================================
// Event Types
// ============================================================================

export type TaskEventType = 
  | "task:created"
  | "task:started"
  | "task:progress"
  | "task:output"
  | "task:completed"
  | "task:failed"
  | "task:paused"
  | "task:resumed";

export interface TaskEvent {
  type: TaskEventType;
  taskId: string;
  data?: unknown;
}

// ============================================================================
// Tool/Action Types
// ============================================================================

export interface FileOperation {
  type: "read" | "write" | "edit" | "delete";
  path: string;
  content?: string;
  oldContent?: string;
  newContent?: string;
}

export interface ShellOperation {
  command: string;
  cwd?: string;
  timeout?: number;
}

export interface ShellResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  duration: number;
}

// ============================================================================
// Agent Context Types
// ============================================================================

export interface TaskContext {
  currentTask: Task | null;
  recentTasks: Task[];
  workingDirectory: string;
}

export interface AgentContext {
  roomId: string;
  userId: UUID;
  worldId: UUID;
  taskContext: TaskContext;
}
