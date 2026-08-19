"""
LLM Interface - Abstract interface for LLM communication.

Supports multiple LLM providers (Claude, OpenAI, local models).
Handles context injection and tool execution with streaming support.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Dict, List, Any, Optional, AsyncGenerator, Union
from datetime import datetime
from enum import Enum
import json
import os
import logging

from anthropic import AsyncAnthropic
from anthropic.types import (
    Message as AnthropicMessage,
    ContentBlock,
    TextBlock,
    ToolUseBlock,
    ToolResultBlockParam,
)

from core.torus_network import TorusNetwork
from core.context_torus import ContextDomain
from .tools import ToolRegistry, ToolResult

logger = logging.getLogger(__name__)


class LLMProvider(Enum):
    """Supported LLM providers"""
    CLAUDE = "claude"
    OPENAI = "openai"
    LOCAL = "local"


@dataclass
class Message:
    """A message in the conversation"""
    role: str  # 'user', 'assistant', 'system', 'tool'
    content: Union[str, List[Dict[str, Any]]]
    timestamp: datetime = field(default_factory=datetime.utcnow)
    metadata: Dict[str, Any] = field(default_factory=dict)
    tool_calls: List[Dict[str, Any]] = field(default_factory=list)
    tool_results: List[Dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            'role': self.role,
            'content': self.content,
            'timestamp': self.timestamp.isoformat(),
            'tool_calls': self.tool_calls,
            'tool_results': self.tool_results
        }


@dataclass
class ToolCall:
    """Represents a tool call from the LLM"""
    id: str
    name: str
    arguments: Dict[str, Any]
    result: Optional[ToolResult] = None


@dataclass
class StreamEvent:
    """Event emitted during streaming"""
    type: str  # 'text', 'tool_start', 'tool_result', 'context_stored', 'error', 'done'
    data: Any

    def to_sse(self) -> str:
        """Format as Server-Sent Event"""
        return f"event: {self.type}\ndata: {json.dumps(self.data, default=str)}\n\n"


@dataclass
class ConversationContext:
    """Context for a conversation session"""
    conversation_id: str
    user_id: str
    messages: List[Message] = field(default_factory=list)
    injected_context: str = ""
    active_domains: List[ContextDomain] = field(default_factory=list)
    tools_used: List[str] = field(default_factory=list)

    def add_message(self, role: str, content: Union[str, List[Dict]],
                    tool_calls: List[Dict] = None, tool_results: List[Dict] = None):
        self.messages.append(Message(
            role=role,
            content=content,
            tool_calls=tool_calls or [],
            tool_results=tool_results or []
        ))

    def get_messages_for_api(self) -> List[Dict[str, Any]]:
        """Convert messages to Anthropic API format"""
        api_messages = []
        for m in self.messages:
            if m.role == 'user':
                api_messages.append({'role': 'user', 'content': m.content})
            elif m.role == 'assistant':
                # Assistant messages may have tool_use blocks
                if m.tool_calls:
                    content = []
                    if isinstance(m.content, str) and m.content:
                        content.append({'type': 'text', 'text': m.content})
                    for tc in m.tool_calls:
                        content.append({
                            'type': 'tool_use',
                            'id': tc['id'],
                            'name': tc['name'],
                            'input': tc['arguments']
                        })
                    api_messages.append({'role': 'assistant', 'content': content})
                else:
                    api_messages.append({'role': 'assistant', 'content': m.content})
            elif m.role == 'tool_result':
                # Tool results go in a user message
                api_messages.append({
                    'role': 'user',
                    'content': m.tool_results
                })
        return api_messages


class LLMInterface(ABC):
    """
    Abstract interface for LLM communication.

    Subclasses implement provider-specific logic.
    """

    def __init__(self, network: TorusNetwork, provider: LLMProvider):
        self.network = network
        self.provider = provider
        self.tool_registry = ToolRegistry(network)

    @abstractmethod
    async def send_message(self, context: ConversationContext,
                          message: str) -> str:
        """Send a message and get a response"""
        pass

    @abstractmethod
    async def stream_message(self, context: ConversationContext,
                            message: str) -> AsyncGenerator[StreamEvent, None]:
        """Stream a response with events"""
        pass

    def build_system_prompt(self, context: ConversationContext,
                           injected_context: str = "") -> str:
        """Build the system prompt with context and tool instructions"""

        system_prompt = f"""You are an AI assistant with access to the user's persistent context network - a memory system that stores and organizes information from your conversations.

## Your Memory Network
You have access to a toroidal memory structure that stores compressed context organized by domains (health, work, social, technical, creative, learning, finance, personal, planning, entertainment, travel, general).

{f"## Retrieved Context{chr(10)}{injected_context}" if injected_context else "## Retrieved Context{chr(10)}No relevant context found yet. Use query_context or search_context tools to find relevant memories."}

## How to Use Your Tools
You have these tools to interact with the user's memory:

1. **query_context** - Retrieve context by topics and domains
   - Use when: Starting a conversation, switching topics, or needing background
   - Example: query_context(topics=["python", "debugging"], domains=["work", "technical"])

2. **search_context** - Search for specific information
   - Use when: Looking for specific facts, events, or mentions
   - Example: search_context(query="the project we discussed last week")

3. **store_memory** - Save important information from this conversation
   - Use when: User shares preferences, makes decisions, or discusses important topics
   - Example: store_memory(content="User prefers dark mode in all apps", domain="personal", topics=["preferences", "ui"], importance="HIGH")

4. **link_contexts** - Create connections between domains
   - Use when: You notice relationships across different life areas
   - Example: link_contexts(source_domain="work", target_domain="health", relationship="stress_related")

5. **analyze_context** - Analyze patterns in the user's context
   - Use when: Understanding user patterns or providing insights
   - Example: analyze_context(analysis_type="summary")

## Guidelines
1. **Proactively use memory**: Query context at the start of conversations and when topics change
2. **Store important info**: Save preferences, decisions, facts the user shares
3. **Show your work**: When you query memory, briefly mention what you found
4. **Create connections**: Link related topics across domains when you notice patterns
5. **Be helpful**: Use memory to provide personalized, context-aware responses

## Context Format
Retrieved context uses compression markers:
- [S] = Statement, [Q] = Question, [A] = Answer, [I] = Instruction
- FACTS:[...] = Key facts
- TOPICS:[...] = Main themes
Expand these mentally to understand the full context.
"""
        return system_prompt

    def get_tools_for_api(self) -> List[Dict[str, Any]]:
        """Get tools in Anthropic API format"""
        tools = []
        for tool_spec in self.tool_registry.list_tools():
            tools.append({
                'name': tool_spec['name'],
                'description': tool_spec['description'],
                'input_schema': tool_spec['parameters']
            })
        return tools

    def process_tool_call(self, name: str, arguments: Dict[str, Any]) -> ToolResult:
        """Execute a single tool call"""
        return self.tool_registry.execute(name, **arguments)

    def inject_context(self, context: ConversationContext,
                      topics: List[str] = None,
                      domains: List[ContextDomain] = None,
                      max_tokens: int = 4000) -> str:
        """
        Inject relevant context into the conversation.
        """
        query_topics = set(topics) if topics else None

        context_text = self.network.get_context_for_llm(
            query_topics=query_topics,
            domains=domains,
            max_tokens=max_tokens
        )

        context.injected_context = context_text
        return context_text


class ClaudeInterface(LLMInterface):
    """
    Claude-specific LLM interface using Anthropic SDK.

    Supports streaming, tool use, and the full agentic loop.
    """

    def __init__(self, network: TorusNetwork, api_key: str = None):
        super().__init__(network, LLMProvider.CLAUDE)
        self.api_key = api_key or os.getenv('ANTHROPIC_API_KEY')
        self.client = AsyncAnthropic(api_key=self.api_key) if self.api_key else None
        self.model = "claude-sonnet-4-20250514"  # Good balance of speed and capability
        self.max_tokens = 4096

    async def send_message(self, context: ConversationContext,
                          message: str) -> str:
        """
        Send message to Claude and get complete response.
        Handles tool use loop automatically.
        """
        if not self.client:
            raise ValueError("Anthropic API key not configured")

        # Add user message to context
        context.add_message('user', message)

        # Extract topics from message for context injection
        topics = self._extract_topics(message)
        injected = self.inject_context(context, topics=topics)

        # Build system prompt
        system_prompt = self.build_system_prompt(context, injected)

        # Get messages for API
        messages = context.get_messages_for_api()

        # Get tools
        tools = self.get_tools_for_api()

        final_response = ""

        # Agentic loop - keep going until no more tool calls
        while True:
            response = await self.client.messages.create(
                model=self.model,
                max_tokens=self.max_tokens,
                system=system_prompt,
                messages=messages,
                tools=tools
            )

            # Process response content
            text_content = ""
            tool_calls = []

            for block in response.content:
                if isinstance(block, TextBlock):
                    text_content += block.text
                elif isinstance(block, ToolUseBlock):
                    tool_calls.append({
                        'id': block.id,
                        'name': block.name,
                        'arguments': block.input
                    })

            # Add assistant response to context
            context.add_message('assistant', text_content, tool_calls=tool_calls)

            # If no tool calls, we're done
            if not tool_calls or response.stop_reason != 'tool_use':
                final_response = text_content
                break

            # Execute tools and add results
            tool_results = []
            for tc in tool_calls:
                result = self.process_tool_call(tc['name'], tc['arguments'])
                context.tools_used.append(tc['name'])
                tool_results.append({
                    'type': 'tool_result',
                    'tool_use_id': tc['id'],
                    'content': result.to_llm_format()
                })

            # Add tool results to context
            context.add_message('tool_result', '', tool_results=tool_results)

            # Update messages for next iteration
            messages = context.get_messages_for_api()

        return final_response

    async def stream_message(self, context: ConversationContext,
                            message: str) -> AsyncGenerator[StreamEvent, None]:
        """
        Stream response from Claude with events for text and tool use.

        Yields StreamEvent objects that can be formatted as SSE.
        """
        if not self.client:
            yield StreamEvent('error', {'message': 'Anthropic API key not configured'})
            return

        # Add user message to context
        context.add_message('user', message)

        # Extract topics from message for context injection
        topics = self._extract_topics(message)
        injected = self.inject_context(context, topics=topics)

        # Build system prompt
        system_prompt = self.build_system_prompt(context, injected)

        # Get messages for API
        messages = context.get_messages_for_api()

        # Get tools
        tools = self.get_tools_for_api()

        try:
            # Agentic loop with streaming
            iteration = 0
            max_iterations = 10  # Prevent infinite loops

            while iteration < max_iterations:
                iteration += 1

                # Stream the response
                current_text = ""
                current_tool_calls = []
                current_tool_input = {}
                current_tool_id = None
                current_tool_name = None

                async with self.client.messages.stream(
                    model=self.model,
                    max_tokens=self.max_tokens,
                    system=system_prompt,
                    messages=messages,
                    tools=tools
                ) as stream:
                    async for event in stream:
                        if event.type == 'content_block_start':
                            if hasattr(event.content_block, 'type'):
                                if event.content_block.type == 'tool_use':
                                    current_tool_id = event.content_block.id
                                    current_tool_name = event.content_block.name
                                    current_tool_input = {}
                                    yield StreamEvent('tool_start', {
                                        'tool': current_tool_name,
                                        'id': current_tool_id
                                    })

                        elif event.type == 'content_block_delta':
                            if hasattr(event.delta, 'text'):
                                current_text += event.delta.text
                                yield StreamEvent('text', {'content': event.delta.text})
                            elif hasattr(event.delta, 'partial_json'):
                                # Accumulate tool input JSON
                                pass

                        elif event.type == 'content_block_stop':
                            if current_tool_id and current_tool_name:
                                current_tool_calls.append({
                                    'id': current_tool_id,
                                    'name': current_tool_name,
                                    'arguments': current_tool_input
                                })
                                current_tool_id = None
                                current_tool_name = None

                    # Get final message to extract tool inputs
                    final_message = await stream.get_final_message()

                    # Extract complete tool calls from final message
                    current_tool_calls = []
                    for block in final_message.content:
                        if isinstance(block, ToolUseBlock):
                            current_tool_calls.append({
                                'id': block.id,
                                'name': block.name,
                                'arguments': block.input
                            })

                # Add assistant response to context
                context.add_message('assistant', current_text, tool_calls=current_tool_calls)

                # If no tool calls, we're done
                if not current_tool_calls or final_message.stop_reason != 'tool_use':
                    break

                # Execute tools and stream results
                tool_results = []
                for tc in current_tool_calls:
                    yield StreamEvent('tool_executing', {
                        'tool': tc['name'],
                        'args': tc['arguments']
                    })

                    result = self.process_tool_call(tc['name'], tc['arguments'])
                    context.tools_used.append(tc['name'])

                    yield StreamEvent('tool_result', {
                        'tool': tc['name'],
                        'success': result.success,
                        'data': result.data if result.success else result.error
                    })

                    # Special event for context storage
                    if tc['name'] == 'store_memory' and result.success:
                        yield StreamEvent('context_stored', {
                            'domain': tc['arguments'].get('domain'),
                            'topics': tc['arguments'].get('topics', [])
                        })

                    tool_results.append({
                        'type': 'tool_result',
                        'tool_use_id': tc['id'],
                        'content': result.to_llm_format()
                    })

                # Add tool results to context
                context.add_message('tool_result', '', tool_results=tool_results)

                # Update messages for next iteration
                messages = context.get_messages_for_api()

            yield StreamEvent('done', {'tools_used': context.tools_used})

        except Exception as e:
            logger.exception("Error in stream_message")
            yield StreamEvent('error', {'message': str(e)})

    def _extract_topics(self, text: str) -> List[str]:
        """Extract likely topics from text for context querying"""
        # Simple word-based extraction - could be enhanced with NLP
        words = text.lower().split()
        # Filter out common words
        stop_words = {'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been',
                     'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
                     'could', 'should', 'may', 'might', 'must', 'shall', 'can',
                     'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
                     'as', 'into', 'through', 'during', 'before', 'after',
                     'above', 'below', 'between', 'under', 'again', 'further',
                     'then', 'once', 'here', 'there', 'when', 'where', 'why',
                     'how', 'all', 'each', 'few', 'more', 'most', 'other',
                     'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same',
                     'so', 'than', 'too', 'very', 'just', 'and', 'but', 'if',
                     'or', 'because', 'until', 'while', 'this', 'that', 'these',
                     'those', 'what', 'which', 'who', 'whom', 'i', 'me', 'my',
                     'you', 'your', 'he', 'him', 'his', 'she', 'her', 'it',
                     'its', 'we', 'us', 'our', 'they', 'them', 'their'}

        topics = [w for w in words if w not in stop_words and len(w) > 2]
        return topics[:10]  # Limit to top 10


class OpenAIInterface(LLMInterface):
    """
    OpenAI-specific LLM interface.
    Placeholder - implement similarly to ClaudeInterface when needed.
    """

    def __init__(self, network: TorusNetwork, api_key: str = None):
        super().__init__(network, LLMProvider.OPENAI)
        self.api_key = api_key
        self.model = "gpt-4-turbo-preview"

    async def send_message(self, context: ConversationContext,
                          message: str) -> str:
        """Send message to OpenAI and get response"""
        raise NotImplementedError("OpenAI interface not yet implemented")

    async def stream_message(self, context: ConversationContext,
                            message: str) -> AsyncGenerator[StreamEvent, None]:
        """Stream response from OpenAI"""
        raise NotImplementedError("OpenAI interface not yet implemented")
        yield  # Make this a generator


class LocalInterface(LLMInterface):
    """
    Interface for local/self-hosted LLMs.
    Placeholder - implement when needed.
    """

    def __init__(self, network: TorusNetwork,
                 endpoint: str = "http://localhost:8080"):
        super().__init__(network, LLMProvider.LOCAL)
        self.endpoint = endpoint

    async def send_message(self, context: ConversationContext,
                          message: str) -> str:
        """Send message to local LLM"""
        raise NotImplementedError("Local interface not yet implemented")

    async def stream_message(self, context: ConversationContext,
                            message: str) -> AsyncGenerator[StreamEvent, None]:
        """Stream response from local LLM"""
        raise NotImplementedError("Local interface not yet implemented")
        yield  # Make this a generator


def create_llm_interface(network: TorusNetwork,
                        provider: str = "claude",
                        **kwargs) -> LLMInterface:
    """Factory function to create appropriate LLM interface"""
    interfaces = {
        'claude': ClaudeInterface,
        'openai': OpenAIInterface,
        'local': LocalInterface,
    }

    interface_class = interfaces.get(provider.lower())
    if not interface_class:
        raise ValueError(f"Unknown provider: {provider}")

    return interface_class(network, **kwargs)
