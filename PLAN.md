# ContextTorus Implementation Plan

## Vision Summary

Transform ContextTorus from a visualization prototype into a **live chat application** where:
1. Users chat with Claude through the app
2. Claude uses tools to query/store context in the toroidal memory structure
3. The 3D visualization shows interconnected tori as "chainmail" - void-to-void links appear as interlocking rings
4. Users see Claude actively using the memory layer during conversations

---

## Phase 1: Live Claude Chat Integration (Backend)

### 1.1 Implement Real Claude API Integration

**File:** `backend/llm/llm_interface.py`

Replace placeholder `ClaudeInterface` with actual Anthropic SDK implementation:

```python
class ClaudeInterface(LLMInterface):
    async def send_message(self, context: ConversationContext, message: str) -> AsyncGenerator[str, None]:
        # 1. Build system prompt with injected context
        # 2. Call anthropic.messages.create() with tools
        # 3. Handle tool_use blocks in response
        # 4. Execute tools via ToolRegistry
        # 5. Continue conversation with tool results
        # 6. Yield streaming chunks to frontend
```

**Key additions:**
- Streaming support via `async for` generator
- Tool use loop (handle multiple tool calls per turn)
- Proper token budget management (reserve space for tools, context, response)
- Error handling with retries

### 1.2 Create Chat API Endpoints

**New file:** `backend/api/chat_routes.py`

```
POST /api/chat/conversations          - Start new conversation
GET  /api/chat/conversations          - List user's conversations
GET  /api/chat/conversations/{id}     - Get conversation history
POST /api/chat/conversations/{id}/messages  - Send message (returns SSE stream)
DELETE /api/chat/conversations/{id}   - Delete conversation
```

**SSE Streaming Format:**
```
event: content
data: {"type": "text", "content": "Hello..."}

event: tool_use
data: {"type": "tool_start", "tool": "query_context", "args": {...}}

event: tool_result
data: {"type": "tool_result", "tool": "query_context", "result": {...}}

event: context_update
data: {"type": "context_stored", "domain": "work", "topics": ["python"]}

event: done
data: {"type": "complete"}
```

### 1.3 Conversation Persistence

**File:** `backend/storage/models.py` (extend)

Add conversation models:
- `ConversationModel` - id, user_id, title, created_at, last_message_at
- `MessageModel` - id, conversation_id, role, content, tool_calls, timestamp
- `ToolCallModel` - id, message_id, tool_name, arguments, result

### 1.4 Context Injection Strategy

**File:** `backend/llm/context_manager.py` (new)

Smart context injection that:
1. Analyzes user message for topics/domains
2. Queries relevant context from torus network
3. Prioritizes by importance and recency
4. Fits within token budget (e.g., 8K of 200K context window)
5. Includes decompression hints for Claude

```python
class ContextManager:
    def prepare_context(self, message: str, network: TorusNetwork, max_tokens: int = 8000) -> str:
        # Extract likely topics from message
        # Query across relevant domains
        # Score and rank results
        # Format with decompression hints
        # Return compressed context block
```

---

## Phase 2: Chat Frontend

### 2.1 Chat Panel Component

**New file:** `frontend/src/components/ChatPanel.tsx`

Layout: Resizable panel on left side (default 30% width)

```
┌─────────────────────────────────┐
│ Conversation Title        [≡]  │
├─────────────────────────────────┤
│                                 │
│  [User message bubble]          │
│                                 │
│  [Assistant message]            │
│  ├─ Tool: query_context         │
│  │  └─ Found 3 relevant nodes   │
│  └─ Response text...            │
│                                 │
│  [User message]                 │
│                                 │
├─────────────────────────────────┤
│ [Domain: auto] [Input...] [↑]  │
└─────────────────────────────────┘
```

**Features:**
- Message history with tool call visibility
- Domain selector (auto-detect or manual)
- Streaming response display
- Click on referenced context → highlights node in 3D view
- Markdown rendering for responses

### 2.2 State Management Extensions

**File:** `frontend/src/hooks/useNetworkStore.ts` (extend)

Add chat state:
```typescript
interface ChatState {
  conversations: Conversation[]
  activeConversation: Conversation | null
  messages: Message[]
  isStreaming: boolean
  pendingToolCalls: ToolCall[]
}

// Actions
startConversation(): Promise<string>
sendMessage(content: string, domain?: string): Promise<void>
loadConversation(id: string): Promise<void>
```

### 2.3 SSE Client Integration

**New file:** `frontend/src/services/chatStream.ts`

```typescript
export function streamChat(
  conversationId: string,
  message: string,
  onChunk: (chunk: StreamChunk) => void,
  onToolUse: (tool: ToolCall) => void,
  onComplete: () => void
): () => void  // Returns cancel function
```

### 2.4 Tool Visualization in Chat

When Claude uses tools, show inline:
- `query_context` → "Searching memory for: [topics]" → "Found N relevant contexts"
- `store_memory` → "Saving to [domain]: [summary]" → Success indicator
- `link_contexts` → "Connecting [domain1] ↔ [domain2]" → Link created animation
- `analyze_context` → "Analyzing patterns..." → Summary display

---

## Phase 3: Chainmail Visualization

### 3.1 Interlocking Torus Layout

**File:** `frontend/src/components/TorusVisualization.tsx` (major update)

Current: Tori are positioned arbitrarily in 3D space
New: Tori arranged in a **chainmail pattern** viewed from above

**Layout Algorithm:**
```
Overhead view (Y-axis up):

    ○───○───○
   / \ / \ / \
  ○───○───○───○
   \ / \ / \ /
    ○───○───○

Where ○ = torus center, ─ = void link (interlocking)
```

