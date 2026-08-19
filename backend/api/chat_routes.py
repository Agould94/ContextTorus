"""
Chat API Routes

Endpoints for real-time chat with Claude using the torus context network.
Supports SSE streaming for live responses.
"""

from fastapi import APIRouter, HTTPException, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
from datetime import datetime
import uuid
import json
import logging

from .dependencies import get_network, get_user_id
from core.torus_network import TorusNetwork
from llm.llm_interface import (
    ClaudeInterface,
    ConversationContext,
    StreamEvent,
    Message
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/chat", tags=["chat"])

# In-memory conversation storage (replace with database in production)
_conversations: Dict[str, Dict[str, Any]] = {}


# ============================================================================
# Pydantic Models
# ============================================================================

class CreateConversationRequest(BaseModel):
    title: Optional[str] = None
    initial_domains: List[str] = Field(default=[])


class ConversationResponse(BaseModel):
    conversation_id: str
    title: str
    created_at: datetime
    last_message_at: Optional[datetime]
    message_count: int
    domains_used: List[str]


class SendMessageRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=32000)
    domain_hint: Optional[str] = None


class MessageResponse(BaseModel):
    id: str
    role: str
    content: str
    timestamp: datetime
    tool_calls: List[Dict[str, Any]] = []


class ConversationHistoryResponse(BaseModel):
    conversation_id: str
    title: str
    messages: List[MessageResponse]


# ============================================================================
# Helper Functions
# ============================================================================

def get_or_create_conversation(
    conversation_id: str,
    user_id: str,
    network: TorusNetwork
) -> tuple[Dict[str, Any], ConversationContext, ClaudeInterface]:
    """Get existing conversation or raise 404"""
    if conversation_id not in _conversations:
        raise HTTPException(status_code=404, detail="Conversation not found")

    conv = _conversations[conversation_id]
    if conv['user_id'] != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Recreate context from stored messages
    context = ConversationContext(
        conversation_id=conversation_id,
        user_id=user_id
    )

    # Restore messages
    for msg in conv['messages']:
        context.messages.append(Message(
            role=msg['role'],
            content=msg['content'],
            timestamp=datetime.fromisoformat(msg['timestamp']),
            tool_calls=msg.get('tool_calls', []),
            tool_results=msg.get('tool_results', [])
        ))

    interface = ClaudeInterface(network)
    return conv, context, interface


# ============================================================================
# Conversation Management Endpoints
# ============================================================================

@router.post("/conversations", response_model=ConversationResponse)
async def create_conversation(
    request: CreateConversationRequest,
    user_id: str = Depends(get_user_id),
    network: TorusNetwork = Depends(get_network)
):
    """Create a new chat conversation"""
    conversation_id = str(uuid.uuid4())
    now = datetime.utcnow()

    title = request.title or f"Conversation {now.strftime('%Y-%m-%d %H:%M')}"

    conversation = {
        'conversation_id': conversation_id,
        'user_id': user_id,
        'title': title,
        'created_at': now.isoformat(),
        'last_message_at': None,
        'messages': [],
        'domains_used': request.initial_domains,
        'tools_used': []
    }

    _conversations[conversation_id] = conversation

    return ConversationResponse(
        conversation_id=conversation_id,
        title=title,
        created_at=now,
        last_message_at=None,
        message_count=0,
        domains_used=request.initial_domains
    )


@router.get("/conversations", response_model=List[ConversationResponse])
async def list_conversations(
    user_id: str = Depends(get_user_id),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0)
):
    """List user's conversations"""
    user_convs = [
        ConversationResponse(
            conversation_id=c['conversation_id'],
            title=c['title'],
            created_at=datetime.fromisoformat(c['created_at']),
            last_message_at=datetime.fromisoformat(c['last_message_at']) if c['last_message_at'] else None,
            message_count=len(c['messages']),
            domains_used=c['domains_used']
        )
        for c in _conversations.values()
        if c['user_id'] == user_id
    ]

    # Sort by last message (most recent first)
    user_convs.sort(
        key=lambda x: x.last_message_at or x.created_at,
        reverse=True
    )

    return user_convs[offset:offset + limit]


@router.get("/conversations/{conversation_id}", response_model=ConversationHistoryResponse)
async def get_conversation(
    conversation_id: str,
    user_id: str = Depends(get_user_id),
    network: TorusNetwork = Depends(get_network)
):
    """Get conversation history"""
    conv, _, _ = get_or_create_conversation(conversation_id, user_id, network)

    messages = [
        MessageResponse(
            id=str(i),
            role=msg['role'],
            content=msg['content'] if isinstance(msg['content'], str) else json.dumps(msg['content']),
            timestamp=datetime.fromisoformat(msg['timestamp']),
            tool_calls=msg.get('tool_calls', [])
        )
        for i, msg in enumerate(conv['messages'])
        if msg['role'] in ('user', 'assistant')  # Filter out tool_result messages
    ]

    return ConversationHistoryResponse(
        conversation_id=conversation_id,
        title=conv['title'],
        messages=messages
    )


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(
    conversation_id: str,
    user_id: str = Depends(get_user_id)
):
    """Delete a conversation"""
    if conversation_id not in _conversations:
        raise HTTPException(status_code=404, detail="Conversation not found")

    conv = _conversations[conversation_id]
    if conv['user_id'] != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    del _conversations[conversation_id]
    return {"deleted": True}


