# CLAUDE.md - ContextTorus Project Guide

## Project Overview

**ContextTorus** is a system for organizing, compressing, and retrieving LLM conversation context using toroidal (doughnut-shaped) data structures. The goal is to solve a fundamental limitation of current LLM chatbots: they can only "see" a single conversation at a time and have no persistent memory of their relationship with a user across sessions.

### The Problem We're Solving

When you talk to an LLM today:
- Each conversation is isolated - the LLM has no memory of past sessions
- Context windows are limited (even large ones fill up)
- There's no way to search or organize your conversation history meaningfully
- The LLM cannot "know" you as a person across topics and time

### The Solution

ContextTorus creates a **persistent, searchable, interconnected network of compressed context** that:
- Stores all conversations organized by life domain (health, work, social, technical, etc.)
- Compresses context efficiently while remaining LLM-readable
- Links related contexts across domains for cross-referential understanding
- Provides tools for the LLM to query, store, and analyze this context
- Visualizes the entire context network in an interactive 3D interface

---

## Why Toroidal Data Structures?

### Plain Language Explanation

Imagine your conversation history as a piece of paper. Traditional storage is like writing on that paper linearly - when you reach the edge, you're done. Old conversations fall off the edge and are lost.

A **torus** (doughnut shape) has no edges. If you walk along the surface in any direction, you eventually return to where you started without ever hitting a boundary. This property is powerful for context:

1. **No context gets "pushed off the edge"** - Everything remains accessible
2. **Everything is equidistant from everything else** - No "old" vs "new" bias
3. **Natural clustering** - Related content stays spatially close
4. **The hole in the center is a feature** - It becomes a routing hub

The "hole" in the torus (the **void**) doesn't hold context - instead, it acts as a **hyperlink junction** that can instantly connect to other tori (other domains). This gives us O(1) cross-domain access.

### Technical Explanation

#### Toroidal Topology Advantages

A torus is defined parametrically as:
```
x = (R + r·cos(θ)) · cos(φ)
y = (R + r·cos(θ)) · sin(φ)
z = r·sin(θ)
```

Where:
- `R` = major radius (center of torus to center of tube)
- `r` = minor radius (radius of the tube)
- `θ` = angle around the tube (0 to 2π)
- `φ` = angle around the ring (0 to 2π)

**Key properties:**

1. **No Boundary Effects**: Unlike arrays or linear structures, traversal in any direction wraps around. Index calculations use modulo arithmetic:
   ```python
   next_ring = (current_ring + 1) % ring_divisions
   next_tube = (current_tube + 1) % tube_divisions
   ```

2. **Uniform Accessibility**: Every node is topologically equivalent. There's no "center" on the surface - every point can reach every other point with the same maximum path length.

3. **Spatial Locality**: Nodes close in parametric space (θ, φ) are close in 3D space. Related contexts naturally cluster.

4. **Cache-Friendly Traversal**: The 2D grid structure maps well to memory layouts. Traversing a "ring" or "tube" accesses contiguous memory.

#### The Void Node Innovation

The center of the torus (the hole) is not part of the surface - no nodes exist there. We exploit this by creating a **VoidNode** that:

