"""
API Dependencies

Dependency injection for FastAPI endpoints.
"""

from fastapi import Header, HTTPException, Depends
from typing import Optional

from core.torus_network import TorusNetwork
from llm.llm_interface import LLMInterface, create_llm_interface

# Global instances (would be replaced with proper state management in production)
_networks: dict = {}
_default_network: TorusNetwork = None


def initialize_default_network():
    """Initialize the default network"""
    global _default_network
    if _default_network is None:
        _default_network = TorusNetwork(user_id="default")
    return _default_network


def get_network(
    user_id: Optional[str] = Header(None, alias="X-User-ID")
) -> TorusNetwork:
    """
    Get the torus network for a user.

    In production, this would load from database based on user authentication.
    """
    global _networks, _default_network

    if user_id and user_id in _networks:
        return _networks[user_id]

    if user_id:
        # Create new network for user
        network = TorusNetwork(user_id=user_id)
        _networks[user_id] = network
        return network

    # Return default network
    if _default_network is None:
        _default_network = initialize_default_network()

    return _default_network


def get_user_id(
    user_id: Optional[str] = Header(None, alias="X-User-ID")
) -> str:
    """Get the current user ID"""
    return user_id or "default"


def get_llm_interface(
    provider: str = Header(default="claude", alias="X-LLM-Provider"),
    network: TorusNetwork = Depends(get_network)
) -> LLMInterface:
    """Get LLM interface based on provider header"""
    try:
        return create_llm_interface(network, provider)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


def require_user_id(
    user_id: Optional[str] = Header(None, alias="X-User-ID")
) -> str:
    """Require a user ID (for authenticated endpoints)"""
    if not user_id:
        raise HTTPException(
            status_code=401,
            detail="X-User-ID header required"
        )
    return user_id
