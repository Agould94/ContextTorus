import { create } from 'zustand';
import axios from 'axios';

// Types
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  toolCalls?: ToolCallInfo[];
}

export interface ToolCallInfo {
  tool: string;
  status: 'executing' | 'success' | 'error';
  args?: Record<string, any>;
  result?: any;
}

export interface Conversation {
  conversation_id: string;
  title: string;
  created_at: Date;
  last_message_at: Date | null;
  message_count: number;
  domains_used: string[];
}

interface ChatState {
  // Conversations
  conversations: Conversation[];
  activeConversation: Conversation | null;

  // Messages
  messages: ChatMessage[];

  // Streaming state
  isStreaming: boolean;
  currentStreamContent: string;
  pendingToolCalls: ToolCallInfo[];

  // Error handling
  error: string | null;

  // Actions
  fetchConversations: () => Promise<void>;
  startNewConversation: (title?: string) => Promise<void>;
  loadConversation: (conversationId: string) => Promise<void>;
  deleteConversation: (conversationId: string) => Promise<void>;
  sendMessage: (content: string) => Promise<void>;
  clearError: () => void;
}

const API_BASE = '/api';

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  activeConversation: null,
  messages: [],
  isStreaming: false,
  currentStreamContent: '',
  pendingToolCalls: [],
  error: null,

  fetchConversations: async () => {
    try {
      const response = await axios.get(`${API_BASE}/chat/conversations`);
      const conversations = response.data.map((c: any) => ({
        ...c,
        created_at: new Date(c.created_at),
        last_message_at: c.last_message_at ? new Date(c.last_message_at) : null
      }));
      set({ conversations });
    } catch (error: any) {
      console.error('Failed to fetch conversations:', error);
      set({ error: error.message });
    }
  },

  startNewConversation: async (title?: string) => {
    try {
      const response = await axios.post(`${API_BASE}/chat/conversations`, {
        title: title || undefined
      });

      const conversation: Conversation = {
        ...response.data,
        created_at: new Date(response.data.created_at),
        last_message_at: null
      };

      set({
        activeConversation: conversation,
        messages: [],
        currentStreamContent: '',
        pendingToolCalls: []
      });

      // Refresh conversation list
      get().fetchConversations();
    } catch (error: any) {
      console.error('Failed to create conversation:', error);
      set({ error: error.message });
    }
  },

  loadConversation: async (conversationId: string) => {
    try {
      const response = await axios.get(`${API_BASE}/chat/conversations/${conversationId}`);
      const data = response.data;

      const messages: ChatMessage[] = data.messages.map((m: any) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: new Date(m.timestamp),
        toolCalls: m.tool_calls?.map((tc: any) => ({
          tool: tc.name,
          status: 'success' as const,
          args: tc.arguments
        }))
      }));

      set({
        activeConversation: {
          conversation_id: data.conversation_id,
          title: data.title,
          created_at: new Date(),
          last_message_at: messages.length > 0 ? messages[messages.length - 1].timestamp : null,
          message_count: messages.length,
          domains_used: []
        },
        messages,
        currentStreamContent: '',
        pendingToolCalls: []
      });
    } catch (error: any) {
      console.error('Failed to load conversation:', error);
      set({ error: error.message });
    }
  },

  deleteConversation: async (conversationId: string) => {
    try {
      await axios.delete(`${API_BASE}/chat/conversations/${conversationId}`);

      // If deleting active conversation, clear it
      const { activeConversation } = get();
      if (activeConversation?.conversation_id === conversationId) {
        set({
          activeConversation: null,
          messages: []
        });
      }

      // Refresh list
      get().fetchConversations();
    } catch (error: any) {
      console.error('Failed to delete conversation:', error);
      set({ error: error.message });
    }
  },

  sendMessage: async (content: string) => {
    const { activeConversation } = get();

    if (!activeConversation) {
      // Start new conversation first
      await get().startNewConversation();
    }

    const conversation = get().activeConversation;
    if (!conversation) {
      set({ error: 'Failed to create conversation' });
      return;
    }

    // Add user message immediately
    const userMessage: ChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date()
    };

    set(state => ({
      messages: [...state.messages, userMessage],
      isStreaming: true,
      currentStreamContent: '',
      pendingToolCalls: [],
      error: null
    }));

    try {
      // Use EventSource for SSE
      const response = await fetch(
        `${API_BASE}/chat/conversations/${conversation.conversation_id}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ content })
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('No response body');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let fullContent = '';
      const toolCalls: ToolCallInfo[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Parse SSE events from buffer
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        let eventType = '';
        let eventData = '';

        for (const line of lines) {
          if (line.startsWith('event: ')) {
            eventType = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            eventData = line.slice(6);

            if (eventType && eventData) {
              try {
                const data = JSON.parse(eventData);
                handleSSEEvent(eventType, data, set, get, toolCalls);

                if (eventType === 'text') {
                  fullContent += data.content || '';
                }
              } catch (e) {
                console.error('Failed to parse SSE event:', e);
              }
            }

            eventType = '';
            eventData = '';
          }
        }
      }

      // Create assistant message with accumulated content
      const assistantMessage: ChatMessage = {
        id: `assistant_${Date.now()}`,
        role: 'assistant',
        content: fullContent || get().currentStreamContent,
        timestamp: new Date(),
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined
      };

      set(state => ({
        messages: [...state.messages, assistantMessage],
        isStreaming: false,
        currentStreamContent: '',
        pendingToolCalls: []
      }));

    } catch (error: any) {
      console.error('Error sending message:', error);
      set({
        error: error.message,
        isStreaming: false
      });
    }
  },

  clearError: () => set({ error: null })
}));

// Helper function to handle SSE events
function handleSSEEvent(
  type: string,
  data: any,
  set: any,
  _get: any,
  toolCalls: ToolCallInfo[]
) {
  switch (type) {
    case 'text':
      set((state: ChatState) => ({
        currentStreamContent: state.currentStreamContent + (data.content || '')
      }));
      break;

    case 'tool_start':
      const startingTool: ToolCallInfo = {
        tool: data.tool,
        status: 'executing'
      };
      set((state: ChatState) => ({
        pendingToolCalls: [...state.pendingToolCalls, startingTool]
      }));
      toolCalls.push(startingTool);
      break;

    case 'tool_executing':
      // Update the last tool call with args
      set((state: ChatState) => {
        const updated = [...state.pendingToolCalls];
        if (updated.length > 0) {
          updated[updated.length - 1] = {
            ...updated[updated.length - 1],
            args: data.args
          };
        }
        return { pendingToolCalls: updated };
      });

      // Update toolCalls array
      if (toolCalls.length > 0) {
        toolCalls[toolCalls.length - 1].args = data.args;
      }
      break;

    case 'tool_result':
      // Update tool status
      set((state: ChatState) => {
        const updated = state.pendingToolCalls.map(tc =>
          tc.tool === data.tool
            ? { ...tc, status: data.success ? 'success' as const : 'error' as const, result: data.data }
            : tc
        );
        return { pendingToolCalls: updated };
      });

      // Update toolCalls array
      const existingTool = toolCalls.find(tc => tc.tool === data.tool);
      if (existingTool) {
        existingTool.status = data.success ? 'success' : 'error';
        existingTool.result = data.data;
      }
      break;

    case 'context_stored':
      // Could trigger network refresh here
      console.log('Context stored:', data);
      break;

    case 'error':
      set({ error: data.message });
      break;

    case 'done':
      // Stream complete
      break;
  }
}
