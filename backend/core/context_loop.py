"""
ContextLoop and ContextEdge - The fundamental unit of context storage.

A ContextLoop is a circular structure where:
- Everything stays relevant at all points
- It's a single looping reprint of the entire context
- Each point has an index that evenly spaces importance
- No context edges - opposite edges connect

This is the "link in the chain" - when conceptualized correctly,
each loop has a center whose pointer stays constant, enabling
algorithmic control of chain connections.
"""

import math
import uuid
import hashlib
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Any, Iterator, Tuple
from datetime import datetime
from enum import Enum


class EdgeType(Enum):
    """Types of context edges within a loop"""
    STATEMENT = "statement"         # Factual assertion
    PREFERENCE = "preference"       # User preference/opinion
    QUESTION = "question"           # Query from user
    RESPONSE = "response"           # LLM response
    INSTRUCTION = "instruction"     # User command/instruction
    REFLECTION = "reflection"       # Meta-commentary
    REFERENCE = "reference"         # Reference to other context


@dataclass
class ContextEdge:
    """
    A single edge in the context loop.

    Each edge represents a discrete unit of context that connects
    to adjacent edges, forming the continuous loop. Edges have:
    - Compressed content (LLM-readable)
    - Position index for importance spacing
    - Type classification for filtering
    - Connections to previous/next edges
    """

    edge_id: str = field(default_factory=lambda: str(uuid.uuid4()))

    # Content
    compressed_content: str = ""
    original_hash: str = ""  # Hash of original uncompressed content
    token_count: int = 0

    # Position in loop (0.0 to 1.0, evenly spaced)
    position_index: float = 0.0

    # Classification
    edge_type: EdgeType = EdgeType.STATEMENT
    topics: Set[str] = field(default_factory=set)

    # Importance weight (0.0 to 1.0)
    importance_weight: float = 0.5

    # Temporal metadata
    original_timestamp: Optional[datetime] = None
    created_at: datetime = field(default_factory=datetime.utcnow)

    # Loop connections (set by ContextLoop)
    next_edge: Optional['ContextEdge'] = None
    prev_edge: Optional['ContextEdge'] = None

    # Cross-loop references (for overlapping contexts)
    cross_references: Dict[str, 'ContextEdge'] = field(default_factory=dict)

    def __repr__(self):
        return f"ContextEdge({self.edge_id[:8]}..., pos={self.position_index:.2f}, type={self.edge_type.value})"

    def __hash__(self):
        return hash(self.edge_id)

    def add_cross_reference(self, key: str, edge: 'ContextEdge'):
        """Link to an edge in another loop (overlapping context)"""
        self.cross_references[key] = edge

    def to_llm_format(self) -> str:
        """Format edge for LLM consumption"""
        return f"[{self.edge_type.value}|{self.importance_weight:.1f}|{','.join(self.topics)}]: {self.compressed_content}"

    def to_dict(self) -> Dict[str, Any]:
        return {
            'edge_id': self.edge_id,
            'compressed_content': self.compressed_content,
            'original_hash': self.original_hash,
            'token_count': self.token_count,
            'position_index': self.position_index,
            'edge_type': self.edge_type.value,
            'topics': list(self.topics),
            'importance_weight': self.importance_weight,
            'original_timestamp': self.original_timestamp.isoformat() if self.original_timestamp else None,
            'created_at': self.created_at.isoformat(),
            'next_edge_id': self.next_edge.edge_id if self.next_edge else None,
            'prev_edge_id': self.prev_edge.edge_id if self.prev_edge else None,
            'cross_reference_ids': {k: v.edge_id for k, v in self.cross_references.items()}
        }


