import {
  AgentRuntime,
  ChannelType,
  createMessageMemory,
  stringToUuid,
  type UUID,
} from "@elizaos/core";
import { v4 as uuidv4 } from "uuid";
import type { ChatRoom, Message, MessageRole } from "../types.js";
import { getTaskManager } from "./task-manager.js";

/**
 * ChatManager handles chat rooms and message routing to the Eliza agent.
 * Each room maintains its own conversation context.
 */
export class ChatManager {
  private rooms: Map<string, ChatRoom> = new Map();
  private currentRoomId: string;
  private runtime: AgentRuntime | null = null;
  private userId: UUID;
  private worldId: UUID;
  private onMessageCallback: ((message: Message) => void) | null = null;

  constructor() {
    this.userId = uuidv4() as UUID;
    this.worldId = stringToUuid("eliza-code-world");
    
    // Create default room
    const defaultRoom = this.createRoom("Main");
    this.currentRoomId = defaultRoom.id;
  }

  /**
   * Set the Eliza runtime
   */
  setRuntime(runtime: AgentRuntime): void {
    this.runtime = runtime;
  }

  /**
   * Set callback for when messages are added
   */
  onMessage(callback: (message: Message) => void): void {
    this.onMessageCallback = callback;
  }

  /**
   * Get all rooms
   */
  getRooms(): ChatRoom[] {
    return Array.from(this.rooms.values());
  }

  /**
   * Get a specific room
   */
  getRoom(roomId: string): ChatRoom | undefined {
    return this.rooms.get(roomId);
  }

  /**
   * Get the current room
   */
  getCurrentRoom(): ChatRoom {
    const room = this.rooms.get(this.currentRoomId);
    if (!room) {
      throw new Error("Current room not found");
    }
    return room;
  }

  /**
   * Get current room ID
   */
  getCurrentRoomId(): string {
    return this.currentRoomId;
  }

  /**
   * Create a new chat room
   */
  createRoom(name: string): ChatRoom {
    const room: ChatRoom = {
      id: uuidv4(),
      name,
      messages: [],
      createdAt: new Date(),
      taskIds: [],
      elizaRoomId: stringToUuid(`room-${uuidv4()}`) as UUID,
    };

    this.rooms.set(room.id, room);
    return room;
  }

  /**
   * Switch to a different room
   */
  switchRoom(roomId: string): void {
    if (!this.rooms.has(roomId)) {
      throw new Error(`Room ${roomId} not found`);
    }
    this.currentRoomId = roomId;
  }

  /**
   * Add a message to the current room
   */
  addMessage(role: MessageRole, content: string, taskId?: string): Message {
    const room = this.getCurrentRoom();
    
    const message: Message = {
      id: uuidv4(),
      role,
      content,
      timestamp: new Date(),
      roomId: room.id,
      taskId,
    };

    room.messages.push(message);
    this.onMessageCallback?.(message);
    
    return message;
  }

  /**
   * Send a message to the agent and get a response
   */
  async sendMessage(text: string): Promise<string> {
    if (!this.runtime) {
      throw new Error("Runtime not initialized");
    }

    const room = this.getCurrentRoom();
    
    // Add user message
    this.addMessage("user", text);

    // Ensure connection for this room
    await this.runtime.ensureConnection({
      entityId: this.userId,
      roomId: room.elizaRoomId,
      worldId: this.worldId,
      userName: "User",
      source: "eliza-code",
      channelId: room.id,
      serverId: "eliza-code-server",
      type: ChannelType.DM,
    } as Parameters<typeof this.runtime.ensureConnection>[0]);

    // Create message memory with task context
    const taskManager = getTaskManager();
    const taskContext = taskManager.getCurrentTaskContext();
    
    // Prepend task context to the message if there's an active task
    const messageWithContext = taskContext 
      ? `[Task Context]\n${taskContext}\n\n[User Message]\n${text}`
      : text;

    const messageMemory = createMessageMemory({
      id: uuidv4() as UUID,
      entityId: this.userId,
      roomId: room.elizaRoomId,
      content: { text: messageWithContext },
    });

    // Get response from agent
    let response = "";
    
    await this.runtime.messageService!.handleMessage(
      this.runtime,
      messageMemory,
      async (content) => {
        if (content?.text) {
          response += content.text;
        }
        return [];
      }
    );

    // Add assistant message
    const currentTask = taskManager.getCurrentTask();
    this.addMessage("assistant", response, currentTask?.id);

    return response;
  }

  /**
   * Get messages for the current room
   */
  getMessages(): Message[] {
    return this.getCurrentRoom().messages;
  }

  /**
   * Link a task to the current room
   */
  linkTask(taskId: string): void {
    const room = this.getCurrentRoom();
    if (!room.taskIds.includes(taskId)) {
      room.taskIds.push(taskId);
    }
  }

  /**
   * Get tasks linked to the current room
   */
  getLinkedTasks(): string[] {
    return this.getCurrentRoom().taskIds;
  }

  /**
   * Clear messages in the current room
   */
  clearMessages(): void {
    const room = this.getCurrentRoom();
    room.messages = [];
  }

  /**
   * Delete a room
   */
  deleteRoom(roomId: string): void {
    if (roomId === this.currentRoomId) {
      throw new Error("Cannot delete current room");
    }
    this.rooms.delete(roomId);
  }

  /**
   * Get user ID
   */
  getUserId(): UUID {
    return this.userId;
  }

  /**
   * Get world ID
   */
  getWorldId(): UUID {
    return this.worldId;
  }
}

// Singleton instance
let chatManagerInstance: ChatManager | null = null;

export function getChatManager(): ChatManager {
  if (!chatManagerInstance) {
    chatManagerInstance = new ChatManager();
  }
  return chatManagerInstance;
}

export function resetChatManager(): void {
  chatManagerInstance = null;
}
