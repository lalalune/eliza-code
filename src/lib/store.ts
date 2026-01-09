import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import type {
  Task,
  Message,
  ChatRoom,
  PaneFocus,
  TaskStatus,
} from "../types.js";
import { stringToUuid, type UUID } from "@elizaos/core";

// ============================================================================
// Store State Interface
// ============================================================================

interface ElizaCodeState {
  // Rooms
  rooms: ChatRoom[];
  currentRoomId: string;
  
  // Tasks
  tasks: Task[];
  currentTaskId: string | null;
  
  // UI State
  focusedPane: PaneFocus;
  isLoading: boolean;
  inputValue: string;
  isAgentTyping: boolean;

  // Room Actions
  createRoom: (name: string) => ChatRoom;
  switchRoom: (roomId: string) => void;
  deleteRoom: (roomId: string) => void;
  
  // Message Actions
  addMessage: (roomId: string, role: Message["role"], content: string, taskId?: string) => Message;
  clearMessages: (roomId: string) => void;
  
  // Task Actions
  addTask: (task: Task) => void;
  updateTask: (taskId: string, updates: Partial<Task>) => void;
  appendTaskOutput: (taskId: string, output: string) => void;
  setCurrentTask: (taskId: string | null) => void;
  
  // UI Actions
  setFocusedPane: (pane: PaneFocus) => void;
  togglePane: () => void;
  setLoading: (loading: boolean) => void;
  setInputValue: (value: string) => void;
  setAgentTyping: (typing: boolean) => void;

  // Getters
  getCurrentRoom: () => ChatRoom;
  getCurrentTask: () => Task | null;
  getTasksForCurrentRoom: () => Task[];
}

// ============================================================================
// Initial State
// ============================================================================

const createInitialRoom = (): ChatRoom => ({
  id: uuidv4(),
  name: "Main",
  messages: [],
  createdAt: new Date(),
  taskIds: [],
  elizaRoomId: stringToUuid("main-room") as UUID,
});

const initialRoom = createInitialRoom();

// ============================================================================
// Store Implementation
// ============================================================================