@dataclass
class ContextLoop:
    """
    A circular context structure where opposite edges connect.

    Properties:
    - No edges are "first" or "last" - it's truly circular
    - Every point has equal potential access (O(n/2) worst case)
    - The loop has a conceptual "center" that doesn't participate
      in the circular flow but serves as the anchor point
    - Importance is evenly distributed by position_index

    The loop enables:
    - Continuous context flow with no boundary effects
    - Even distribution of importance across all content
    - A stable center point for chaining to other loops
    """

    loop_id: str = field(default_factory=lambda: str(uuid.uuid4()))

    # The edges forming the loop
    edges: List[ContextEdge] = field(default_factory=list)

    # The center anchor (does not loop, used for chaining)
    center_anchor_id: str = field(default_factory=lambda: str(uuid.uuid4()))

    # Connections to other loops via center anchors
    chained_loops: Dict[str, 'ContextLoop'] = field(default_factory=dict)

    # Metadata
    primary_topic: str = ""
    all_topics: Set[str] = field(default_factory=set)
    total_tokens: int = 0
    conversation_id: Optional[str] = None
    created_at: datetime = field(default_factory=datetime.utcnow)
    last_modified: datetime = field(default_factory=datetime.utcnow)

    # Compression metadata
    compression_ratio: float = 1.0  # original_tokens / compressed_tokens
    compression_algorithm: str = "none"

    def __repr__(self):
        return f"ContextLoop({self.loop_id[:8]}..., edges={len(self.edges)}, topic='{self.primary_topic}')"

    def __len__(self):
        return len(self.edges)

    def __iter__(self) -> Iterator[ContextEdge]:
        """Iterate through edges starting from position 0"""
        for edge in self.edges:
            yield edge

    def add_edge(self, edge: ContextEdge) -> None:
        """
        Add an edge to the loop and recompute positions.
        Maintains circular structure automatically.
        """
        self.edges.append(edge)
        self._rebuild_connections()
        self._recompute_positions()
        self.all_topics.update(edge.topics)
        self.total_tokens += edge.token_count
        self.last_modified = datetime.utcnow()

    def add_edges(self, edges: List[ContextEdge]) -> None:
        """Add multiple edges at once (more efficient)"""
        self.edges.extend(edges)
        self._rebuild_connections()
        self._recompute_positions()
        for edge in edges:
            self.all_topics.update(edge.topics)
            self.total_tokens += edge.token_count
        self.last_modified = datetime.utcnow()

    def _rebuild_connections(self) -> None:
        """Rebuild next/prev links to form circular structure"""
        if not self.edges:
            return

        n = len(self.edges)
        for i, edge in enumerate(self.edges):
            edge.next_edge = self.edges[(i + 1) % n]
            edge.prev_edge = self.edges[(i - 1) % n]

    def _recompute_positions(self) -> None:
        """Evenly space position indices around the loop"""
        n = len(self.edges)
        if n == 0:
            return

        for i, edge in enumerate(self.edges):
            edge.position_index = i / n

    def get_edge_at_position(self, position: float) -> ContextEdge:
        """
        Get the edge nearest to a position (0.0 to 1.0).
        Position wraps around: 1.1 == 0.1
        """
        if not self.edges:
            raise ValueError("Loop has no edges")

        # Normalize position to 0.0 - 1.0
        position = position % 1.0

        # Find nearest edge
        n = len(self.edges)
        index = round(position * n) % n
        return self.edges[index]

    def traverse(self, start_position: float = 0.0, steps: int = None) -> Iterator[ContextEdge]:
        """
        Traverse the loop starting from a position.
        If steps is None, traverses entire loop once.
        """
        if not self.edges:
            return

        start_edge = self.get_edge_at_position(start_position)
        steps = steps or len(self.edges)

        current = start_edge
        for _ in range(steps):
            yield current
            current = current.next_edge

    def traverse_by_importance(self, min_importance: float = 0.0) -> Iterator[ContextEdge]:
        """Traverse edges filtered by minimum importance"""
        for edge in self.edges:
            if edge.importance_weight >= min_importance:
                yield edge

    def traverse_by_topic(self, topic: str) -> Iterator[ContextEdge]:
        """Traverse edges containing a specific topic"""
        for edge in self.edges:
            if topic in edge.topics:
                yield edge

    def find_overlapping_edges(self, other_loop: 'ContextLoop') -> List[Tuple[ContextEdge, ContextEdge]]:
        """
        Find edges that might represent overlapping context.
        Uses topic intersection as heuristic.
        """
        overlaps = []
        for self_edge in self.edges:
            for other_edge in other_loop.edges:
                shared_topics = self_edge.topics & other_edge.topics
                if shared_topics:
                    overlaps.append((self_edge, other_edge))
        return overlaps

    def chain_to(self, other_loop: 'ContextLoop', relationship: str = "related") -> None:
        """
        Chain this loop to another via their center anchors.
        This is the key operation for building context networks.
        """
        self.chained_loops[other_loop.loop_id] = other_loop
        other_loop.chained_loops[self.loop_id] = self

    def unchain_from(self, other_loop: 'ContextLoop') -> None:
        """Remove chain connection"""
        self.chained_loops.pop(other_loop.loop_id, None)
        other_loop.chained_loops.pop(self.loop_id, None)

    def to_llm_context(self, max_tokens: int = None,
                       min_importance: float = 0.0,
                       topics_filter: Set[str] = None) -> str:
        """
        Generate LLM-readable context from the loop.

        This is the key output format - compressed, structured,
        and designed for LLM consumption.
        """
        context_parts = []
        current_tokens = 0

        # Header
        header = f"[CONTEXT_LOOP:{self.loop_id[:8]}|{self.primary_topic}]\n"
        context_parts.append(header)

        for edge in self.edges:
            # Filter by importance
            if edge.importance_weight < min_importance:
                continue

            # Filter by topics
            if topics_filter and not (edge.topics & topics_filter):
                continue

            # Check token budget
            if max_tokens and current_tokens + edge.token_count > max_tokens:
                break

            context_parts.append(edge.to_llm_format())
            current_tokens += edge.token_count

        # Footer with chain info
        if self.chained_loops:
            chain_info = f"\n[CHAINS_TO: {','.join(list(self.chained_loops.keys())[:5])}]"
            context_parts.append(chain_info)

        return "\n".join(context_parts)

    def compute_loop_hash(self) -> str:
        """Compute a hash of the entire loop content"""
        content = "".join(edge.compressed_content for edge in self.edges)
        return hashlib.sha256(content.encode()).hexdigest()

    def to_dict(self) -> Dict[str, Any]:
        return {
            'loop_id': self.loop_id,
            'center_anchor_id': self.center_anchor_id,
            'edges': [edge.to_dict() for edge in self.edges],
            'chained_loop_ids': list(self.chained_loops.keys()),
            'primary_topic': self.primary_topic,
            'all_topics': list(self.all_topics),
            'total_tokens': self.total_tokens,
            'conversation_id': self.conversation_id,
            'created_at': self.created_at.isoformat(),
            'last_modified': self.last_modified.isoformat(),
            'compression_ratio': self.compression_ratio,
            'compression_algorithm': self.compression_algorithm
        }