**Implementation:**
1. Calculate 2D hex-grid positions for tori
2. When void link exists, offset tori so they physically interlock
3. Interlock depth = minor_radius overlap
4. Animate link creation (tori move together and interlock)

### 3.2 Void Link as Physical Interlock

Instead of dashed lines between tori:
- Linked tori share physical space
- One torus passes through the hole of another
- Color gradient at intersection point
- Glow effect at link region

**Visual representation:**
```
Side view of two linked tori:

     ╭─────╮
    ╱   ○   ╲      ← Torus A (health)
   │  ╭─┼─╮  │
   │ ╱  │  ╲ │     ← Torus B passes through A's hole
    ╲   ○   ╱
     ╰─────╯
```

### 3.3 Camera Modes

Add camera presets:
- **Chainmail View** (default): Overhead, shows interlocking pattern
- **Domain Focus**: Zooms to single torus, shows internal structure
- **Network Graph**: Traditional node-link diagram of void connections
- **Free Orbit**: Current behavior

### 3.4 Link Strength Visualization

Void links have "relationship" metadata. Visualize strength:
- **Strong links**: Deep interlock (tori overlap more)
- **Weak links**: Shallow interlock (barely touching)
- **Link type colors**: Different relationships = different glow colors

---

## Phase 4: Memory Layer UX

### 4.1 Real-time Context Display

When Claude queries context during chat:
1. Highlight the queried nodes in 3D view (pulse animation)
2. Draw temporary "query lines" from chat panel to nodes
3. Show which domains were searched
4. Fade effect after response completes

### 4.2 Memory Growth Visualization

When Claude stores new context:
1. Animate new node appearing on target torus
2. If cross-domain link created, animate tori moving to interlock
3. Particle effect for "memory crystallizing"

### 4.3 Context Inspector Panel

**New component:** `ContextInspector.tsx`

When clicking a node:
- Show full compressed context
- Show decompressed/expanded version
- Show linked contexts (traversable)
- Edit importance manually
- Delete context option

### 4.4 Memory Stats Dashboard

Show in sidebar or overlay:
- Total contexts stored
- Domain distribution pie chart
- Most connected domains
- Recent memory activity timeline
- Token usage across domains

---

## Implementation Order

### Sprint 1: Core Chat (Week 1-2)
1. [ ] Implement ClaudeInterface with real API calls
2. [ ] Create chat API endpoints with SSE streaming
3. [ ] Build basic ChatPanel component
4. [ ] Wire up message sending and streaming display
5. [ ] Test end-to-end chat flow

### Sprint 2: Tool Integration (Week 2-3)
1. [ ] Implement tool use loop in ClaudeInterface
2. [ ] Add tool call visualization in chat UI
3. [ ] Connect tool results to 3D visualization (highlight nodes)
4. [ ] Add context injection with topic detection
5. [ ] Test multi-turn conversations with memory

### Sprint 3: Chainmail Visualization (Week 3-4)
1. [ ] Design hex-grid layout algorithm
2. [ ] Implement physical torus interlocking geometry
3. [ ] Add camera modes (chainmail view default)
4. [ ] Animate link creation/removal
5. [ ] Add link strength visualization

### Sprint 4: Polish & UX (Week 4-5)
1. [ ] Real-time context highlighting during queries
2. [ ] Memory growth animations
3. [ ] Context inspector panel
4. [ ] Conversation persistence and history
5. [ ] Performance optimization

---

## Technical Decisions

### API Key Management
- Store Claude API key in `.env` file (backend)
- Never expose to frontend
- Add `/api/settings` endpoint for key configuration

### Token Budget Strategy
```
Total context window: 200K tokens (Claude 3)

Reserved:
- System prompt base: ~500 tokens
- Tool definitions: ~2000 tokens
- Conversation history: ~4000 tokens (sliding window)
- Context injection: ~8000 tokens (configurable)
- Response space: ~4000 tokens

Available for context: 8000 tokens default
```

### Streaming Architecture
```
Frontend ←──SSE──→ FastAPI ←──SDK Stream──→ Claude API
              ↑
              └── Tool execution happens server-side
                  Results streamed back to frontend
```

### Database Choice
For MVP: Continue with JSON file storage
For production: SQLite → PostgreSQL migration path

---

## File Changes Summary

### New Files
- `backend/api/chat_routes.py` - Chat endpoints
- `backend/llm/context_manager.py` - Smart context injection
- `frontend/src/components/ChatPanel.tsx` - Chat UI
- `frontend/src/components/MessageBubble.tsx` - Message display
- `frontend/src/components/ToolCallDisplay.tsx` - Tool visualization
- `frontend/src/services/chatStream.ts` - SSE client

### Modified Files
- `backend/llm/llm_interface.py` - Real Claude implementation
- `backend/api/main.py` - Mount chat routes
- `backend/storage/models.py` - Conversation models
- `frontend/src/App.tsx` - Layout with chat panel
- `frontend/src/hooks/useNetworkStore.ts` - Chat state
- `frontend/src/components/TorusVisualization.tsx` - Chainmail layout

### Configuration
- `backend/.env` - Add ANTHROPIC_API_KEY
- `frontend/vite.config.ts` - Proxy /api to backend

---

## Questions for Clarification

1. **Chat panel position**: Left side, right side, or bottom drawer?
2. **Conversation history**: Persist indefinitely or auto-archive after N days?
3. **Multi-user**: Single user for MVP, or user authentication from start?
4. **Mobile support**: Desktop-first, or responsive from start?
5. **Chainmail density**: How many tori visible at once before it gets cluttered?
