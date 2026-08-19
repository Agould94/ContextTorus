"""
Database Models

SQLAlchemy/Pydantic models for persistent storage.
These models enable storing the torus network state in a database.
"""

from datetime import datetime
from typing import Dict, List, Optional, Set, Any
from pydantic import BaseModel, Field
import json


# ============================================================================
# Pydantic Models for API/Serialization
# ============================================================================

class UserModel(BaseModel):
    """User model for API"""
    user_id: str
    email: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    last_active: datetime = Field(default_factory=datetime.utcnow)
    settings: Dict[str, Any] = Field(default_factory=dict)

    class Config:
        from_attributes = True


class NodeModel(BaseModel):
    """Torus node model for API"""
    node_id: str
    compressed_context: str = ""
    raw_context_hash: str = ""
    token_estimate: int = 0
    theta: float
    phi: float
    x: float
    y: float
    z: float
    importance: str = "MEDIUM"
    topics: List[str] = Field(default_factory=list)
    created_at: datetime
    last_accessed: datetime
    access_count: int = 0
    conversation_id: Optional[str] = None

    class Config:
        from_attributes = True


class VoidModel(BaseModel):
    """Void node model for API"""
    void_id: str
    parent_torus_id: Optional[str] = None
    linked_void_ids: List[str] = Field(default_factory=list)
    indexed_node_keys: List[str] = Field(default_factory=list)
    domain_tags: List[str] = Field(default_factory=list)
    created_at: datetime
    total_context_tokens: int = 0

    class Config:
        from_attributes = True


class TorusModel(BaseModel):
    """Torus model for API"""
    torus_id: str
    network_id: str
    domain: str
    domain_tags: List[str] = Field(default_factory=list)
    major_radius: float = 5.0
    minor_radius: float = 2.0
    ring_divisions: int = 12
    tube_divisions: int = 8
    total_nodes: int = 0
    total_tokens: int = 0
    created_at: datetime
    last_modified: datetime

    class Config:
        from_attributes = True


class NetworkModel(BaseModel):
    """Network model for API"""
    network_id: str
    user_id: str
    total_tori: int = 0
    total_tokens: int = 0
    created_at: datetime
    last_modified: datetime

    class Config:
        from_attributes = True


class ContextLoopModel(BaseModel):
    """Context loop model for API"""
    loop_id: str
    torus_id: str
    center_anchor_id: str
    primary_topic: str = ""
    all_topics: List[str] = Field(default_factory=list)
    total_tokens: int = 0
    conversation_id: Optional[str] = None
    compression_ratio: float = 1.0
    compression_algorithm: str = "none"
    created_at: datetime
    last_modified: datetime

    class Config:
        from_attributes = True


class ContextEdgeModel(BaseModel):
    """Context edge model for API"""
    edge_id: str
    loop_id: str
    compressed_content: str = ""
    original_hash: str = ""
    token_count: int = 0
    position_index: float = 0.0
    edge_type: str = "statement"
    topics: List[str] = Field(default_factory=list)
    importance_weight: float = 0.5
    original_timestamp: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


# ============================================================================
# SQLAlchemy Models (for actual database storage)
# ============================================================================

# Note: These would be used with SQLAlchemy ORM
# For now, using dict-based storage. In production, replace with:
#
# from sqlalchemy import Column, String, Integer, Float, DateTime, ForeignKey, JSON
# from sqlalchemy.ext.declarative import declarative_base
# from sqlalchemy.orm import relationship
#
# Base = declarative_base()
#
# class UserDB(Base):
#     __tablename__ = 'users'
#     user_id = Column(String, primary_key=True)
#     email = Column(String, nullable=True)
#     created_at = Column(DateTime, default=datetime.utcnow)
#     last_active = Column(DateTime, default=datetime.utcnow)
#     settings = Column(JSON, default={})
#     networks = relationship("NetworkDB", back_populates="user")
#
# class NetworkDB(Base):
#     __tablename__ = 'networks'
#     network_id = Column(String, primary_key=True)
#     user_id = Column(String, ForeignKey('users.user_id'))
#     total_tori = Column(Integer, default=0)
#     total_tokens = Column(Integer, default=0)
#     created_at = Column(DateTime, default=datetime.utcnow)
#     last_modified = Column(DateTime, default=datetime.utcnow)
#     user = relationship("UserDB", back_populates="networks")
#     tori = relationship("TorusDB", back_populates="network")
#
# ... etc.