class ContextLoopBuilder:
    """
    Builder for constructing ContextLoops from raw conversation data.
    Handles the initial compression and structuring.
    """

    def __init__(self, compressor=None):
        self.compressor = compressor  # Will be injected

    def from_conversation(self,
                         messages: List[Dict[str, Any]],
                         conversation_id: str,
                         primary_topic: str = "") -> ContextLoop:
        """
        Build a ContextLoop from a list of conversation messages.

        Expected message format:
        {
            'role': 'user' | 'assistant',
            'content': str,
            'timestamp': datetime or str
        }
        """
        loop = ContextLoop(
            conversation_id=conversation_id,
            primary_topic=primary_topic
        )

        edges = []
        for i, msg in enumerate(messages):
            # Determine edge type from role
            if msg['role'] == 'user':
                edge_type = EdgeType.STATEMENT  # Could be more nuanced
            else:
                edge_type = EdgeType.RESPONSE

            # Compress content if compressor available
            content = msg['content']
            original_hash = hashlib.sha256(content.encode()).hexdigest()

            if self.compressor:
                compressed, token_count = self.compressor.compress(content)
            else:
                compressed = content
                token_count = len(content.split())  # Rough estimate

            # Parse timestamp
            timestamp = msg.get('timestamp')
            if isinstance(timestamp, str):
                timestamp = datetime.fromisoformat(timestamp)

            edge = ContextEdge(
                compressed_content=compressed,
                original_hash=original_hash,
                token_count=token_count,
                edge_type=edge_type,
                original_timestamp=timestamp,
                importance_weight=0.5  # Will be refined
            )
            edges.append(edge)

        loop.add_edges(edges)
        return loop

    def merge_loops(self, loops: List[ContextLoop],
                    new_primary_topic: str = "") -> ContextLoop:
        """
        Merge multiple loops into a single larger loop.
        Useful for consolidating related conversations.
        """
        merged = ContextLoop(primary_topic=new_primary_topic)

        all_edges = []
        for loop in loops:
            all_edges.extend(loop.edges)
            merged.all_topics.update(loop.all_topics)

        # Sort by original timestamp if available
        all_edges.sort(
            key=lambda e: e.original_timestamp or e.created_at
        )

        merged.add_edges(all_edges)

        # Preserve chain relationships
        for loop in loops:
            for chained_id, chained_loop in loop.chained_loops.items():
                if chained_loop not in loops:  # Don't chain to merged loops
                    merged.chained_loops[chained_id] = chained_loop

        return merged
