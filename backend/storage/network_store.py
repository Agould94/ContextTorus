"""
NetworkStore - Persistence layer for torus networks.

Handles saving and loading networks from storage.
"""

import json
import os
from datetime import datetime
from pathlib import Path
from typing import Dict, Optional, List
import logging

from core.torus_network import TorusNetwork
from core.context_torus import ContextTorus, ContextDomain
from core.context_loop import ContextLoop
from core.torus_node import TorusNode, VoidNode
from .models import (
    InMemoryStorage,
    UserModel,
    NetworkModel,
    TorusModel,
    NodeModel,
    VoidModel,
    ContextLoopModel
)

logger = logging.getLogger(__name__)


class NetworkStore:
    """
    Store and retrieve torus networks.

    Provides persistence for:
    - User networks
    - Tori within networks
    - Context loops and edges
    - Void links

    Uses file-based storage by default, can be extended for database.
    """

    def __init__(self, storage_path: str = None):
        self.storage_path = Path(storage_path or "./data")
        self.memory_store = InMemoryStorage()
        self._initialized = False

    async def initialize(self):
        """Initialize the store"""
        self.storage_path.mkdir(parents=True, exist_ok=True)
        await self._load_from_disk()
        self._initialized = True
        logger.info(f"NetworkStore initialized at {self.storage_path}")

    async def close(self):
        """Close the store and save data"""
        await self._save_to_disk()
        logger.info("NetworkStore closed")

    async def _load_from_disk(self):
        """Load all data from disk"""
        data_file = self.storage_path / "context_torus_data.json"
        if data_file.exists():
            try:
                with open(data_file, 'r') as f:
                    self.memory_store.from_json(f.read())
                logger.info(f"Loaded data from {data_file}")
            except Exception as e:
                logger.error(f"Error loading data: {e}")

    async def _save_to_disk(self):
        """Save all data to disk"""
        data_file = self.storage_path / "context_torus_data.json"
        try:
            with open(data_file, 'w') as f:
                f.write(self.memory_store.to_json())
            logger.info(f"Saved data to {data_file}")
        except Exception as e:
            logger.error(f"Error saving data: {e}")

    # ========================================================================
    # User Operations
    # ========================================================================

    async def get_or_create_user(self, user_id: str) -> UserModel:
        """Get existing user or create new one"""
        user = self.memory_store.get_user(user_id)
        if not user:
            user = UserModel(user_id=user_id)
            self.memory_store.save_user(user)
        return user

    async def update_user_activity(self, user_id: str):
        """Update user's last active timestamp"""
        user = await self.get_or_create_user(user_id)
        user.last_active = datetime.utcnow()
        self.memory_store.save_user(user)

    # ========================================================================
    # Network Operations
    # ========================================================================

    async def get_or_create_network(self, user_id: str) -> TorusNetwork:
        """Get user's network or create new one"""
        networks = self.memory_store.get_networks_for_user(user_id)

        if networks:
            # Load existing network
            network_model = networks[0]
            network = await self._load_network(network_model.network_id)
        else:
            # Create new network
            network = TorusNetwork(user_id=user_id)
            await self.save_network(network)

        return network

    async def save_network(self, network: TorusNetwork):
        """Save a network and all its components"""
        # Save network model
        network_model = NetworkModel(
            network_id=network.network_id,
            user_id=network.user_id,
            total_tori=network.total_tori,
            total_tokens=network.total_tokens,
            created_at=network.created_at,
            last_modified=network.last_modified
        )
        self.memory_store.save_network(network_model)

        # Save all tori
        for torus in network.tori.values():
            await self._save_torus(torus, network.network_id)

        # Auto-save to disk
        await self._save_to_disk()

    async def _save_torus(self, torus: ContextTorus, network_id: str):
        """Save a torus and its nodes"""
        torus_model = TorusModel(
            torus_id=torus.torus_id,
            network_id=network_id,
            domain=torus.domain.value,
            domain_tags=list(torus.domain_tags),
            major_radius=torus.major_radius,
            minor_radius=torus.minor_radius,
            ring_divisions=torus.ring_divisions,
            tube_divisions=torus.tube_divisions,
            total_nodes=torus.total_nodes,
            total_tokens=torus.total_tokens,
            created_at=torus.created_at,
            last_modified=torus.last_modified
        )
        self.memory_store.save_torus(torus_model)

        # Save void
        void_model = VoidModel(
            void_id=torus.void.void_id,
            parent_torus_id=torus.torus_id,
            linked_void_ids=list(torus.void.linked_voids.keys()),
            indexed_node_keys=list(torus.void.indexed_nodes.keys()),
            domain_tags=list(torus.void.domain_tags),
            created_at=torus.void.created_at,
            total_context_tokens=torus.void.total_context_tokens
        )
        self.memory_store.save_void(void_model)

        # Save nodes with content
        for node in torus.nodes_with_content():
            node_model = NodeModel(
                node_id=node.node_id,
                compressed_context=node.compressed_context,
                raw_context_hash=node.raw_context_hash,
                token_estimate=node.token_estimate,
                theta=node.theta,
                phi=node.phi,
                x=node.x,
                y=node.y,
                z=node.z,
                importance=node.importance.name,
                topics=list(node.topics),
                created_at=node.created_at,
                last_accessed=node.last_accessed,
                access_count=node.access_count,
                conversation_id=node.conversation_id
            )
            self.memory_store.save_node(node_model, torus.torus_id)

        # Save context loops
        for loop in torus.context_loops.values():
            loop_model = ContextLoopModel(
                loop_id=loop.loop_id,
                torus_id=torus.torus_id,
                center_anchor_id=loop.center_anchor_id,
                primary_topic=loop.primary_topic,
                all_topics=list(loop.all_topics),
                total_tokens=loop.total_tokens,
                conversation_id=loop.conversation_id,
                compression_ratio=loop.compression_ratio,
                compression_algorithm=loop.compression_algorithm,
                created_at=loop.created_at,
                last_modified=loop.last_modified
            )
            self.memory_store.save_loop(loop_model)

    async def _load_network(self, network_id: str) -> TorusNetwork:
        """Load a network from storage"""
        network_model = self.memory_store.get_network(network_id)
        if not network_model:
            raise ValueError(f"Network {network_id} not found")

        network = TorusNetwork(
            network_id=network_model.network_id,
            user_id=network_model.user_id
        )
        network.created_at = network_model.created_at
        network.last_modified = network_model.last_modified

        # Load tori
        tori_models = self.memory_store.get_tori_for_network(network_id)
        for torus_model in tori_models:
            torus = await self._load_torus(torus_model)
            network.add_torus(torus)

        # Restore void links
        for torus in network.tori.values():
            void_model = self.memory_store.get_void(torus.void.void_id)
            if void_model:
                for linked_id in void_model.linked_void_ids:
                    # Find torus with this void
                    for other_torus in network.tori.values():
                        if other_torus.void.void_id == linked_id:
                            torus.void.linked_voids[linked_id] = other_torus.void
                            break

        return network

    async def _load_torus(self, torus_model: TorusModel) -> ContextTorus:
        """Load a torus from storage"""
        try:
            domain = ContextDomain(torus_model.domain)
        except ValueError:
            domain = ContextDomain.GENERAL

        torus = ContextTorus(
            torus_id=torus_model.torus_id,
            domain=domain,
            domain_tags=set(torus_model.domain_tags),
            major_radius=torus_model.major_radius,
            minor_radius=torus_model.minor_radius,
            ring_divisions=torus_model.ring_divisions,
            tube_divisions=torus_model.tube_divisions
        )
        torus.created_at = torus_model.created_at
        torus.last_modified = torus_model.last_modified
        torus.total_tokens = torus_model.total_tokens

        # Load nodes with content
        node_models = self.memory_store.get_nodes_for_torus(torus_model.torus_id)
        for node_model in node_models:
            # Find matching node in torus grid
            for grid_node in torus.all_nodes():
                if (abs(grid_node.theta - node_model.theta) < 0.01 and
                    abs(grid_node.phi - node_model.phi) < 0.01):
                    grid_node.compressed_context = node_model.compressed_context
                    grid_node.raw_context_hash = node_model.raw_context_hash
                    grid_node.token_estimate = node_model.token_estimate
                    grid_node.topics = set(node_model.topics)
                    grid_node.access_count = node_model.access_count
                    grid_node.conversation_id = node_model.conversation_id
                    break

        # Load context loops
        loop_models = self.memory_store.get_loops_for_torus(torus_model.torus_id)
        for loop_model in loop_models:
            loop = ContextLoop(
                loop_id=loop_model.loop_id,
                center_anchor_id=loop_model.center_anchor_id,
                primary_topic=loop_model.primary_topic,
                all_topics=set(loop_model.all_topics),
                total_tokens=loop_model.total_tokens,
                conversation_id=loop_model.conversation_id,
                compression_ratio=loop_model.compression_ratio,
                compression_algorithm=loop_model.compression_algorithm
            )
            loop.created_at = loop_model.created_at
            loop.last_modified = loop_model.last_modified
            torus.context_loops[loop.loop_id] = loop

        return torus

    # ========================================================================
    # Query Operations
    # ========================================================================

    async def search_across_networks(
        self,
        query_topics: List[str],
        user_id: str = None
    ) -> List[Dict]:
        """Search for content across all networks"""
        results = []

        networks = self.memory_store.networks
        if user_id:
            networks = {
                k: v for k, v in networks.items()
                if v.get('user_id') == user_id
            }

        for network_id in networks:
            tori = self.memory_store.get_tori_for_network(network_id)
            for torus_model in tori:
                nodes = self.memory_store.get_nodes_for_torus(torus_model.torus_id)
                for node in nodes:
                    node_topics = set(node.topics)
                    if node_topics & set(query_topics):
                        results.append({
                            'network_id': network_id,
                            'torus_id': torus_model.torus_id,
                            'domain': torus_model.domain,
                            'node_id': node.node_id,
                            'content': node.compressed_context[:200],
                            'topics': node.topics,
                            'score': len(node_topics & set(query_topics))
                        })

        # Sort by score
        results.sort(key=lambda x: x['score'], reverse=True)
        return results

    async def get_network_stats(self, network_id: str) -> Dict:
        """Get statistics for a network"""
        network = self.memory_store.get_network(network_id)
        if not network:
            return {}

        tori = self.memory_store.get_tori_for_network(network_id)

        domain_breakdown = {}
        total_nodes_with_content = 0

        for torus in tori:
            domain = torus.domain
            if domain not in domain_breakdown:
                domain_breakdown[domain] = {'tori': 0, 'tokens': 0}
            domain_breakdown[domain]['tori'] += 1
            domain_breakdown[domain]['tokens'] += torus.total_tokens

            nodes = self.memory_store.get_nodes_for_torus(torus.torus_id)
            total_nodes_with_content += len([n for n in nodes if n.compressed_context])

        return {
            'network_id': network_id,
            'user_id': network.user_id,
            'total_tori': len(tori),
            'total_tokens': network.total_tokens,
            'nodes_with_content': total_nodes_with_content,
            'domain_breakdown': domain_breakdown
        }

    # ========================================================================
    # Maintenance Operations
    # ========================================================================

    async def compact_network(self, network_id: str):
        """
        Compact a network by removing low-importance content.

        This helps manage storage for long-running networks.
        """
        network = await self._load_network(network_id)

        # Remove nodes below importance threshold
        nodes_removed = 0
        for torus in network.tori.values():
            for node in torus.all_nodes():
                if (node.importance.value < 0.3 and
                    node.access_count < 2 and
                    node.compressed_context):
                    node.compressed_context = ""
                    node.topics.clear()
                    nodes_removed += 1

        await self.save_network(network)
        logger.info(f"Compacted network {network_id}, removed {nodes_removed} low-priority nodes")

        return {'nodes_removed': nodes_removed}

    async def export_network(self, network_id: str) -> str:
        """Export a network as JSON"""
        network = self.memory_store.get_network(network_id)
        if not network:
            raise ValueError(f"Network {network_id} not found")

        tori = self.memory_store.get_tori_for_network(network_id)
        tori_data = []
        for torus in tori:
            nodes = self.memory_store.get_nodes_for_torus(torus.torus_id)
            loops = self.memory_store.get_loops_for_torus(torus.torus_id)
            tori_data.append({
                'torus': torus.model_dump(),
                'nodes': [n.model_dump() for n in nodes],
                'loops': [l.model_dump() for l in loops]
            })

        return json.dumps({
            'network': network.model_dump(),
            'tori': tori_data
        }, default=str, indent=2)

    async def import_network(self, json_data: str, user_id: str) -> str:
        """Import a network from JSON"""
        data = json.loads(json_data)

        # Create new network with new ID
        network = TorusNetwork(user_id=user_id)

        # TODO: Full import logic
        # This would recreate all tori, nodes, loops, etc.

        await self.save_network(network)
        return network.network_id
