"""
TorusNode and VoidNode - Core building blocks of the toroidal context network.

The TorusNode represents a single point on the torus surface containing
compressed context data. The VoidNode is the center junction that enables
O(1) jumps between different context tori.
"""

import math
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Any
from datetime import datetime
from enum import Enum


class NodeImportance(Enum):
    """Importance levels for context nodes"""
    CRITICAL = 1.0      # Core identity/preference information
    HIGH = 0.75         # Frequently referenced context
    MEDIUM = 0.5        # Standard context
    LOW = 0.25          # Peripheral context
    EPHEMERAL = 0.1     # Temporary/one-time context


@dataclass
class TorusNode:
    """
    A node on the torus surface containing compressed context.

    Each node holds:
    - Compressed context data (LLM-readable)
    - Position in toroidal space (theta, phi)
    - 3D Cartesian coordinates for visualization
    - References to adjacent nodes (forming the torus mesh)
    - Metadata for searching and filtering

    The key insight: opposite edges connect, creating a surface with no
    boundaries. Context flows continuously around the torus.
    """

    node_id: str = field(default_factory=lambda: str(uuid.uuid4()))

    # Content
    compressed_context: str = ""
    raw_context_hash: str = ""  # Hash of original uncompressed context
    token_estimate: int = 0

    # Position in torus parametric space
    theta: float = 0.0  # Angle around the tube (0 to 2π)
    phi: float = 0.0    # Angle around the ring (0 to 2π)

    # 3D Cartesian coordinates for visualization
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0

    # References to adjacent nodes (the mesh connections)
    references: Dict[str, 'TorusNode'] = field(default_factory=dict)

    # Metadata for search and filtering
    importance: NodeImportance = NodeImportance.MEDIUM
    topics: Set[str] = field(default_factory=set)
    created_at: datetime = field(default_factory=datetime.utcnow)
    last_accessed: datetime = field(default_factory=datetime.utcnow)
    access_count: int = 0

    # Source conversation reference
    conversation_id: Optional[str] = None
    message_indices: List[int] = field(default_factory=list)

    # Embedding vector for semantic search (stored separately, reference here)
    embedding_id: Optional[str] = None

    def __repr__(self):
        return f"TorusNode({self.node_id[:8]}..., topics={self.topics})"

    def __hash__(self):
        return hash(self.node_id)

    def __eq__(self, other):
        if isinstance(other, TorusNode):
            return self.node_id == other.node_id
        return False

    def touch(self):
        """Mark node as accessed"""
        self.last_accessed = datetime.utcnow()
        self.access_count += 1

    def get_neighbor(self, direction: str) -> Optional['TorusNode']:
        """Get adjacent node in specified direction"""
        return self.references.get(direction)

    def get_all_neighbors(self) -> List['TorusNode']:
        """Get all adjacent nodes"""
        return list(self.references.values())

    def distance_to(self, other: 'TorusNode') -> float:
        """Euclidean distance to another node in 3D space"""
        return math.sqrt(
            (self.x - other.x) ** 2 +
            (self.y - other.y) ** 2 +
            (self.z - other.z) ** 2
        )

    def angular_distance_to(self, other: 'TorusNode') -> tuple:
        """Angular distance in torus parametric space"""
        d_theta = abs(self.theta - other.theta)
        d_phi = abs(self.phi - other.phi)
        # Account for wrap-around
        d_theta = min(d_theta, 2 * math.pi - d_theta)
        d_phi = min(d_phi, 2 * math.pi - d_phi)
        return (d_theta, d_phi)

    def to_dict(self) -> Dict[str, Any]:
        """Serialize for storage/API"""
        return {
            'node_id': self.node_id,
            'compressed_context': self.compressed_context,
            'raw_context_hash': self.raw_context_hash,
            'token_estimate': self.token_estimate,
            'theta': self.theta,
            'phi': self.phi,
            'x': self.x,
            'y': self.y,
            'z': self.z,
            'importance': self.importance.name,
            'topics': list(self.topics),
            'created_at': self.created_at.isoformat(),
            'last_accessed': self.last_accessed.isoformat(),
            'access_count': self.access_count,
            'conversation_id': self.conversation_id,
            'message_indices': self.message_indices,
            'embedding_id': self.embedding_id,
            'references': list(self.references.keys())
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> 'TorusNode':
        """Deserialize from storage/API"""
        node = cls(
            node_id=data['node_id'],
            compressed_context=data['compressed_context'],
            raw_context_hash=data.get('raw_context_hash', ''),
            token_estimate=data.get('token_estimate', 0),
            theta=data['theta'],
            phi=data['phi'],
            x=data['x'],
            y=data['y'],
            z=data['z'],
            importance=NodeImportance[data.get('importance', 'MEDIUM')],
            topics=set(data.get('topics', [])),
            created_at=datetime.fromisoformat(data['created_at']),
            last_accessed=datetime.fromisoformat(data['last_accessed']),
            access_count=data.get('access_count', 0),
            conversation_id=data.get('conversation_id'),
            message_indices=data.get('message_indices', []),
            embedding_id=data.get('embedding_id')
        )
        return node


@dataclass
class VoidNode:
    """
    The center void - the unchanging center of a torus that acts as a
    hyperdimensional junction point between tori.

    Key properties:
    - Its pointer stays constant (does not loop back to edge)
    - Links to other VoidNodes create the inter-torus network
    - Indexes high-value nodes for O(1) access
    - Contains domain/topic tags for semantic routing

    The void transforms from "empty space" into the most connected point
    in the system - the one place that CAN touch everything without
    BEING anything itself.
    """

    void_id: str = field(default_factory=lambda: str(uuid.uuid4()))

    # Parent torus reference (set after torus creation)
    parent_torus_id: Optional[str] = None

    # Links to other voids (creating the inter-torus network)
    linked_voids: Dict[str, 'VoidNode'] = field(default_factory=dict)

    # Indexed nodes for O(1) access to high-value context
    indexed_nodes: Dict[str, TorusNode] = field(default_factory=dict)

    # Domain/topic tags for semantic routing
    domain_tags: Set[str] = field(default_factory=set)

    # Metadata
    created_at: datetime = field(default_factory=datetime.utcnow)
    total_context_tokens: int = 0

    def __repr__(self):
        return f"VoidNode({self.void_id[:8]}..., domains={self.domain_tags}, links={len(self.linked_voids)})"

    def __hash__(self):
        return hash(self.void_id)

    def link_to(self, other: 'VoidNode', relationship: str = "related"):
        """
        Create bidirectional link between voids.
        This is an O(1) operation that enables instant jumps between tori.
        """
        self.linked_voids[other.void_id] = other
        other.linked_voids[self.void_id] = self

    def unlink_from(self, other: 'VoidNode'):
        """Remove bidirectional link"""
        self.linked_voids.pop(other.void_id, None)
        other.linked_voids.pop(self.void_id, None)

    def index_node(self, key: str, node: TorusNode):
        """
        Index a node for O(1) access from the void.
        Use for frequently accessed or high-importance nodes.
        """
        self.indexed_nodes[key] = node

    def get_indexed(self, key: str) -> Optional[TorusNode]:
        """O(1) retrieval of indexed node"""
        return self.indexed_nodes.get(key)

    def find_linked_by_domain(self, domain_tag: str) -> List['VoidNode']:
        """Find all linked voids that share a domain tag"""
        return [
            void for void in self.linked_voids.values()
            if domain_tag in void.domain_tags
        ]

    def to_dict(self) -> Dict[str, Any]:
        """Serialize for storage/API"""
        return {
            'void_id': self.void_id,
            'parent_torus_id': self.parent_torus_id,
            'linked_void_ids': list(self.linked_voids.keys()),
            'indexed_node_keys': list(self.indexed_nodes.keys()),
            'domain_tags': list(self.domain_tags),
            'created_at': self.created_at.isoformat(),
            'total_context_tokens': self.total_context_tokens
        }
