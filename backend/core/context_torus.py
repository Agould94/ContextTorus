"""
ContextTorus - A 3D toroidal structure for organizing context loops.

This maps context loops onto a torus surface, enabling:
- Spatial organization of related content
- No-edge topology (everything connects)
- A void center for O(1) cross-domain jumps
- Visual representation in 3D space
"""

import math
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Any, Iterator, Callable, Tuple
from datetime import datetime
from enum import Enum

from .torus_node import TorusNode, VoidNode, NodeImportance
from .context_loop import ContextLoop, ContextEdge


class ContextDomain(Enum):
    """Predefined context domains for organizing user life"""
    HEALTH = "health"               # Physical/mental health
    WORK = "work"                   # Career, job, professional
    SOCIAL = "social"               # Relationships, social life
    TECHNICAL = "technical"         # Technical/coding topics
    CREATIVE = "creative"           # Art, music, writing
    LEARNING = "learning"           # Education, study
    FINANCE = "finance"             # Money, investments
    PERSONAL = "personal"           # Personal thoughts, identity
    PLANNING = "planning"           # Goals, schedules, plans
    ENTERTAINMENT = "entertainment" # Media, games, hobbies
    TRAVEL = "travel"               # Travel, locations
    GENERAL = "general"             # Miscellaneous