export const useStore = create<ElizaCodeState>((set, get) => ({
  // Initial state
  rooms: [initialRoom],
  currentRoomId: initialRoom.id,
  tasks: [],
  currentTaskId: null,
  focusedPane: "chat",
  isLoading: false,
  inputValue: "",
  isAgentTyping: false,

  // Room Actions
  createRoom: (name: string) => {
    const room: ChatRoom = {
      id: uuidv4(),
      name,
      messages: [],
      createdAt: new Date(),
      taskIds: [],
      elizaRoomId: stringToUuid(`room-${uuidv4()}`) as UUID,
    };
    
    set((state) => ({
      rooms: [...state.rooms, room],
      currentRoomId: room.id,
    }));
    
    return room;
  },

  switchRoom: (roomId: string) => {
    const state = get();
    if (state.rooms.some((r) => r.id === roomId)) {
      set({ currentRoomId: roomId });
    }
  },

  deleteRoom: (roomId: string) => {
    const state = get();
    if (state.rooms.length <= 1) return; // Can't delete last room
    if (roomId === state.currentRoomId) {
      // Switch to another room first
      const otherRoom = state.rooms.find((r) => r.id !== roomId);
      if (otherRoom) {
        set({ currentRoomId: otherRoom.id });
      }
    }
    set((state) => ({
      rooms: state.rooms.filter((r) => r.id !== roomId),
    }));
  },

  // Message Actions
  addMessage: (roomId: string, role: Message["role"], content: string, taskId?: string) => {
    const message: Message = {
      id: uuidv4(),
      role,
      content,
      timestamp: new Date(),
      roomId,
      taskId,
    };

    set((state) => ({
      rooms: state.rooms.map((room) =>
        room.id === roomId
          ? { ...room, messages: [...room.messages, message] }
          : room
      ),
    }));

    return message;
  },

  clearMessages: (roomId: string) => {
    set((state) => ({
      rooms: state.rooms.map((room) =>
        room.id === roomId ? { ...room, messages: [] } : room
      ),
    }));
  },

  // Task Actions
  addTask: (task: Task) => {
    set((state) => {
      // Check if task already exists
      const exists = state.tasks.some(t => t.id === task.id);
      if (exists) {
        // Update existing task instead
        return {
          tasks: state.tasks.map(t => t.id === task.id ? { ...t, ...task } : t),
        };
      }

      // Also link task to room
      const updatedRooms = state.rooms.map((room) =>
        room.id === task.roomId
          ? { ...room, taskIds: room.taskIds.includes(task.id) 
              ? room.taskIds 
              : [...room.taskIds, task.id] }
          : room
      );

      return {
        tasks: [...state.tasks, task],
        rooms: updatedRooms,
        currentTaskId: state.currentTaskId ?? task.id, // Auto-select first task
      };
    });
  },

  updateTask: (taskId: string, updates: Partial<Task>) => {
    set((state) => {
      const existingTask = state.tasks.find(t => t.id === taskId);
      if (!existingTask) return state;
      
      return {
        tasks: state.tasks.map((task) =>
          task.id === taskId ? { ...task, ...updates } : task
        ),
      };
    });
  },

  appendTaskOutput: (taskId: string, output: string) => {
    set((state) => ({
      tasks: state.tasks.map((task) => {
        if (task.id !== taskId) return task;
        
        const lines = output.split("\n").filter((l) => l.length > 0);
        const newOutput = [...task.output, ...lines];
        
        // Keep only last 1000 lines
        return {
          ...task,
          output: newOutput.slice(-1000),
        };
      }),
    }));
  },

  setCurrentTask: (taskId: string | null) => {
    set({ currentTaskId: taskId });
  },

  // UI Actions
  setFocusedPane: (pane: PaneFocus) => {
    set({ focusedPane: pane });
  },

  togglePane: () => {
    set((state) => ({
      focusedPane: state.focusedPane === "chat" ? "tasks" : "chat",
    }));
  },

  setLoading: (loading: boolean) => {
    set({ isLoading: loading });
  },

  setInputValue: (value: string) => {
    set({ inputValue: value });
  },

  setAgentTyping: (typing: boolean) => {
    set({ isAgentTyping: typing });
  },

  // Getters
  getCurrentRoom: () => {
    const state = get();
    const room = state.rooms.find((r) => r.id === state.currentRoomId);
    if (!room) {
      throw new Error("Current room not found");
    }
    return room;
  },

  getCurrentTask: () => {
    const state = get();
    if (!state.currentTaskId) return null;
    return state.tasks.find((t) => t.id === state.currentTaskId) ?? null;
  },

  getTasksForCurrentRoom: () => {
    const state = get();
    const room = state.rooms.find((r) => r.id === state.currentRoomId);
    if (!room) return [];
    return state.tasks.filter((t) => room.taskIds.includes(t.id));
  },
}));

// ============================================================================
// Selectors for performance optimization
// ============================================================================

export const selectCurrentRoom = (state: ElizaCodeState) => 
  state.rooms.find((r) => r.id === state.currentRoomId);

export const selectCurrentTask = (state: ElizaCodeState) =>
  state.currentTaskId 
    ? state.tasks.find((t) => t.id === state.currentTaskId) 
    : null;

export const selectMessages = (state: ElizaCodeState) => {
  const room = selectCurrentRoom(state);
  return room?.messages ?? [];
};

export const selectTaskCount = (state: ElizaCodeState) => ({
  total: state.tasks.length,
  running: state.tasks.filter((t) => t.status === "running").length,
  completed: state.tasks.filter((t) => t.status === "completed").length,
  failed: state.tasks.filter((t) => t.status === "failed").length,
});