# ============================================================================
# Chat Message Endpoints
# ============================================================================

@router.post("/conversations/{conversation_id}/messages")
async def send_message(
    conversation_id: str,
    request: SendMessageRequest,
    user_id: str = Depends(get_user_id),
    network: TorusNetwork = Depends(get_network)
):
    """
    Send a message and get a streaming response.

    Returns Server-Sent Events (SSE) stream with the following event types:
    - text: {"content": "..."} - Text chunks from Claude
    - tool_start: {"tool": "...", "id": "..."} - Tool execution starting
    - tool_executing: {"tool": "...", "args": {...}} - Tool being executed
    - tool_result: {"tool": "...", "success": bool, "data": ...} - Tool result
    - context_stored: {"domain": "...", "topics": [...]} - Context was saved
    - error: {"message": "..."} - Error occurred
    - done: {"tools_used": [...]} - Stream complete
    """
    conv, context, interface = get_or_create_conversation(
        conversation_id, user_id, network
    )

    async def event_generator():
        """Generate SSE events from Claude's streaming response"""
        full_response = ""
        tool_calls_made = []

        try:
            async for event in interface.stream_message(context, request.content):
                # Yield the event as SSE
                yield event.to_sse()

                # Track the response for storage
                if event.type == 'text':
                    full_response += event.data.get('content', '')
                elif event.type == 'tool_start':
                    tool_calls_made.append({
                        'id': event.data.get('id'),
                        'name': event.data.get('tool'),
                        'arguments': {}
                    })
                elif event.type == 'tool_executing':
                    # Update the last tool call with arguments
                    if tool_calls_made:
                        tool_calls_made[-1]['arguments'] = event.data.get('args', {})

            # Store the messages in the conversation
            now = datetime.utcnow()

            # Add user message
            conv['messages'].append({
                'role': 'user',
                'content': request.content,
                'timestamp': now.isoformat(),
                'tool_calls': [],
                'tool_results': []
            })

            # Add assistant response
            conv['messages'].append({
                'role': 'assistant',
                'content': full_response,
                'timestamp': datetime.utcnow().isoformat(),
                'tool_calls': tool_calls_made,
                'tool_results': []
            })

            conv['last_message_at'] = datetime.utcnow().isoformat()

            # Track domains used
            for tc in tool_calls_made:
                if tc['name'] == 'store_memory':
                    domain = tc['arguments'].get('domain')
                    if domain and domain not in conv['domains_used']:
                        conv['domains_used'].append(domain)

        except Exception as e:
            logger.exception("Error in chat stream")
            yield StreamEvent('error', {'message': str(e)}).to_sse()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"  # Disable nginx buffering
        }
    )


@router.post("/conversations/{conversation_id}/messages/sync")
async def send_message_sync(
    conversation_id: str,
    request: SendMessageRequest,
    user_id: str = Depends(get_user_id),
    network: TorusNetwork = Depends(get_network)
):
    """
    Send a message and get a complete (non-streaming) response.

    Useful for simple integrations that don't need streaming.
    """
    conv, context, interface = get_or_create_conversation(
        conversation_id, user_id, network
    )

    try:
        response = await interface.send_message(context, request.content)

        now = datetime.utcnow()

        # Store messages
        conv['messages'].append({
            'role': 'user',
            'content': request.content,
            'timestamp': now.isoformat(),
            'tool_calls': [],
            'tool_results': []
        })

        # Get tool calls from context
        tool_calls = []
        if context.messages:
            last_msg = context.messages[-1]
            if last_msg.role == 'assistant':
                tool_calls = last_msg.tool_calls

        conv['messages'].append({
            'role': 'assistant',
            'content': response,
            'timestamp': datetime.utcnow().isoformat(),
            'tool_calls': tool_calls,
            'tool_results': []
        })

        conv['last_message_at'] = datetime.utcnow().isoformat()

        return {
            'response': response,
            'tool_calls': tool_calls,
            'tools_used': context.tools_used
        }

    except Exception as e:
        logger.exception("Error in sync chat")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Quick Chat Endpoint (no conversation management)
# ============================================================================

@router.post("/quick")
async def quick_chat(
    request: SendMessageRequest,
    user_id: str = Depends(get_user_id),
    network: TorusNetwork = Depends(get_network)
):
    """
    Quick one-off chat without conversation persistence.

    Good for testing or simple queries.
    Returns streaming SSE response.
    """
    context = ConversationContext(
        conversation_id=str(uuid.uuid4()),
        user_id=user_id
    )

    interface = ClaudeInterface(network)

    async def event_generator():
        try:
            async for event in interface.stream_message(context, request.content):
                yield event.to_sse()
        except Exception as e:
            logger.exception("Error in quick chat")
            yield StreamEvent('error', {'message': str(e)}).to_sse()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )
