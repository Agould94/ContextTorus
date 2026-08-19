"""
LLM Tools - Tools that the LLM can use to interact with the torus network.

These tools enable the LLM to:
1. Query context across domains
2. Search for specific information
3. Store new context
4. Create links between contexts
5. Analyze patterns in context

Each tool is designed to be callable by the LLM with structured parameters.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Dict, List, Any, Optional, Set, Callable
from datetime import datetime
from enum import Enum
import json

from core.torus_network import TorusNetwork
from core.context_torus import ContextTorus, ContextDomain
from core.context_loop import ContextLoop, ContextEdge, ContextLoopBuilder
from core.torus_node import TorusNode, NodeImportance
from compression.compressor import ContextCompressor, CompressionLevel


@dataclass
class ToolResult:
    """Standard result format for all tools"""
    success: bool
    data: Any = None
    error: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            'success': self.success,
            'data': self.data,
            'error': self.error,
            'metadata': self.metadata
        }

    def to_llm_format(self) -> str:
        """Format result for LLM consumption"""
        if not self.success:
            return f"[ERROR] {self.error}"

        if isinstance(self.data, str):
            return self.data
        elif isinstance(self.data, list):
            return '\n'.join(str(item) for item in self.data)
        elif isinstance(self.data, dict):
            return json.dumps(self.data, indent=2, default=str)
        else:
            return str(self.data)


class BaseTool(ABC):
    """Base class for all LLM tools"""

    def __init__(self, network: TorusNetwork):
        self.network = network

    @property
    @abstractmethod
    def name(self) -> str:
        """Tool name for LLM invocation"""
        pass

    @property
    @abstractmethod
    def description(self) -> str:
        """Description for LLM understanding"""
        pass

    @property
    @abstractmethod
    def parameters(self) -> Dict[str, Any]:
        """JSON Schema for parameters"""
        pass

    @abstractmethod
    def execute(self, **kwargs) -> ToolResult:
        """Execute the tool"""
        pass

    def to_function_spec(self) -> Dict[str, Any]:
        """Generate OpenAI-style function specification"""
        return {
            'name': self.name,
            'description': self.description,
            'parameters': {
                'type': 'object',
                'properties': self.parameters,
                'required': [k for k, v in self.parameters.items() if v.get('required', False)]
            }
        }


class TorusQueryTool(BaseTool):
    """
    Query context from the torus network.

    The LLM uses this to retrieve relevant context for responding to users.
    """

    @property
    def name(self) -> str:
        return "query_context"

    @property
    def description(self) -> str:
        return """Query the user's context network for relevant information.
        Use this to retrieve past conversations, preferences, and information
        organized by domain (health, work, social, technical, etc.).
        Returns compressed context that can be expanded mentally."""

    @property
    def parameters(self) -> Dict[str, Any]:
        return {
            'topics': {
                'type': 'array',
                'items': {'type': 'string'},
                'description': 'Topics to search for (e.g., ["python", "debugging"])',
                'required': False
            },
            'domains': {
                'type': 'array',
                'items': {'type': 'string', 'enum': [d.value for d in ContextDomain]},
                'description': 'Domains to search in (e.g., ["work", "technical"])',
                'required': False
            },
            'max_tokens': {
                'type': 'integer',
                'description': 'Maximum tokens to return (default: 4000)',
                'required': False
            },
            'min_importance': {
                'type': 'string',
                'enum': ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
                'description': 'Minimum importance level to include',
                'required': False
            },
            'time_range': {
                'type': 'object',
                'properties': {
                    'start': {'type': 'string', 'format': 'date-time'},
                    'end': {'type': 'string', 'format': 'date-time'}
                },
                'description': 'Time range filter',
                'required': False
            }
        }

    def execute(self, **kwargs) -> ToolResult:
        try:
            topics = set(kwargs.get('topics', []))
            domain_strs = kwargs.get('domains', [])
            max_tokens = kwargs.get('max_tokens', 4000)
            min_importance_str = kwargs.get('min_importance')

            # Convert domains
            domains = []
            for d in domain_strs:
                try:
                    domains.append(ContextDomain(d))
                except ValueError:
                    pass

            # Convert importance
            min_importance = None
            if min_importance_str:
                min_importance = NodeImportance[min_importance_str]

            # Query the network
            context = self.network.get_context_for_llm(
                query_topics=topics if topics else None,
                domains=domains if domains else None,
                max_tokens=max_tokens,
                min_importance=min_importance
            )

            return ToolResult(
                success=True,
                data=context,
                metadata={
                    'topics_queried': list(topics),
                    'domains_queried': domain_strs,
                    'token_estimate': len(context.split()) * 1.3
                }
            )

        except Exception as e:
            return ToolResult(success=False, error=str(e))


class ContextSearchTool(BaseTool):
    """
    Search for specific information across the context network.

    More targeted than query - finds specific mentions, facts, or patterns.
    """

    @property
    def name(self) -> str:
        return "search_context"

    @property
    def description(self) -> str:
        return """Search for specific information in the user's context history.
        Use this to find mentions of specific topics, people, projects, or events.
        Returns matching context with relevance scores."""

    @property
    def parameters(self) -> Dict[str, Any]:
        return {
            'query': {
                'type': 'string',
                'description': 'Search query (keywords or natural language)',
                'required': True
            },
            'search_type': {
                'type': 'string',
                'enum': ['semantic', 'keyword', 'topic'],
                'description': 'Type of search to perform',
                'required': False
            },
            'max_results': {
                'type': 'integer',
                'description': 'Maximum number of results (default: 10)',
                'required': False
            },
            'domains': {
                'type': 'array',
                'items': {'type': 'string'},
                'description': 'Limit search to specific domains',
                'required': False
            }
        }

    def execute(self, **kwargs) -> ToolResult:
        try:
            query = kwargs.get('query', '')
            search_type = kwargs.get('search_type', 'semantic')
            max_results = kwargs.get('max_results', 10)

            if not query:
                return ToolResult(success=False, error="Query is required")

            # Extract topics from query for semantic search
            query_topics = set(query.lower().split())

            # Perform search
            results = self.network.semantic_search(
                query_topics=query_topics,
                max_results=max_results
            )

            # Format results
            formatted_results = []
            for node, score in results:
                formatted_results.append({
                    'content': node.compressed_context[:500],  # Truncate
                    'topics': list(node.topics),
                    'importance': node.importance.name,
                    'relevance_score': round(score, 3),
                    'last_accessed': node.last_accessed.isoformat()
                })

            return ToolResult(
                success=True,
                data=formatted_results,
                metadata={
                    'query': query,
                    'result_count': len(results),
                    'search_type': search_type
                }
            )

        except Exception as e:
            return ToolResult(success=False, error=str(e))


class MemoryStoreTool(BaseTool):
    """
    Store new context in the torus network.

    The LLM uses this to save important information from conversations.
    """

    def __init__(self, network: TorusNetwork):
        super().__init__(network)
        self.compressor = ContextCompressor()

    @property
    def name(self) -> str:
        return "store_memory"

    @property
    def description(self) -> str:
        return """Store important information from the current conversation.
        Use this to save facts, preferences, decisions, or any information
        that should be remembered for future conversations.
        Content is automatically compressed and organized by domain."""

    @property
    def parameters(self) -> Dict[str, Any]:
        return {
            'content': {
                'type': 'string',
                'description': 'The content to store',
                'required': True
            },
            'domain': {
                'type': 'string',
                'enum': [d.value for d in ContextDomain],
                'description': 'Primary domain for this content',
                'required': True
            },
            'topics': {
                'type': 'array',
                'items': {'type': 'string'},
                'description': 'Topics/tags for this content',
                'required': False
            },
            'importance': {
                'type': 'string',
                'enum': ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
                'description': 'Importance level (default: MEDIUM)',
                'required': False
            },
            'conversation_id': {
                'type': 'string',
                'description': 'ID of the source conversation',
                'required': False
            }
        }

    def execute(self, **kwargs) -> ToolResult:
        try:
            content = kwargs.get('content', '')
            domain_str = kwargs.get('domain', 'general')
            topics = kwargs.get('topics', [])
            importance_str = kwargs.get('importance', 'MEDIUM')
            conversation_id = kwargs.get('conversation_id')

            if not content:
                return ToolResult(success=False, error="Content is required")

            # Convert parameters
            domain = ContextDomain(domain_str)
            importance = NodeImportance[importance_str]

            # Compress the content
            compression_result = self.compressor.compress(
                content,
                CompressionLevel.MODERATE
            )

            # Get or create torus for this domain
            torus = self.network.get_or_create_torus(
                domain=domain,
                domain_tags=set(topics) | {domain_str}
            )

            # Create a context loop from the content
            builder = ContextLoopBuilder(self.compressor)
            loop = ContextLoop(
                conversation_id=conversation_id,
                primary_topic=topics[0] if topics else domain_str
            )

            # Add the compressed content as an edge
            from core.context_loop import ContextEdge, EdgeType
            edge = ContextEdge(
                compressed_content=compression_result.compressed_text,
                original_hash=compression_result.original_hash,
                token_count=compression_result.compressed_tokens,
                topics=set(topics),
                importance_weight=importance.value
            )
            loop.add_edge(edge)

            # Place on torus
            affected_nodes = torus.place_context_loop(loop)

            # Update network stats
            self.network.total_tokens += compression_result.compressed_tokens

            return ToolResult(
                success=True,
                data={
                    'stored': True,
                    'domain': domain_str,
                    'topics': topics,
                    'compression_ratio': round(compression_result.compression_ratio, 2),
                    'tokens_stored': compression_result.compressed_tokens,
                    'nodes_affected': len(affected_nodes)
                },
                metadata={
                    'loop_id': loop.loop_id,
                    'torus_id': torus.torus_id
                }
            )

        except Exception as e:
            return ToolResult(success=False, error=str(e))


class ContextLinkTool(BaseTool):
    """
    Create links between context domains.

    The LLM uses this to establish relationships between different areas
    of the user's context (e.g., linking work projects to health impacts).
    """

    @property
    def name(self) -> str:
        return "link_contexts"

    @property
    def description(self) -> str:
        return """Create a link between two context domains or topics.
        Use this when you discover relationships between different areas
        of the user's life or interests. Links enable faster cross-domain
        context retrieval."""

    @property
    def parameters(self) -> Dict[str, Any]:
        return {
            'source_domain': {
                'type': 'string',
                'description': 'Source domain or torus ID',
                'required': True
            },
            'target_domain': {
                'type': 'string',
                'description': 'Target domain or torus ID',
                'required': True
            },
            'relationship': {
                'type': 'string',
                'description': 'Description of the relationship (e.g., "causes", "related_to")',
                'required': False
            },
            'bidirectional': {
                'type': 'boolean',
                'description': 'Whether link goes both ways (default: true)',
                'required': False
            }
        }

    def execute(self, **kwargs) -> ToolResult:
        try:
            source = kwargs.get('source_domain', '')
            target = kwargs.get('target_domain', '')
            relationship = kwargs.get('relationship', 'related')

            if not source or not target:
                return ToolResult(success=False, error="Both source and target required")

            # Find or create tori
            source_tori = self.network.find_by_domain(source)
            target_tori = self.network.find_by_domain(target)

            if not source_tori:
                # Create new torus for source domain
                try:
                    domain = ContextDomain(source)
                except ValueError:
                    domain = ContextDomain.GENERAL
                source_torus = self.network.get_or_create_torus(domain, {source})
            else:
                source_torus = source_tori[0]

            if not target_tori:
                try:
                    domain = ContextDomain(target)
                except ValueError:
                    domain = ContextDomain.GENERAL
                target_torus = self.network.get_or_create_torus(domain, {target})
            else:
                target_torus = target_tori[0]

            # Create the link
            source_torus.void.link_to(target_torus.void, relationship)

            return ToolResult(
                success=True,
                data={
                    'linked': True,
                    'source': source,
                    'target': target,
                    'relationship': relationship
                },
                metadata={
                    'source_torus_id': source_torus.torus_id,
                    'target_torus_id': target_torus.torus_id
                }
            )

        except Exception as e:
            return ToolResult(success=False, error=str(e))


class AnalysisTool(BaseTool):
    """
    Analyze patterns and trends in the context network.

    The LLM uses this to understand user patterns over time.
    """

    @property
    def name(self) -> str:
        return "analyze_context"

    @property
    def description(self) -> str:
        return """Analyze the user's context network for patterns and insights.
        Can analyze topic frequency, domain connections, temporal patterns,
        and importance distributions. Use this to understand the user better."""

    @property
    def parameters(self) -> Dict[str, Any]:
        return {
            'analysis_type': {
                'type': 'string',
                'enum': ['topics', 'domains', 'timeline', 'connections', 'summary'],
                'description': 'Type of analysis to perform',
                'required': True
            },
            'domain': {
                'type': 'string',
                'description': 'Specific domain to analyze (optional)',
                'required': False
            },
            'time_range_days': {
                'type': 'integer',
                'description': 'Number of days to analyze (default: 30)',
                'required': False
            }
        }

    def execute(self, **kwargs) -> ToolResult:
        try:
            analysis_type = kwargs.get('analysis_type', 'summary')
            domain = kwargs.get('domain')
            time_range_days = kwargs.get('time_range_days', 30)

            if analysis_type == 'topics':
                result = self._analyze_topics(domain)
            elif analysis_type == 'domains':
                result = self._analyze_domains()
            elif analysis_type == 'connections':
                result = self._analyze_connections()
            elif analysis_type == 'summary':
                result = self._generate_summary()
            else:
                result = self._generate_summary()

            return ToolResult(success=True, data=result)

        except Exception as e:
            return ToolResult(success=False, error=str(e))

    def _analyze_topics(self, domain: Optional[str] = None) -> Dict[str, Any]:
        """Analyze topic frequency and distribution"""
        topic_counts: Dict[str, int] = {}

        tori = (
            self.network.find_by_domain(domain) if domain
            else list(self.network.tori.values())
        )

        for torus in tori:
            if not torus:
                continue
            for node in torus.nodes_with_content():
                for topic in node.topics:
                    topic_counts[topic] = topic_counts.get(topic, 0) + 1

        # Sort by frequency
        sorted_topics = sorted(topic_counts.items(), key=lambda x: x[1], reverse=True)

        return {
            'top_topics': sorted_topics[:20],
            'total_unique_topics': len(topic_counts),
            'domain_analyzed': domain or 'all'
        }

    def _analyze_domains(self) -> Dict[str, Any]:
        """Analyze domain distribution"""
        domain_stats = {}

        for torus in self.network.tori.values():
            domain = torus.domain.value
            if domain not in domain_stats:
                domain_stats[domain] = {
                    'tori_count': 0,
                    'total_tokens': 0,
                    'nodes_with_content': 0
                }

            domain_stats[domain]['tori_count'] += 1
            domain_stats[domain]['total_tokens'] += torus.total_tokens
            domain_stats[domain]['nodes_with_content'] += sum(
                1 for _ in torus.nodes_with_content()
            )

        return {
            'domains': domain_stats,
            'total_tori': self.network.total_tori,
            'total_tokens': self.network.total_tokens
        }

    def _analyze_connections(self) -> Dict[str, Any]:
        """Analyze void link network"""
        connections = []

        for torus in self.network.tori.values():
            for linked_void in torus.void.linked_voids.values():
                connections.append({
                    'source': torus.domain.value,
                    'target': linked_void.parent_torus_id,
                    'source_id': torus.torus_id
                })

        return {
            'connections': connections,
            'total_links': len(connections) // 2,  # Bidirectional
            'isolated_tori': [
                t.torus_id for t in self.network.tori.values()
                if not t.void.linked_voids
            ]
        }

    def _generate_summary(self) -> Dict[str, Any]:
        """Generate overall network summary"""
        stats = self.network.get_network_stats()

        # Find most active domains
        domain_activity = {}
        for torus in self.network.tori.values():
            domain = torus.domain.value
            if domain not in domain_activity:
                domain_activity[domain] = 0
            for node in torus.nodes_with_content():
                domain_activity[domain] += node.access_count

        sorted_domains = sorted(
            domain_activity.items(),
            key=lambda x: x[1],
            reverse=True
        )

        return {
            'network_stats': stats,
            'most_active_domains': sorted_domains[:5],
            'total_conversations': sum(
                len(t.context_loops) for t in self.network.tori.values()
            )
        }


class ToolRegistry:
    """Registry for all available LLM tools"""

    def __init__(self, network: TorusNetwork):
        self.network = network
        self.tools: Dict[str, BaseTool] = {}
        self._register_default_tools()

    def _register_default_tools(self):
        """Register the default set of tools"""
        self.register(TorusQueryTool(self.network))
        self.register(ContextSearchTool(self.network))
        self.register(MemoryStoreTool(self.network))
        self.register(ContextLinkTool(self.network))
        self.register(AnalysisTool(self.network))

    def register(self, tool: BaseTool):
        """Register a tool"""
        self.tools[tool.name] = tool

    def get(self, name: str) -> Optional[BaseTool]:
        """Get a tool by name"""
        return self.tools.get(name)

    def execute(self, name: str, **kwargs) -> ToolResult:
        """Execute a tool by name"""
        tool = self.get(name)
        if not tool:
            return ToolResult(success=False, error=f"Unknown tool: {name}")
        return tool.execute(**kwargs)

    def list_tools(self) -> List[Dict[str, Any]]:
        """List all available tools with their specs"""
        return [tool.to_function_spec() for tool in self.tools.values()]

    def get_tool_descriptions(self) -> str:
        """Get formatted descriptions for LLM system prompt"""
        descriptions = []
        for tool in self.tools.values():
            params = ', '.join(tool.parameters.keys())
            descriptions.append(f"- {tool.name}({params}): {tool.description[:100]}...")
        return '\n'.join(descriptions)
