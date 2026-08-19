import React, { useState, useRef, useEffect } from 'react';
import { useChatStore } from '../hooks/useChatStore';

interface ToolCallDisplayProps {
  toolCall: {
    tool: string;
    status: 'executing' | 'success' | 'error';
    args?: Record<string, any>;
    result?: any;
  };
}

const ToolCallDisplay: React.FC<ToolCallDisplayProps> = ({ toolCall }) => {
  const getToolIcon = (tool: string) => {
    switch (tool) {
      case 'query_context': return '🔍';
      case 'search_context': return '🔎';
      case 'store_memory': return '💾';
      case 'link_contexts': return '🔗';
      case 'analyze_context': return '📊';
      default: return '⚙️';
    }
  };

  const getToolLabel = (tool: string) => {
    switch (tool) {
      case 'query_context': return 'Querying memory';
      case 'search_context': return 'Searching context';
      case 'store_memory': return 'Saving to memory';
      case 'link_contexts': return 'Linking domains';
      case 'analyze_context': return 'Analyzing patterns';
      default: return tool;
    }
  };

  return (
    <div className={`text-xs px-3 py-2 rounded-lg mb-2 ${
      toolCall.status === 'executing' ? 'bg-yellow-900/30 text-yellow-300' :
      toolCall.status === 'success' ? 'bg-green-900/30 text-green-300' :
      'bg-red-900/30 text-red-300'
    }`}>
      <div className="flex items-center gap-2">
        <span>{getToolIcon(toolCall.tool)}</span>
        <span>{getToolLabel(toolCall.tool)}</span>
        {toolCall.status === 'executing' && (
          <span className="animate-pulse">...</span>
        )}
      </div>
      {toolCall.args && Object.keys(toolCall.args).length > 0 && (
        <div className="mt-1 text-gray-400 text-xs">
          {toolCall.tool === 'query_context' && toolCall.args.topics && (
            <span>Topics: {toolCall.args.topics.join(', ')}</span>
          )}
          {toolCall.tool === 'store_memory' && toolCall.args.domain && (
            <span>Domain: {toolCall.args.domain}</span>
          )}
          {toolCall.tool === 'search_context' && toolCall.args.query && (
            <span>Query: "{toolCall.args.query}"</span>
          )}
        </div>
      )}
      {toolCall.status === 'success' && toolCall.result && (
        <div className="mt-1 text-gray-400 text-xs">
          {typeof toolCall.result === 'object' && toolCall.result.tokens_stored && (
            <span>Stored {toolCall.result.tokens_stored} tokens</span>
          )}
          {Array.isArray(toolCall.result) && (
            <span>Found {toolCall.result.length} results</span>
          )}
        </div>
      )}
    </div>
  );
};

interface MessageBubbleProps {
  message: {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    timestamp: Date;
    toolCalls?: Array<{
      tool: string;
      status: 'executing' | 'success' | 'error';
      args?: Record<string, any>;
      result?: any;
    }>;
  };
}

const MessageBubble: React.FC<MessageBubbleProps> = ({ message }) => {
  const isUser = message.role === 'user';

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-4`}>
      <div className={`max-w-[80%] ${isUser ? 'order-2' : 'order-1'}`}>
        {/* Tool calls (show before assistant message) */}
        {!isUser && message.toolCalls && message.toolCalls.length > 0 && (
          <div className="mb-2">
            {message.toolCalls.map((tc, idx) => (
              <ToolCallDisplay key={idx} toolCall={tc} />
            ))}
          </div>
        )}

        {/* Message bubble */}
        <div className={`px-4 py-3 rounded-2xl ${
          isUser
            ? 'bg-indigo-600 text-white rounded-br-md'
            : 'bg-gray-800 text-gray-100 rounded-bl-md'
        }`}>
          <div className="whitespace-pre-wrap text-sm">{message.content}</div>
        </div>

        {/* Timestamp */}
        <div className={`text-xs text-gray-500 mt-1 ${isUser ? 'text-right' : 'text-left'}`}>
          {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    </div>
  );
};

interface ChatPanelProps {
  onClose?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const ChatPanel: React.FC<ChatPanelProps> = ({ isCollapsed, onToggleCollapse }) => {
  const {
    messages,
    isStreaming,
    currentStreamContent,
    pendingToolCalls,
    activeConversation,
    sendMessage,
    startNewConversation
  } = useChatStore();

  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, currentStreamContent]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;

    const message = input.trim();
    setInput('');

    // Start conversation if needed
    if (!activeConversation) {
      await startNewConversation();
    }

    await sendMessage(message);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  if (isCollapsed) {
    return (
      <div
        className="w-12 bg-gray-900 border-r border-gray-800 flex flex-col items-center py-4 cursor-pointer hover:bg-gray-800 transition-colors"
        onClick={onToggleCollapse}
      >
        <div className="text-2xl mb-2">💬</div>
        <div className="writing-mode-vertical text-xs text-gray-400 transform rotate-180" style={{ writingMode: 'vertical-rl' }}>
          Chat
        </div>
      </div>
    );
  }

  return (
    <div className="w-96 bg-gray-900 border-r border-gray-800 flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
        <div className="flex items-center gap-2">
          <span className="text-lg">💬</span>
          <span className="font-medium text-gray-200">Chat</span>
          {activeConversation && (
            <span className="text-xs text-gray-500 truncate max-w-[150px]">
              {activeConversation.title}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => startNewConversation()}
            className="p-1.5 hover:bg-gray-800 rounded-lg transition-colors text-gray-400 hover:text-gray-200"
            title="New conversation"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1.5 hover:bg-gray-800 rounded-lg transition-colors text-gray-400 hover:text-gray-200"
              title="Collapse"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4">
        {messages.length === 0 && !isStreaming && (
          <div className="flex flex-col items-center justify-center h-full text-center text-gray-500">
            <div className="text-4xl mb-4">🧠</div>
            <div className="text-sm mb-2">Welcome to ContextTorus</div>
            <div className="text-xs max-w-[250px]">
              Your conversations are stored in a toroidal memory structure.
              The AI can query and save context across different life domains.
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} />
        ))}

        {/* Streaming content */}
        {isStreaming && (
          <div className="flex justify-start mb-4">
            <div className="max-w-[80%]">
              {/* Pending tool calls */}
              {pendingToolCalls.map((tc, idx) => (
                <ToolCallDisplay
                  key={idx}
                  toolCall={{ ...tc, status: 'executing' }}
                />
              ))}

              {/* Streaming text */}
              {currentStreamContent && (
                <div className="px-4 py-3 rounded-2xl bg-gray-800 text-gray-100 rounded-bl-md">
                  <div className="whitespace-pre-wrap text-sm">{currentStreamContent}</div>
                  <span className="inline-block w-2 h-4 bg-indigo-500 animate-pulse ml-1"></span>
                </div>
              )}

              {!currentStreamContent && pendingToolCalls.length === 0 && (
                <div className="px-4 py-3 rounded-2xl bg-gray-800 text-gray-400 rounded-bl-md">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                    <div className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-gray-800">
        <div className="flex gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            disabled={isStreaming}
            rows={1}
            className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-4 py-2 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:border-indigo-500 resize-none disabled:opacity-50"
            style={{ minHeight: '40px', maxHeight: '120px' }}
          />
          <button
            type="submit"
            disabled={!input.trim() || isStreaming}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-xl transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
          </button>
        </div>
        <div className="text-xs text-gray-500 mt-2 text-center">
          Press Enter to send, Shift+Enter for new line
        </div>
      </form>
    </div>
  );
};

export default ChatPanel;