@dataclass
class ContextTorus:
    """
    A 3D torus structure containing context nodes organized by domain.

    The torus has:
    - R (major radius): Distance from center of torus to center of tube
    - r (minor radius): Radius of the tube itself
    - Ring divisions: Segments around the main ring (phi direction)
    - Tube divisions: Segments around the tube cross-section (theta direction)

    Each node on the torus surface holds compressed context from loops.
    The void at the center enables O(1) jumps to related tori.
    """

    torus_id: str = field(default_factory=lambda: str(uuid.uuid4()))

    # Torus geometry
    major_radius: float = 5.0
    minor_radius: float = 2.0
    ring_divisions: int = 12
    tube_divisions: int = 8

    # Domain classification
    domain: ContextDomain = ContextDomain.GENERAL
    domain_tags: Set[str] = field(default_factory=set)

    # The node grid [ring_index][tube_index]
    nodes: List[List[TorusNode]] = field(default_factory=list)

    # The void center
    void: VoidNode = field(default_factory=VoidNode)

    # Context loops stored in this torus
    context_loops: Dict[str, ContextLoop] = field(default_factory=dict)

    # Metadata
    user_id: Optional[str] = None
    created_at: datetime = field(default_factory=datetime.utcnow)
    last_modified: datetime = field(default_factory=datetime.utcnow)
    total_nodes: int = 0
    total_tokens: int = 0

    def __post_init__(self):
        if not self.nodes:
            self._build()
        self.void.parent_torus_id = self.torus_id
        self.void.domain_tags = self.domain_tags.copy()

    def _parametric_to_cartesian(self, theta: float, phi: float) -> Tuple[float, float, float]:
        """
        Convert torus parametric coordinates to 3D Cartesian.

        theta: angle around the tube cross-section (0 to 2π)
        phi: angle around the main ring (0 to 2π)

        Standard torus parametric equations:
        x = (R + r*cos(theta)) * cos(phi)
        y = (R + r*cos(theta)) * sin(phi)
        z = r * sin(theta)
        """
        R, r = self.major_radius, self.minor_radius
        x = (R + r * math.cos(theta)) * math.cos(phi)
        y = (R + r * math.cos(theta)) * math.sin(phi)
        z = r * math.sin(theta)
        return x, y, z

    def _build(self) -> None:
        """Construct the torus node grid"""
        self.nodes = []

        for i in range(self.ring_divisions):
            phi = 2 * math.pi * i / self.ring_divisions
            ring = []

            for j in range(self.tube_divisions):
                theta = 2 * math.pi * j / self.tube_divisions
                x, y, z = self._parametric_to_cartesian(theta, phi)

                node = TorusNode(
                    node_id=f"{self.torus_id}_r{i}_t{j}",
                    theta=theta,
                    phi=phi,
                    x=x, y=y, z=z
                )
                ring.append(node)

            self.nodes.append(ring)

        self._link_nodes()
        self.total_nodes = self.ring_divisions * self.tube_divisions

    def _link_nodes(self) -> None:
        """Connect adjacent nodes on the torus surface"""
        for i in range(self.ring_divisions):
            for j in range(self.tube_divisions):
                node = self.nodes[i][j]

                # Next/prev around the ring (phi direction)
                next_ring = (i + 1) % self.ring_divisions
                prev_ring = (i - 1) % self.ring_divisions

                # Next/prev around the tube (theta direction)
                next_tube = (j + 1) % self.tube_divisions
                prev_tube = (j - 1) % self.tube_divisions

                node.references['ring_next'] = self.nodes[next_ring][j]
                node.references['ring_prev'] = self.nodes[prev_ring][j]
                node.references['tube_next'] = self.nodes[i][next_tube]
                node.references['tube_prev'] = self.nodes[i][prev_tube]

                # Diagonal references for richer connectivity
                node.references['diag_next_next'] = self.nodes[next_ring][next_tube]
                node.references['diag_next_prev'] = self.nodes[next_ring][prev_tube]
                node.references['diag_prev_next'] = self.nodes[prev_ring][next_tube]
                node.references['diag_prev_prev'] = self.nodes[prev_ring][prev_tube]

    def get_node(self, ring: int, tube: int) -> TorusNode:
        """Get node at position, with automatic wrapping"""
        return self.nodes[ring % self.ring_divisions][tube % self.tube_divisions]

    def all_nodes(self) -> Iterator[TorusNode]:
        """Iterate through all nodes"""
        for ring in self.nodes:
            for node in ring:
                yield node

    def nodes_with_content(self) -> Iterator[TorusNode]:
        """Iterate through nodes that have context"""
        for node in self.all_nodes():
            if node.compressed_context:
                yield node

    def distance_to_void_center(self, node: TorusNode) -> float:
        """Calculate distance from a node to the torus center (the void)"""
        return math.sqrt(node.x**2 + node.y**2 + node.z**2)

    def get_inner_surface_nodes(self) -> List[TorusNode]:
        """
        Get nodes on the inner surface (facing the void).
        These are closest to the center hole.
        """
        inner_nodes = []
        for ring in self.nodes:
            min_dist = float('inf')
            inner_node = None
            for node in ring:
                dist = self.distance_to_void_center(node)
                if dist < min_dist:
                    min_dist = dist
                    inner_node = node
            if inner_node:
                inner_nodes.append(inner_node)
        return inner_nodes

    def get_outer_surface_nodes(self) -> List[TorusNode]:
        """Get nodes on the outer surface (farthest from void)"""
        outer_nodes = []
        for ring in self.nodes:
            max_dist = 0
            outer_node = None
            for node in ring:
                dist = self.distance_to_void_center(node)
                if dist > max_dist:
                    max_dist = dist
                    outer_node = node
            if outer_node:
                outer_nodes.append(outer_node)
        return outer_nodes

    def place_context_loop(self, loop: ContextLoop,
                          start_ring: int = 0,
                          start_tube: int = 0) -> List[TorusNode]:
        """
        Place a context loop onto the torus surface.

        Maps loop edges to torus nodes, distributing around the surface.
        Returns list of nodes that received content.
        """
        self.context_loops[loop.loop_id] = loop
        affected_nodes = []

        n_edges = len(loop.edges)
        if n_edges == 0:
            return affected_nodes

        # Distribute edges across the torus
        for i, edge in enumerate(loop.edges):
            # Calculate position on torus
            progress = i / n_edges
            ring = (start_ring + int(progress * self.ring_divisions)) % self.ring_divisions
            tube = (start_tube + (i % self.tube_divisions)) % self.tube_divisions

            node = self.get_node(ring, tube)

            # Append or update context
            if node.compressed_context:
                node.compressed_context += f"\n---\n{edge.compressed_content}"
            else:
                node.compressed_context = edge.compressed_content

            node.token_estimate += edge.token_count
            node.topics.update(edge.topics)
            node.conversation_id = loop.conversation_id

            # Set importance based on edge weight
            if edge.importance_weight >= 0.8:
                node.importance = NodeImportance.HIGH
            elif edge.importance_weight >= 0.6:
                node.importance = NodeImportance.MEDIUM
            else:
                node.importance = NodeImportance.LOW

            affected_nodes.append(node)
            self.total_tokens += edge.token_count

        # Index key nodes in the void for O(1) access
        if loop.primary_topic:
            first_node = affected_nodes[0] if affected_nodes else None
            if first_node:
                self.void.index_node(loop.primary_topic, first_node)

        self.last_modified = datetime.utcnow()
        return affected_nodes

    def search_by_topic(self, topic: str) -> List[TorusNode]:
        """Find all nodes containing a topic"""
        return [node for node in self.all_nodes() if topic in node.topics]

    def search_by_importance(self, min_importance: NodeImportance) -> List[TorusNode]:
        """Find nodes at or above an importance level"""
        return [
            node for node in self.all_nodes()
            if node.importance.value >= min_importance.value
        ]

    def search_by_date_range(self, start: datetime, end: datetime) -> List[TorusNode]:
        """Find nodes created within a date range"""
        return [
            node for node in self.all_nodes()
            if start <= node.created_at <= end
        ]

    def get_context_for_llm(self,
                           max_tokens: int = 4000,
                           topics: Set[str] = None,
                           min_importance: NodeImportance = None) -> str:
        """
        Generate LLM-readable context from the torus.

        Filters by topics and importance, respects token budget.
        """
        context_parts = []
        current_tokens = 0

        # Header
        header = f"[CONTEXT_TORUS:{self.torus_id[:8]}|domain={self.domain.value}]\n"
        context_parts.append(header)

        # Collect relevant nodes
        nodes = list(self.nodes_with_content())

        # Filter by importance
        if min_importance:
            nodes = [n for n in nodes if n.importance.value >= min_importance.value]

        # Filter by topics
        if topics:
            nodes = [n for n in nodes if n.topics & topics]

        # Sort by importance then recency
        nodes.sort(key=lambda n: (n.importance.value, n.last_accessed), reverse=True)

        for node in nodes:
            if current_tokens + node.token_estimate > max_tokens:
                break

            node_context = f"[{','.join(node.topics)}|{node.importance.name}]: {node.compressed_context}"
            context_parts.append(node_context)
            current_tokens += node.token_estimate
            node.touch()

        # Add void links info
        if self.void.linked_voids:
            links = list(self.void.linked_voids.keys())[:5]
            context_parts.append(f"\n[LINKED_DOMAINS: {','.join(links)}]")

        return "\n".join(context_parts)

    def to_visualization_data(self) -> Dict[str, Any]:
        """
        Export data for 3D visualization in the frontend.
        """
        nodes_data = []
        for node in self.all_nodes():
            nodes_data.append({
                'id': node.node_id,
                'x': node.x,
                'y': node.y,
                'z': node.z,
                'hasContent': bool(node.compressed_context),
                'topics': list(node.topics),
                'importance': node.importance.name,
                'tokenCount': node.token_estimate
            })

        edges_data = []
        seen = set()
        for node in self.all_nodes():
            for direction, neighbor in node.references.items():
                edge_key = tuple(sorted([node.node_id, neighbor.node_id]))
                if edge_key not in seen:
                    edges_data.append({
                        'source': node.node_id,
                        'target': neighbor.node_id,
                        'type': direction
                    })
                    seen.add(edge_key)

        return {
            'torus_id': self.torus_id,
            'domain': self.domain.value,
            'domain_tags': list(self.domain_tags),
            'geometry': {
                'majorRadius': self.major_radius,
                'minorRadius': self.minor_radius,
                'ringDivisions': self.ring_divisions,
                'tubeDivisions': self.tube_divisions
            },
            'nodes': nodes_data,
            'edges': edges_data,
            'void': {
                'id': self.void.void_id,
                'linkedVoids': list(self.void.linked_voids.keys()),
                'indexedNodes': list(self.void.indexed_nodes.keys())
            },
            'stats': {
                'totalNodes': self.total_nodes,
                'nodesWithContent': sum(1 for _ in self.nodes_with_content()),
                'totalTokens': self.total_tokens,
                'contextLoops': len(self.context_loops)
            }
        }

    def to_dict(self) -> Dict[str, Any]:
        """Serialize for storage"""
        return {
            'torus_id': self.torus_id,
            'major_radius': self.major_radius,
            'minor_radius': self.minor_radius,
            'ring_divisions': self.ring_divisions,
            'tube_divisions': self.tube_divisions,
            'domain': self.domain.value,
            'domain_tags': list(self.domain_tags),
            'user_id': self.user_id,
            'created_at': self.created_at.isoformat(),
            'last_modified': self.last_modified.isoformat(),
            'total_nodes': self.total_nodes,
            'total_tokens': self.total_tokens,
            'void': self.void.to_dict(),
            'context_loops': {k: v.to_dict() for k, v in self.context_loops.items()},
            'nodes': [[node.to_dict() for node in ring] for ring in self.nodes]
        }