- Has a fixed position (doesn't participate in wrap-around)
- Can link to other VoidNodes in other tori
- Indexes high-value nodes for O(1) access
- Acts as a semantic routing point

**Algorithmic Complexity Comparison:**

| Operation | Linear Array | Graph | Torus Network |
|-----------|-------------|-------|---------------|
| Find in domain | O(n) | O(V+E) | O(n_torus) |
| Cross-domain lookup | O(n_total) | O(V+E) | O(1) via void |
| Bounded search | O(n) | O(V+E) | O(k × n_torus) where k = void jumps |
| Parallel processing | Complex partitioning | Difficult | Natural per-torus |

---

## Architecture

### High-Level Structure

```
┌─────────────────────────────────────────────────────────────────┐
│                         USER INTERFACE                          │
│                    (React + Three.js 3D View)                   │
└─────────────────────────────┬───────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────┐
│                         FastAPI Backend                         │
│                   /api/context, /api/tools, etc.                │
└─────────────────────────────┬───────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────┐
│                        LLM Integration                          │
│              Tools: query, search, store, link, analyze         │
└─────────────────────────────┬───────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────┐
│                      Torus Network Layer                        │
│                                                                 │
│   ┌─────────┐    ┌─────────┐    ┌─────────┐    ┌─────────┐     │
│   │ HEALTH  │◄──►│  WORK   │◄──►│TECHNICAL│◄──►│ SOCIAL  │     │
│   │  TORUS  │    │  TORUS  │    │  TORUS  │    │  TORUS  │     │
│   │  [void] │    │  [void] │    │  [void] │    │  [void] │     │
│   └─────────┘    └─────────┘    └─────────┘    └─────────┘     │
│                                                                 │
└─────────────────────────────┬───────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────┐
│                    Compression Layer                            │
│           Token Estimation → Semantic Chunking → Compress       │
└─────────────────────────────┬───────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────┐
│                        Storage Layer                            │
│                   JSON/SQLite → PostgreSQL                      │
└─────────────────────────────────────────────────────────────────┘
```

### Data Flow

1. **Conversation Input** → Raw conversation text
2. **Semantic Chunking** → Break into meaningful chunks (statements, questions, code, etc.)
3. **Compression** → Reduce to LLM-readable compressed format
4. **Loop Creation** → Form circular ContextLoop from compressed edges
5. **Torus Placement** → Map loop onto appropriate domain torus
6. **Void Indexing** → Index important nodes in void for fast access
7. **Cross-Linking** → Detect topic overlaps, create void-to-void links

---

## Core Data Structures

### ContextEdge

The atomic unit of context. Represents a single piece of information.

```python
@dataclass
class ContextEdge:
    edge_id: str
    compressed_content: str      # LLM-readable compressed text
    original_hash: str           # For deduplication
    token_count: int
    position_index: float        # 0.0 to 1.0, position in loop
    edge_type: EdgeType          # STATEMENT, QUESTION, ANSWER, etc.
    topics: Set[str]
    importance_weight: float     # 0.0 to 1.0

    # Circular connections (set by ContextLoop)
    next_edge: Optional[ContextEdge]
    prev_edge: Optional[ContextEdge]

    # Cross-loop references (for overlapping contexts)
    cross_references: Dict[str, ContextEdge]
```

### ContextLoop

A circular structure containing edges. No first/last - truly circular.

**Why circular?** In a loop, everything stays relevant at all points. There's no "beginning" that might seem more important than the "end". Importance is evenly distributed by `position_index`.

```python
@dataclass
class ContextLoop:
    loop_id: str
    edges: List[ContextEdge]           # Circular linked list
    center_anchor_id: str              # Stable ID for chaining
    chained_loops: Dict[str, ContextLoop]  # Links to other loops
    primary_topic: str
    all_topics: Set[str]
    total_tokens: int
    compression_ratio: float
```

The **center_anchor** is the key innovation - it's a conceptual "center" of the loop that doesn't participate in the circular flow but can link to other loops' centers. This creates a chain network.

### TorusNode

A point on the torus surface that can hold compressed context.

```python
@dataclass
class TorusNode:
    node_id: str
    compressed_context: str
    token_estimate: int

    # Position in parametric space
    theta: float  # 0 to 2π, around tube
    phi: float    # 0 to 2π, around ring

    # 3D Cartesian (for visualization)
    x: float
    y: float
    z: float

    # Mesh connections (8 neighbors)
    references: Dict[str, TorusNode]  # ring_next, ring_prev, tube_next, tube_prev, diagonals

    # Metadata
    importance: NodeImportance
    topics: Set[str]
    access_count: int
```

### VoidNode

The junction point at the torus center. Never holds context, only links.

```python
@dataclass
class VoidNode:
    void_id: str
    parent_torus_id: str

    # Cross-torus links (O(1) domain jumping)
    linked_voids: Dict[str, VoidNode]

    # O(1) access to important nodes
    indexed_nodes: Dict[str, TorusNode]

    # Semantic tags for routing
    domain_tags: Set[str]
```

### ContextTorus

A complete 3D torus containing nodes organized by domain.

```python
@dataclass
class ContextTorus:
    torus_id: str
    domain: ContextDomain  # HEALTH, WORK, SOCIAL, etc.

    # Geometry
    major_radius: float = 5.0
    minor_radius: float = 2.0
    ring_divisions: int = 12
    tube_divisions: int = 8

    # The node grid [ring][tube]
    nodes: List[List[TorusNode]]

    # The void center
    void: VoidNode

    # Context loops stored here
    context_loops: Dict[str, ContextLoop]
```

### TorusNetwork

The master network containing all user tori.

```python
@dataclass
class TorusNetwork:
    network_id: str
    user_id: str

    tori: Dict[str, ContextTorus]

    # O(1) domain lookup
    domain_index: Dict[str, Set[VoidNode]]

    # Global topic index
    topic_index: Dict[str, List[Tuple[str, str]]]  # topic -> [(torus_id, node_id)]
```

---

## Compression System

### Why Compression Matters

An LLM's context window is limited. Even with 100k+ tokens, storing years of conversations raw is impossible. We need:

1. **Significant reduction** (70-95% smaller)
2. **LLM readability** (the compressed text must still make sense to an LLM)
3. **Lossless for key information** (facts, preferences, decisions preserved)
4. **Reversible** (can be expanded back to meaningful context)

### Compression Levels

| Level | Reduction | Strategy | Use Case |
|-------|-----------|----------|----------|
| MINIMAL | ~50% | Remove filler words, keep structure | Recent important conversations |
| MODERATE | ~70% | Extract key points, preserve Q&A | Standard storage |
| AGGRESSIVE | ~85% | Summarize, restructure | Older conversations |
| EXTREME | ~95% | Structured facts only | Bulk archival |

### Compression Format

**MODERATE level output:**
```
[CTX|L2|T:2024-01-15|TOPICS:python,debugging]
[S] User experienced IndexError in data processing script
[Q] How to handle empty lists in pandas operations?
[A] Use .empty check or try-except with specific handling
[I] User prefers explicit error handling over silent failures
[TOPICS:python,pandas,debugging]
```

**EXTREME level output:**
```
FACTS:[IndexError in data script;prefers explicit errors;uses pandas]
QUES:[handle empty lists pandas]
INST:[explicit error handling]
TOPICS:[python,pandas,debugging]
ENTS:[pandas,IndexError]
```

### Decompression Hint

When context is retrieved, the LLM receives a "hint" explaining the format:
```
Aggressively compressed context. Format:
- Q:...→A:... = Question and answer pair
- •... = Key statement
- →... = Instruction
- [TOPICS:...] = Main themes
Expand mentally from these key points.
```

---

## LLM Tools

The system provides tools that an LLM can invoke to interact with the context network:

### query_context
```python
# Retrieve context by topics and domains
query_context(
    topics=["python", "career"],
    domains=["work", "technical"],
    max_tokens=4000,
    min_importance="MEDIUM"
)
```

### search_context
```python
# Semantic search for specific information
search_context(
    query="that bug I fixed last month",
    max_results=10
)
```

### store_memory
```python
# Save new context to the network
store_memory(
    content="User prefers dark mode in all applications",
    domain="personal",
    topics=["preferences", "ui"],
    importance="HIGH"
)
```

### link_contexts
```python
# Create cross-domain connections
link_contexts(
    source_domain="work",
    target_domain="health",
    relationship="stress_related"
)
```

### analyze_context
```python
# Analyze patterns
analyze_context(
    analysis_type="topics",  # or "domains", "timeline", "summary"
    domain="work"
)
```

---

## Frontend Visualization

### 3D Torus Rendering

Using Three.js via react-three-fiber:

- Each torus rendered with wireframe showing topology
- Nodes as spheres, sized by importance, colored by domain
- Void centers as rotating octahedrons
- Curved dashed lines for void-to-void links
- Interactive: click nodes, hover for details, orbit/zoom/pan

### Domain Colors
```javascript
const DOMAIN_COLORS = {
  health: '#22c55e',      // Green
  work: '#3b82f6',        // Blue
  social: '#f59e0b',      // Amber
  technical: '#8b5cf6',   // Purple
  creative: '#ec4899',    // Pink
  learning: '#06b6d4',    // Cyan
  finance: '#84cc16',     // Lime
  personal: '#f97316',    // Orange
  planning: '#14b8a6',    // Teal
  entertainment: '#a855f7', // Violet
  travel: '#0ea5e9',      // Sky
  general: '#6b7280'      // Gray
};
```

---

## Project Structure

```
ContextTorus/
├── backend/
│   ├── core/                    # Core data structures
│   │   ├── __init__.py
│   │   ├── torus_node.py        # TorusNode, VoidNode
│   │   ├── context_loop.py      # ContextLoop, ContextEdge, ContextLoopBuilder
│   │   ├── context_torus.py     # ContextTorus (3D torus with nodes)
│   │   └── torus_network.py     # TorusNetwork (multi-torus manager)
│   │
│   ├── compression/             # Compression algorithms
│   │   ├── __init__.py
│   │   ├── token_estimator.py   # Estimate tokens without tokenizer
│   │   ├── semantic_chunker.py  # Break text into semantic chunks
│   │   └── compressor.py        # Main compression logic
│   │
│   ├── llm/                     # LLM integration
│   │   ├── __init__.py
│   │   ├── tools.py             # LLM-callable tools (query, store, etc.)
│   │   └── llm_interface.py     # Provider abstraction (Claude, OpenAI, local)
│   │
│   ├── api/                     # FastAPI web API
│   │   ├── __init__.py
│   │   ├── main.py              # App entry, middleware, lifespan
│   │   ├── routes.py            # All API endpoints
│   │   └── dependencies.py      # Dependency injection
│   │
│   ├── storage/                 # Persistence layer
│   │   ├── __init__.py
│   │   ├── models.py            # Pydantic/SQLAlchemy models
│   │   └── network_store.py     # Save/load networks
│   │
│   ├── requirements.txt
│   └── run.py                   # Server entry point
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── TorusVisualization.tsx  # 3D rendering
│   │   │   ├── Sidebar.tsx             # Domain list, actions
│   │   │   ├── SearchPanel.tsx         # Search interface
│   │   │   └── NodeTooltip.tsx         # Node details popup
│   │   ├── hooks/
│   │   │   └── useNetworkStore.ts      # Zustand state management
│   │   ├── services/                   # API client (future)
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   └── index.css
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   └── tsconfig.json
│
├── README.md
└── CLAUDE.md                    # This file
```

---

## Development Commands

### Backend

```bash
cd backend

# Setup
python -m venv venv
venv\Scripts\activate  # Windows
source venv/bin/activate  # Unix

pip install -r requirements.txt

# Run
python run.py
# API at http://localhost:8000
# Docs at http://localhost:8000/docs
```

### Frontend

```bash
cd frontend

npm install
npm run dev
# UI at http://localhost:3000

npm run build  # Production build
```

---

## Key Design Decisions

### Why Not a Graph Database?

Graphs are flexible but:
- No natural partitioning (harder to parallelize)
- No spatial locality guarantees
- Cross-domain queries traverse entire graph
- Complex to visualize meaningfully

Tori provide:
- Natural domain-based partitioning
- Guaranteed spatial locality within domain
- O(1) cross-domain via void links
- Intuitive 3D visualization

### Why Circular Loops?

Linear storage implies ordering. The "first" item seems older/less relevant. Circular loops:
- No beginning or end
- Equal importance potential at all positions
- Natural for context that should all be "present"
- Center anchor enables chaining without breaking the loop

### Why Separate Void Nodes?

The void could have been virtual, but making it explicit enables:
- O(1) indexing of high-value nodes
- Semantic tagging per domain
- Clear visualization of cross-domain links
- Easy extension (void could hold domain-level summaries)

---

## Future Enhancements

### Near-term
- [ ] Vector embeddings for true semantic search
- [ ] Automatic topic extraction via LLM
- [ ] Timeline view in addition to 3D
- [ ] Conversation import (ChatGPT, Claude exports)

### Medium-term
- [ ] GPU acceleration for torus operations
- [ ] Real-time sync across devices
- [ ] Multi-user networks with privacy controls
- [ ] LLM-assisted context merging

### Long-term
- [ ] Distributed torus network (each torus on different node)
- [ ] Federated learning across user networks (privacy-preserving)
- [ ] Integration with other memory systems (Notion, Obsidian)
- [ ] Mobile apps with offline context

---

## Technical Notes for Claude

### When Working on This Codebase

1. **Core module changes** - Test with both small (few nodes) and large (hundreds of nodes) tori
2. **Compression changes** - Verify LLM can still parse the output meaningfully
3. **API changes** - Update both routes.py and the frontend useNetworkStore.ts
4. **Visualization changes** - Test with mock data first (generated in useNetworkStore.ts)

### Common Patterns

**Creating a torus and adding content:**
```python
from core.torus_network import TorusNetwork
from core.context_torus import ContextTorus, ContextDomain
from core.context_loop import ContextLoop, ContextEdge
from compression.compressor import ContextCompressor

network = TorusNetwork(user_id="user123")
torus = network.get_or_create_torus(ContextDomain.WORK)

compressor = ContextCompressor()
result = compressor.compress("Your conversation text here")

loop = ContextLoop(primary_topic="project_discussion")
edge = ContextEdge(
    compressed_content=result.compressed_text,
    token_count=result.compressed_tokens,
    topics={"work", "project"}
)
loop.add_edge(edge)

torus.place_context_loop(loop)
```

**Querying across domains:**
```python
# Via tools
from llm.tools import ToolRegistry

registry = ToolRegistry(network)
result = registry.execute(
    'query_context',
    topics=['python', 'debugging'],
    domains=['work', 'technical'],
    max_tokens=4000
)
```

### Performance Considerations

- Torus node count = ring_divisions × tube_divisions (default 96)
- Keep compression at MODERATE for active context, AGGRESSIVE for archival
- Void links should be bidirectional (automatically handled)
- Token estimates are approximations - actual may vary by ~15%

---

## Contact & Contribution

This is an experimental project exploring novel data structures for LLM context management. The core hypothesis is that toroidal topology provides advantages over linear or graph-based storage for this specific use case.

The code is structured to be extensible. New compression strategies, LLM tools, and visualization modes can be added without modifying core data structures.
