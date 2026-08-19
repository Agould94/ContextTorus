"""
FastAPI Main Application

The main entry point for the ContextTorus API server.
"""

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from contextlib import asynccontextmanager
import logging

from .routes import router
from .chat_routes import router as chat_router
from .dependencies import get_network, get_llm_interface
from core.torus_network import TorusNetwork
from storage.network_store import NetworkStore

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Global network store
network_store: NetworkStore = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager"""
    global network_store

    logger.info("Starting ContextTorus API server...")

    # Initialize the network store
    network_store = NetworkStore()
    await network_store.initialize()

    logger.info("ContextTorus API server started")

    yield

    # Cleanup
    logger.info("Shutting down ContextTorus API server...")
    if network_store:
        await network_store.close()


# Create FastAPI app
app = FastAPI(
    title="ContextTorus API",
    description="""
    ## Context Torus Network API

    A toroidal data structure for organizing LLM conversation context.

    ### Features
    - **Toroidal Context Organization**: Store and retrieve context in a no-edge topology
    - **Cross-Domain Linking**: O(1) jumps between context domains via void nodes
    - **LLM Tools**: Tools for the LLM to query, store, and analyze context
    - **Compression**: Efficient context compression for large histories
    - **Visualization**: 3D visualization data for the context network

    ### Domains
    Contexts are organized into domains:
    - Health, Work, Social, Technical, Creative
    - Learning, Finance, Personal, Planning
    - Entertainment, Travel, General
    """,
    version="0.1.0",
    lifespan=lifespan
)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Configure appropriately for production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routes
app.include_router(router, prefix="/api")
app.include_router(chat_router, prefix="/api")


@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "name": "ContextTorus API",
        "version": "0.1.0",
        "status": "running",
        "docs": "/docs"
    }


@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {"status": "healthy"}


# Error handlers
@app.exception_handler(HTTPException)
async def http_exception_handler(request, exc):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.detail}
    )


@app.exception_handler(Exception)
async def general_exception_handler(request, exc):
    logger.error(f"Unhandled exception: {exc}")
    return JSONResponse(
        status_code=500,
        content={"error": "Internal server error"}
    )


def get_store() -> NetworkStore:
    """Get the global network store"""
    global network_store
    if network_store is None:
        raise HTTPException(status_code=503, detail="Service not initialized")
    return network_store