class InMemoryStorage:
    """
    In-memory storage for development/testing.

    Replace with actual database in production.
    """

    def __init__(self):
        self.users: Dict[str, Dict] = {}
        self.networks: Dict[str, Dict] = {}
        self.tori: Dict[str, Dict] = {}
        self.nodes: Dict[str, Dict] = {}
        self.voids: Dict[str, Dict] = {}
        self.loops: Dict[str, Dict] = {}
        self.edges: Dict[str, Dict] = {}

    def save_user(self, user: UserModel) -> None:
        self.users[user.user_id] = user.model_dump()

    def get_user(self, user_id: str) -> Optional[UserModel]:
        data = self.users.get(user_id)
        return UserModel(**data) if data else None

    def save_network(self, network: NetworkModel) -> None:
        self.networks[network.network_id] = network.model_dump()

    def get_network(self, network_id: str) -> Optional[NetworkModel]:
        data = self.networks.get(network_id)
        return NetworkModel(**data) if data else None

    def get_networks_for_user(self, user_id: str) -> List[NetworkModel]:
        return [
            NetworkModel(**data)
            for data in self.networks.values()
            if data.get('user_id') == user_id
        ]

    def save_torus(self, torus: TorusModel) -> None:
        self.tori[torus.torus_id] = torus.model_dump()

    def get_torus(self, torus_id: str) -> Optional[TorusModel]:
        data = self.tori.get(torus_id)
        return TorusModel(**data) if data else None

    def get_tori_for_network(self, network_id: str) -> List[TorusModel]:
        return [
            TorusModel(**data)
            for data in self.tori.values()
            if data.get('network_id') == network_id
        ]

    def save_node(self, node: NodeModel, torus_id: str) -> None:
        node_data = node.model_dump()
        node_data['torus_id'] = torus_id
        self.nodes[node.node_id] = node_data

    def get_nodes_for_torus(self, torus_id: str) -> List[NodeModel]:
        return [
            NodeModel(**{k: v for k, v in data.items() if k != 'torus_id'})
            for data in self.nodes.values()
            if data.get('torus_id') == torus_id
        ]

    def save_void(self, void: VoidModel) -> None:
        self.voids[void.void_id] = void.model_dump()

    def get_void(self, void_id: str) -> Optional[VoidModel]:
        data = self.voids.get(void_id)
        return VoidModel(**data) if data else None

    def save_loop(self, loop: ContextLoopModel) -> None:
        self.loops[loop.loop_id] = loop.model_dump()

    def get_loops_for_torus(self, torus_id: str) -> List[ContextLoopModel]:
        return [
            ContextLoopModel(**data)
            for data in self.loops.values()
            if data.get('torus_id') == torus_id
        ]

    def save_edge(self, edge: ContextEdgeModel) -> None:
        self.edges[edge.edge_id] = edge.model_dump()

    def get_edges_for_loop(self, loop_id: str) -> List[ContextEdgeModel]:
        return [
            ContextEdgeModel(**data)
            for data in self.edges.values()
            if data.get('loop_id') == loop_id
        ]

    def to_json(self) -> str:
        """Export all data as JSON"""
        return json.dumps({
            'users': self.users,
            'networks': self.networks,
            'tori': self.tori,
            'nodes': self.nodes,
            'voids': self.voids,
            'loops': self.loops,
            'edges': self.edges
        }, default=str, indent=2)

    def from_json(self, json_str: str) -> None:
        """Import data from JSON"""
        data = json.loads(json_str)
        self.users = data.get('users', {})
        self.networks = data.get('networks', {})
        self.tori = data.get('tori', {})
        self.nodes = data.get('nodes', {})
        self.voids = data.get('voids', {})
        self.loops = data.get('loops', {})
        self.edges = data.get('edges', {})
