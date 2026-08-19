"""
TorusNetwork - The master network connecting multiple context tori.

This is the top-level structure that:
- Manages all user context tori organized by domain
- Enables O(1) cross-domain lookups via void links
- Provides parallel processing across tori
- Routes queries to relevant domains
- Orchestrates LLM context retrieval
"""

import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Any, Iterator, Callable, Tuple
from datetime import datetime
from collections import deque
import heapq

from .torus_node import TorusNode, VoidNode, NodeImportance
from .context_torus import ContextTorus, ContextDomain
from .context_loop import ContextLoop


@dataclass
class TorusNetwork:
    """
    A network of interconnected context tori for a single user.

    The network provides:
    1. O(1) domain lookup - Find tori by domain tags instantly
    2. O(1) indexed access - Jump to key nodes via void indices
    3. Bounded cross-torus search - Search with limited void jumps
    4. Parallel processing - Map-reduce across tori
    5. Semantic routing - Route queries to relevant domains

    This is the primary interface for LLM context queries.
    """

    network_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str = ""

    # All tori in the network
    tori: Dict[str, ContextTorus] = field(default_factory=dict)

    # Domain index for O(1) domain lookup (tag -> set of void nodes)
    domain_index: Dict[str, Set[VoidNode]] = field(default_factory=dict)

    # Global topic index (topic -> list of (torus_id, node_id))
    topic_index: Dict[str, List[Tuple[str, str]]] = field(default_factory=dict)

    # Chronological index (for date-based queries)
    chronological_index: List[Tuple[datetime, str, str]] = field(default_factory=list)

    # Metadata
    created_at: datetime = field(default_factory=datetime.utcnow)
    last_modified: datetime = field(default_factory=datetime.utcnow)
    total_tori: int = 0
    total_tokens: int = 0

    def add_torus(self, torus: ContextTorus) -> None:
        """Add a torus to the network and index it"""
        self.tori[torus.torus_id] = torus
        torus.user_id = self.user_id

        # Index by domain tags
        for tag in torus.domain_tags:
            if tag not in self.domain_index:
                self.domain_index[tag] = set()
            self.domain_index[tag].add(torus.void)

        # Add domain enum as tag too
        domain_tag = torus.domain.value
        if domain_tag not in self.domain_index:
            self.domain_index[domain_tag] = set()
        self.domain_index[domain_tag].add(torus.void)

        self.total_tori += 1
        self.total_tokens += torus.total_tokens
        self.last_modified = datetime.utcnow()

    def remove_torus(self, torus_id: str) -> Optional[ContextTorus]:
        """Remove a torus from the network"""
        torus = self.tori.pop(torus_id, None)
        if torus:
            # Remove from domain index
            for tag in torus.domain_tags:
                if tag in self.domain_index:
                    self.domain_index[tag].discard(torus.void)
            self.domain_index.get(torus.domain.value, set()).discard(torus.void)

            # Unlink from other tori
            for other_void in list(torus.void.linked_voids.values()):
                torus.void.unlink_from(other_void)

            self.total_tori -= 1
            self.total_tokens -= torus.total_tokens

        return torus

    def get_or_create_torus(self, domain: ContextDomain,
                           domain_tags: Set[str] = None) -> ContextTorus:
        """Get existing torus for domain or create new one"""
        # Check if we have a torus for this domain
        existing = self.find_by_domain(domain.value)
        if existing:
            return existing[0]

        # Create new torus
        torus = ContextTorus(
            domain=domain,
            domain_tags=domain_tags or {domain.value},
            user_id=self.user_id
        )
        self.add_torus(torus)
        return torus

    def link_tori(self, torus_id_a: str, torus_id_b: str,
                  relationship: str = "related") -> bool:
        """Link two tori through their voids"""
        if torus_id_a not in self.tori or torus_id_b not in self.tori:
            return False

        self.tori[torus_id_a].void.link_to(
            self.tori[torus_id_b].void,
            relationship
        )
        return True

    def auto_link_by_topics(self, min_shared_topics: int = 2) -> int:
        """Automatically link tori that share topics"""
        links_created = 0
        tori_list = list(self.tori.values())

        for i, torus_a in enumerate(tori_list):
            topics_a = set()
            for node in torus_a.nodes_with_content():
                topics_a.update(node.topics)

            for torus_b in tori_list[i + 1:]:
                topics_b = set()
                for node in torus_b.nodes_with_content():
                    topics_b.update(node.topics)

                shared = topics_a & topics_b
                if len(shared) >= min_shared_topics:
                    if torus_b.void.void_id not in torus_a.void.linked_voids:
                        torus_a.void.link_to(torus_b.void, f"shared:{','.join(list(shared)[:3])}")
                        links_created += 1

        return links_created

    def find_by_domain(self, tag: str) -> List[ContextTorus]:
        """O(1) lookup of all tori with a domain tag"""
        if tag not in self.domain_index:
            return []
        return [void.parent_torus_id and self.tori.get(void.parent_torus_id)
                for void in self.domain_index[tag]
                if void.parent_torus_id in self.tori]

    def find_by_topic(self, topic: str) -> List[Tuple[ContextTorus, TorusNode]]:
        """Find all tori and nodes containing a topic"""
        results = []
        for torus in self.tori.values():
            for node in torus.search_by_topic(topic):
                results.append((torus, node))
        return results

    def cross_torus_search(self,
                          start_torus_id: str,
                          predicate: Callable[[TorusNode], bool],
                          max_void_jumps: int = 3) -> List[TorusNode]:
        """
        Search across linked tori with bounded void jumps.

        This is where the algorithmic advantage shows:
        - We don't search ALL data
        - We search local torus, then jump to related via voids
        - max_void_jumps bounds the search space
        """
        if start_torus_id not in self.tori:
            return []

        results = []
        visited_voids = set()

        def search_torus(torus: ContextTorus, jumps_remaining: int):
            if torus.void.void_id in visited_voids:
                return
            visited_voids.add(torus.void.void_id)

            # Search this torus
            for node in torus.all_nodes():
                if predicate(node):
                    results.append(node)

            # Jump to linked tori through the void
            if jumps_remaining > 0:
                for linked_void in torus.void.linked_voids.values():
                    if linked_void.parent_torus_id in self.tori:
                        linked_torus = self.tori[linked_void.parent_torus_id]
                        search_torus(linked_torus, jumps_remaining - 1)

        search_torus(self.tori[start_torus_id], max_void_jumps)
        return results

    def semantic_search(self,
                       query_topics: Set[str],
                       max_results: int = 20,
                       max_void_jumps: int = 2) -> List[Tuple[TorusNode, float]]:
        """
        Search across network with topic-based relevance scoring.

        Returns nodes with relevance scores.
        """
        # Find starting tori that match query topics
        starting_tori = set()
        for topic in query_topics:
            for torus in self.find_by_domain(topic):
                if torus:
                    starting_tori.add(torus.torus_id)

        if not starting_tori:
            # Fall back to searching all tori
            starting_tori = set(self.tori.keys())

        # Collect scored results
        scored_results = []
        visited_voids = set()

        def score_node(node: TorusNode) -> float:
            if not node.topics:
                return 0.0
            overlap = len(node.topics & query_topics)
            topic_score = overlap / len(query_topics) if query_topics else 0
            importance_score = node.importance.value
            recency_score = 1.0 / (1 + (datetime.utcnow() - node.last_accessed).days)
            return (topic_score * 0.5) + (importance_score * 0.3) + (recency_score * 0.2)

        def search_torus(torus: ContextTorus, jumps_remaining: int, depth_penalty: float = 1.0):
            if torus.void.void_id in visited_voids:
                return
            visited_voids.add(torus.void.void_id)

            for node in torus.nodes_with_content():
                score = score_node(node) * depth_penalty
                if score > 0:
                    scored_results.append((node, score))

            if jumps_remaining > 0:
                for linked_void in torus.void.linked_voids.values():
                    if linked_void.parent_torus_id in self.tori:
                        linked_torus = self.tori[linked_void.parent_torus_id]
                        search_torus(linked_torus, jumps_remaining - 1, depth_penalty * 0.8)

        for torus_id in starting_tori:
            search_torus(self.tori[torus_id], max_void_jumps)

        # Sort by score and limit results
        scored_results.sort(key=lambda x: x[1], reverse=True)
        return scored_results[:max_results]

    def get_context_for_llm(self,
                           query_topics: Set[str] = None,
                           domains: List[ContextDomain] = None,
                           max_tokens: int = 8000,
                           min_importance: NodeImportance = None) -> str:
        """
        Generate comprehensive LLM-readable context from the network.

        This is the main interface for LLM context retrieval.
        """
        context_parts = []
        current_tokens = 0

        # Header
        header = f"[CONTEXT_NETWORK:{self.network_id[:8]}|user={self.user_id}]\n"
        context_parts.append(header)

        # Determine which tori to query
        target_tori = []
        if domains:
            for domain in domains:
                target_tori.extend(self.find_by_domain(domain.value))
        elif query_topics:
            for topic in query_topics:
                target_tori.extend(self.find_by_domain(topic))
        else:
            target_tori = list(self.tori.values())

        # Remove duplicates while preserving order
        seen = set()
        unique_tori = []
        for t in target_tori:
            if t and t.torus_id not in seen:
                seen.add(t.torus_id)
                unique_tori.append(t)

        # Allocate tokens across tori
        tokens_per_torus = max_tokens // max(len(unique_tori), 1)

        for torus in unique_tori:
            if current_tokens >= max_tokens:
                break

            remaining_tokens = max_tokens - current_tokens
            torus_budget = min(tokens_per_torus, remaining_tokens)

            torus_context = torus.get_context_for_llm(
                max_tokens=torus_budget,
                topics=query_topics,
                min_importance=min_importance
            )

            if torus_context:
                context_parts.append(f"\n--- {torus.domain.value.upper()} ---")
                context_parts.append(torus_context)
                current_tokens += torus.total_tokens  # Rough estimate

        # Network summary
        summary = f"\n[NETWORK_SUMMARY: {self.total_tori} domains, {self.total_tokens} total tokens]"
        context_parts.append(summary)

        return "\n".join(context_parts)

    def parallel_map_reduce(self,
                           map_fn: Callable[[ContextTorus], Any],
                           reduce_fn: Callable[[List[Any]], Any]) -> Any:
        """
        Process all tori in parallel (conceptually).

        In production, this would use multiprocessing/threading.
        Each torus is independent, making this embarrassingly parallel.
        """
        # Map phase
        mapped_results = [map_fn(torus) for torus in self.tori.values()]

        # Reduce phase
        return reduce_fn(mapped_results)

    def shortest_path_between_nodes(self,
                                   start_node: TorusNode,
                                   end_node: TorusNode) -> Optional[List]:
        """
        Find shortest path between two nodes, potentially across tori.

        Uses BFS with void jumps as weighted edges.
        """
        # Find containing tori
        start_torus = None
        end_torus = None

        for torus in self.tori.values():
            for node in torus.all_nodes():
                if node.node_id == start_node.node_id:
                    start_torus = torus
                if node.node_id == end_node.node_id:
                    end_torus = torus

        if not start_torus or not end_torus:
            return None

        # Same torus - local BFS
        if start_torus.torus_id == end_torus.torus_id:
            return self._local_bfs(start_node, end_node)

        # Different tori - find void path first
        void_path = self._void_bfs(start_torus.void, end_torus.void)
        if not void_path:
            return None

        # Construct path through voids
        path = [start_node]
        for void in void_path:
            path.append(f"VOID_JUMP:{void.void_id[:8]}")
        path.append(end_node)

        return path

    def _local_bfs(self, start: TorusNode, end: TorusNode) -> Optional[List[TorusNode]]:
        """BFS within a single torus"""
        queue = deque([(start, [start])])
        visited = {start.node_id}

        while queue:
            current, path = queue.popleft()
            for neighbor in current.get_all_neighbors():
                if neighbor.node_id not in visited:
                    new_path = path + [neighbor]
                    if neighbor.node_id == end.node_id:
                        return new_path
                    visited.add(neighbor.node_id)
                    queue.append((neighbor, new_path))

        return None

    def _void_bfs(self, start_void: VoidNode, end_void: VoidNode) -> Optional[List[VoidNode]]:
        """BFS through void network"""
        if start_void.void_id == end_void.void_id:
            return [start_void]

        queue = deque([(start_void, [start_void])])
        visited = {start_void.void_id}

        while queue:
            current, path = queue.popleft()
            for linked in current.linked_voids.values():
                if linked.void_id not in visited:
                    new_path = path + [linked]
                    if linked.void_id == end_void.void_id:
                        return new_path
                    visited.add(linked.void_id)
                    queue.append((linked, new_path))

        return None

    def get_network_stats(self) -> Dict[str, Any]:
        """Get comprehensive network statistics"""
        domain_stats = {}
        for domain in ContextDomain:
            tori = self.find_by_domain(domain.value)
            if tori:
                domain_stats[domain.value] = {
                    'tori_count': len(tori),
                    'total_tokens': sum(t.total_tokens for t in tori if t)
                }

        return {
            'network_id': self.network_id,
            'user_id': self.user_id,
            'total_tori': self.total_tori,
            'total_tokens': self.total_tokens,
            'domain_breakdown': domain_stats,
            'total_void_links': sum(
                len(t.void.linked_voids) for t in self.tori.values()
            ) // 2,  # Divide by 2 since links are bidirectional
            'created_at': self.created_at.isoformat(),
            'last_modified': self.last_modified.isoformat()
        }

    def to_visualization_data(self) -> Dict[str, Any]:
        """Export complete network for frontend visualization"""
        tori_data = [torus.to_visualization_data() for torus in self.tori.values()]

        # Inter-torus connections (void links)
        void_links = []
        seen = set()
        for torus in self.tori.values():
            for linked_void in torus.void.linked_voids.values():
                link_key = tuple(sorted([torus.void.void_id, linked_void.void_id]))
                if link_key not in seen:
                    void_links.append({
                        'source': torus.torus_id,
                        'target': linked_void.parent_torus_id,
                        'sourceVoid': torus.void.void_id,
                        'targetVoid': linked_void.void_id
                    })
                    seen.add(link_key)

        return {
            'network_id': self.network_id,
            'user_id': self.user_id,
            'tori': tori_data,
            'voidLinks': void_links,
            'stats': self.get_network_stats()
        }

    def to_dict(self) -> Dict[str, Any]:
        """Serialize for storage"""
        return {
            'network_id': self.network_id,
            'user_id': self.user_id,
            'tori': {k: v.to_dict() for k, v in self.tori.items()},
            'created_at': self.created_at.isoformat(),
            'last_modified': self.last_modified.isoformat(),
            'total_tori': self.total_tori,
            'total_tokens': self.total_tokens
        }
