"""
API Routes

All API endpoints for the ContextTorus system.
"""

from fastapi import APIRouter, HTTPException, Depends, Query, Body
from typing import List, Optional, Set
from datetime import datetime
from pydantic import BaseModel, Field
import logging

from core.torus_network import TorusNetwork
from core.context_torus import ContextTorus, ContextDomain
from core.context_loop import ContextLoop, ContextEdge, EdgeType
from core.torus_node import NodeImportance
from compression.compressor import ContextCompressor, CompressionLevel
from llm.tools import ToolRegistry, ToolResult
from .dependencies import get_network, get_user_id

logger = logging.getLogger(__name__)
router = APIRouter()


# ============================================================================
# Pydantic Models for Request/Response
# ============================================================================

class CreateTorusRequest(BaseModel):
    domain: str = Field(..., description="Domain for the torus")
    domain_tags: List[str] = Field(default=[], description="Additional tags")
    ring_divisions: int = Field(default=12, ge=4, le=48)
    tube_divisions: int = Field(default=8, ge=4, le=24)


class StoreContextRequest(BaseModel):
    content: str = Field(..., description="Content to store")
    domain: str = Field(..., description="Target domain")
    topics: List[str] = Field(default=[], description="Topic tags")
    importance: str = Field(default="MEDIUM", description="Importance level")
    conversation_id: Optional[str] = None


class QueryContextRequest(BaseModel):
    topics: List[str] = Field(default=[], description="Topics to search")
    domains: List[str] = Field(default=[], description="Domains to search")
    max_tokens: int = Field(default=4000, ge=100, le=32000)
    min_importance: Optional[str] = None


class LinkTorusRequest(BaseModel):
    source_torus_id: str
    target_torus_id: str
    relationship: str = "related"


class ConversationMessage(BaseModel):
    role: str = Field(..., description="'user' or 'assistant'")
    content: str
    timestamp: Optional[str] = None


class StoreConversationRequest(BaseModel):
    messages: List[ConversationMessage]
    domain: str = Field(default="general")
    primary_topic: str = Field(default="")
    conversation_id: Optional[str] = None


class ToolCallRequest(BaseModel):
    tool_name: str
    arguments: dict = Field(default={})


class SearchRequest(BaseModel):
    query: str
    domains: List[str] = Field(default=[])
    max_results: int = Field(default=20, ge=1, le=100)


# ============================================================================
# Network Management Endpoints
# ============================================================================

@router.get("/network")
async def get_network_info(network: TorusNetwork = Depends(get_network)):
    """Get network overview and statistics"""
    return network.get_network_stats()


@router.get("/network/visualization")
async def get_network_visualization(network: TorusNetwork = Depends(get_network)):
    """Get complete network data for 3D visualization"""
    return network.to_visualization_data()


# ============================================================================
# Torus Management Endpoints
# ============================================================================

@router.get("/tori")
async def list_tori(network: TorusNetwork = Depends(get_network)):
    """List all tori in the network"""
    return {
        'tori': [
            {
                'torus_id': t.torus_id,
                'domain': t.domain.value,
                'domain_tags': list(t.domain_tags),
                'total_tokens': t.total_tokens,
                'total_nodes': t.total_nodes,
                'context_loops': len(t.context_loops)
            }
            for t in network.tori.values()
        ]
    }


