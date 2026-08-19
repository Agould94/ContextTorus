# Context Torus

A toroidal data structure for organizing LLM conversation context across time and domains — and an orchestration substrate for massively parallel agents. See `VISION.md` for the current framing and `MVP.md` for the build plan.

## Live Demo (portfolio-ready)

The frontend is a fully client-side demo: real graph routing (the L0 bit-state tier) runs in the browser — no backend, no API keys.

```bash
cd frontend
npm install
npm run dev        # local: http://localhost:3000
npm run build      # static site in frontend/dist — host anywhere (Netlify, Vercel, GitHub Pages, or an <iframe> on a portfolio site)
```

Type a question into the query bar (or click an example) and watch the flash propagate: Caller → zero point → void links → agent stations → synthesis, with a full knowledge trace in the right panel.

To personalize the demo mind, edit `frontend/src/demo/demoNetwork.ts` — every station is plain data.

## Overview

Context Torus creates a 3D toroidal network to store, organize, and retrieve LLM conversation history. Unlike traditional linear conversation storage, the torus topology provides:

- **No edges**: Context flows continuously without boundary effects
- **Cross-domain linking**: O(1) jumps between context domains via void nodes
- **Spatial organization**: Related contexts cluster together
- **Compression**: Efficient LLM-readable compressed storage
- **Visual interface**: 3D searchable visualization of your context history

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     CONTEXT TORUS NETWORK                       │
│                                                                 │
│    ┌──────────┐         ┌──────────┐         ┌──────────┐      │
│    │  HEALTH  │◄───────►│   WORK   │◄───────►│TECHNICAL │      │
│    │  TORUS   │  void   │  TORUS   │  void   │  TORUS   │      │
│    │   ◉◉◉    │  link   │   ◉◉◉    │  link   │   ◉◉◉    │      │
│    └────┬─────┘         └────┬─────┘         └────┬─────┘      │
│         │                    │                    │            │
│         └────────────────────┼────────────────────┘            │
│                              │                                 │
│    ┌──────────┐         ┌────┴─────┐         ┌──────────┐      │
│    │  SOCIAL  │◄───────►│ PERSONAL │◄───────►│ CREATIVE │      │
│    │  TORUS   │         │  TORUS   │         │  TORUS   │      │
│    │   ◉◉◉    │         │   ◉◉◉    │         │   ◉◉◉    │      │
│    └──────────┘         └──────────┘         └──────────┘      │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Key Concepts

### Torus (Doughnut Shape)
Each domain (health, work, social, etc.) is a 3D torus. Context nodes are placed on the torus surface. Opposite edges connect, meaning:
- There's no "start" or "end" to the context
- Traversal can go infinitely in any direction
- Every node is equidistant from the "edge" (because there is none)

### Void (Center Hole)
The hole in the center of each torus is the **Void Node**. It:
- Never participates in circular context flow
- Links to other torus voids (O(1) cross-domain jumps)
- Indexes high-importance nodes for fast access
- Acts as a routing point between domains

### Context Loops
Conversations are compressed into loops that map onto the torus surface:
- Each loop is circular (no first/last edge)
- Importance is evenly distributed
- Loops can chain together via their center anchors

### Compression
Context is compressed using multiple strategies:
- **Extractive**: Keep important parts, remove filler
- **Abstractive**: Summarize and restructure
- **Structured**: JSON-like format for maximum compression

## Project Structure

```
ContextTorus/
├── backend/
│   ├── core/                 # Core data structures
│   │   ├── torus_node.py     # TorusNode, VoidNode
│   │   ├── context_loop.py   # ContextLoop, ContextEdge
│   │   ├── context_torus.py  # ContextTorus (3D torus)
│   │   └── torus_network.py  # TorusNetwork (multi-torus)
│   ├── compression/          # Compression algorithms
│   │   ├── compressor.py     # Main compression logic
│   │   ├── token_estimator.py
│   │   └── semantic_chunker.py
│   ├── llm/                  # LLM integration
│   │   ├── tools.py          # LLM-callable tools
│   │   └── llm_interface.py  # LLM provider abstraction
│   ├── api/                  # FastAPI endpoints
│   │   ├── main.py
│   │   ├── routes.py
│   │   └── dependencies.py
│   ├── storage/              # Persistence
│   │   ├── models.py
│   │   └── network_store.py
│   ├── requirements.txt
│   └── run.py
├── frontend/
│   ├── src/
│   │   ├── components/       # React components
│   │   │   ├── TorusVisualization.tsx  # 3D torus rendering
│   │   │   ├── Sidebar.tsx
│   │   │   ├── SearchPanel.tsx
│   │   │   └── NodeTooltip.tsx
│   │   ├── hooks/
│   │   │   └── useNetworkStore.ts  # Zustand state
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
└── README.md
```

## Getting Started

### Backend

```bash
cd backend

# Create virtual environment
python -m venv venv
source venv/bin/activate  # or `venv\Scripts\activate` on Windows

# Install dependencies
pip install -r requirements.txt

# Run the API server
python run.py
```

The API will be available at http://localhost:8000

API Documentation: http://localhost:8000/docs

### Frontend

```bash
cd frontend

# Install dependencies
npm install

# Run development server
npm run dev
```

The UI will be available at http://localhost:3000

## API Endpoints

### Network
- `GET /api/network` - Get network overview
- `GET /api/network/visualization` - Get 3D visualization data

### Tori
- `GET /api/tori` - List all tori
- `POST /api/tori` - Create new torus
- `POST /api/tori/link` - Link two tori via voids

### Context
- `POST /api/context/store` - Store new context
- `POST /api/context/store-conversation` - Store conversation
- `POST /api/context/query` - Query context
- `POST /api/context/search` - Search context

### LLM Tools
- `GET /api/tools` - List available tools
- `POST /api/tools/execute` - Execute a tool

## LLM Tools

The system provides tools for LLMs to interact with the context network:

1. **query_context**: Retrieve relevant context by topics/domains
2. **search_context**: Search for specific information
3. **store_memory**: Save new context
4. **link_contexts**: Create links between domains
5. **analyze_context**: Analyze patterns in the network

## Domains

Context is organized into predefined domains:

- **Health**: Physical/mental health, medical
- **Work**: Career, job, professional
- **Social**: Relationships, social life
- **Technical**: Coding, software, tech
- **Creative**: Art, music, writing
- **Learning**: Education, study
- **Finance**: Money, investments
- **Personal**: Identity, thoughts
- **Planning**: Goals, schedules
- **Entertainment**: Media, hobbies
- **Travel**: Travel, locations
- **General**: Miscellaneous

## Visualization

The frontend provides a 3D interactive visualization:

- **Scroll**: Zoom in/out
- **Drag**: Rotate view
- **Right-click drag**: Pan
- **Click node**: View context details

Each torus is rendered with:
- Wireframe structure showing topology
- Nodes colored by domain
- Node size by importance
- Dashed lines showing void links between tori

## Future Enhancements

- [ ] GPU-accelerated torus operations
- [ ] Real-time synchronization
- [ ] Multi-user support
- [ ] Vector embeddings for semantic search
- [ ] Automatic topic extraction
- [ ] Timeline view
- [ ] Export/import functionality
- [ ] Mobile app

## License

MIT License