@router.post("/tori")
async def create_torus(
    request: CreateTorusRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Create a new torus for a domain"""
    try:
        domain = ContextDomain(request.domain)
    except ValueError:
        domain = ContextDomain.GENERAL

    torus = ContextTorus(
        domain=domain,
        domain_tags=set(request.domain_tags) | {request.domain},
        ring_divisions=request.ring_divisions,
        tube_divisions=request.tube_divisions
    )

    network.add_torus(torus)

    return {
        'torus_id': torus.torus_id,
        'domain': torus.domain.value,
        'created': True
    }


@router.get("/tori/{torus_id}")
async def get_torus(
    torus_id: str,
    network: TorusNetwork = Depends(get_network)
):
    """Get details for a specific torus"""
    if torus_id not in network.tori:
        raise HTTPException(status_code=404, detail="Torus not found")

    torus = network.tori[torus_id]
    return torus.to_visualization_data()


@router.delete("/tori/{torus_id}")
async def delete_torus(
    torus_id: str,
    network: TorusNetwork = Depends(get_network)
):
    """Delete a torus from the network"""
    removed = network.remove_torus(torus_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Torus not found")

    return {'deleted': True, 'torus_id': torus_id}


@router.post("/tori/link")
async def link_tori(
    request: LinkTorusRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Create a link between two tori via their voids"""
    success = network.link_tori(
        request.source_torus_id,
        request.target_torus_id,
        request.relationship
    )

    if not success:
        raise HTTPException(status_code=404, detail="One or both tori not found")

    return {'linked': True}


@router.post("/tori/auto-link")
async def auto_link_tori(
    min_shared_topics: int = Query(default=2, ge=1),
    network: TorusNetwork = Depends(get_network)
):
    """Automatically link tori that share topics"""
    links_created = network.auto_link_by_topics(min_shared_topics)
    return {'links_created': links_created}


# ============================================================================
# Context Storage Endpoints
# ============================================================================

@router.post("/context/store")
async def store_context(
    request: StoreContextRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Store new context in the network"""
    compressor = ContextCompressor()

    # Get or create torus
    try:
        domain = ContextDomain(request.domain)
    except ValueError:
        domain = ContextDomain.GENERAL

    torus = network.get_or_create_torus(domain, set(request.topics) | {request.domain})

    # Compress content
    compression = compressor.compress(request.content, CompressionLevel.MODERATE)

    # Create context loop
    loop = ContextLoop(
        conversation_id=request.conversation_id,
        primary_topic=request.topics[0] if request.topics else request.domain
    )

    # Create edge
    try:
        importance = NodeImportance[request.importance]
    except KeyError:
        importance = NodeImportance.MEDIUM

    edge = ContextEdge(
        compressed_content=compression.compressed_text,
        original_hash=compression.original_hash,
        token_count=compression.compressed_tokens,
        topics=set(request.topics),
        importance_weight=importance.value
    )
    loop.add_edge(edge)

    # Place on torus
    affected_nodes = torus.place_context_loop(loop)

    return {
        'stored': True,
        'loop_id': loop.loop_id,
        'torus_id': torus.torus_id,
        'compression_ratio': round(compression.compression_ratio, 2),
        'tokens_stored': compression.compressed_tokens,
        'nodes_affected': len(affected_nodes)
    }


@router.post("/context/store-conversation")
async def store_conversation(
    request: StoreConversationRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Store an entire conversation"""
    compressor = ContextCompressor()

    # Get or create torus
    try:
        domain = ContextDomain(request.domain)
    except ValueError:
        domain = ContextDomain.GENERAL

    torus = network.get_or_create_torus(domain)

    # Convert messages
    messages = [
        {'role': m.role, 'content': m.content, 'timestamp': m.timestamp}
        for m in request.messages
    ]

    # Compress conversation
    compression = compressor.compress_conversation(messages, CompressionLevel.MODERATE)

    # Create loop
    loop = ContextLoop(
        conversation_id=request.conversation_id,
        primary_topic=request.primary_topic or request.domain,
        compression_ratio=compression.compression_ratio,
        compression_algorithm="moderate"
    )

    # Add edges for each message
    for i, msg in enumerate(messages):
        edge_type = EdgeType.RESPONSE if msg['role'] == 'assistant' else EdgeType.STATEMENT
        edge = ContextEdge(
            compressed_content=msg['content'][:500],  # Truncate for now
            token_count=len(msg['content'].split()),
            edge_type=edge_type,
            topics=set(compression.metadata.get('topics', []))
        )
        loop.edges.append(edge)

    loop._rebuild_connections()
    loop._recompute_positions()

    # Place on torus
    affected_nodes = torus.place_context_loop(loop)

    return {
        'stored': True,
        'loop_id': loop.loop_id,
        'torus_id': torus.torus_id,
        'messages_stored': len(messages),
        'compression_ratio': round(compression.compression_ratio, 2)
    }


# ============================================================================
# Context Query Endpoints
# ============================================================================

@router.post("/context/query")
async def query_context(
    request: QueryContextRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Query context from the network"""
    domains = []
    for d in request.domains:
        try:
            domains.append(ContextDomain(d))
        except ValueError:
            pass

    min_importance = None
    if request.min_importance:
        try:
            min_importance = NodeImportance[request.min_importance]
        except KeyError:
            pass

    context = network.get_context_for_llm(
        query_topics=set(request.topics) if request.topics else None,
        domains=domains if domains else None,
        max_tokens=request.max_tokens,
        min_importance=min_importance
    )

    return {
        'context': context,
        'topics_queried': request.topics,
        'domains_queried': request.domains
    }


@router.post("/context/search")
async def search_context(
    request: SearchRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Search for specific context"""
    query_topics = set(request.query.lower().split())

    results = network.semantic_search(
        query_topics=query_topics,
        max_results=request.max_results
    )

    return {
        'results': [
            {
                'node_id': node.node_id,
                'content': node.compressed_context[:300],
                'topics': list(node.topics),
                'importance': node.importance.name,
                'score': round(score, 3)
            }
            for node, score in results
        ],
        'total_results': len(results)
    }


@router.get("/context/domains")
async def list_domains():
    """List all available context domains"""
    return {
        'domains': [
            {'value': d.value, 'name': d.name}
            for d in ContextDomain
        ]
    }


# ============================================================================
# LLM Tool Endpoints
# ============================================================================

@router.get("/tools")
async def list_tools(network: TorusNetwork = Depends(get_network)):
    """List all available LLM tools"""
    registry = ToolRegistry(network)
    return {'tools': registry.list_tools()}


@router.post("/tools/execute")
async def execute_tool(
    request: ToolCallRequest,
    network: TorusNetwork = Depends(get_network)
):
    """Execute an LLM tool"""
    registry = ToolRegistry(network)
    result = registry.execute(request.tool_name, **request.arguments)

    return result.to_dict()


@router.post("/tools/analyze")
async def analyze_network(
    analysis_type: str = Query(default="summary"),
    domain: Optional[str] = None,
    network: TorusNetwork = Depends(get_network)
):
    """Run analysis on the network"""
    registry = ToolRegistry(network)
    result = registry.execute(
        'analyze_context',
        analysis_type=analysis_type,
        domain=domain
    )

    return result.to_dict()


# ============================================================================
# Visualization Endpoints
# ============================================================================

@router.get("/visualization/torus/{torus_id}")
async def get_torus_visualization(
    torus_id: str,
    network: TorusNetwork = Depends(get_network)
):
    """Get 3D visualization data for a specific torus"""
    if torus_id not in network.tori:
        raise HTTPException(status_code=404, detail="Torus not found")

    return network.tori[torus_id].to_visualization_data()


@router.get("/visualization/network")
async def get_full_visualization(
    network: TorusNetwork = Depends(get_network)
):
    """Get complete 3D visualization data for the entire network"""
    return network.to_visualization_data()


# ============================================================================
# Compression Endpoints
# ============================================================================

@router.post("/compression/compress")
async def compress_text(
    text: str = Body(...),
    level: str = Query(default="moderate")
):
    """Compress text and return result"""
    compressor = ContextCompressor()

    level_map = {
        "minimal": CompressionLevel.MINIMAL,
        "moderate": CompressionLevel.MODERATE,
        "aggressive": CompressionLevel.AGGRESSIVE,
        "extreme": CompressionLevel.EXTREME,
    }

    compression_level = level_map.get(level, CompressionLevel.MODERATE)
    result = compressor.compress(text, compression_level)

    return result.to_dict()


@router.post("/compression/estimate-tokens")
async def estimate_tokens(text: str = Body(...)):
    """Estimate token count for text"""
    from compression.token_estimator import TokenEstimator

    estimator = TokenEstimator()
    estimate = estimator.estimate(text)

    return {
        'token_count': estimate.token_count,
        'char_count': estimate.char_count,
        'word_count': estimate.word_count,
        'line_count': estimate.line_count
    }
