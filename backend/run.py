"""
Run the ContextTorus API server.

Usage:
    python run.py

Or with uvicorn directly:
    uvicorn api.main:app --reload --port 8000
"""

import uvicorn
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

if __name__ == "__main__":
    uvicorn.run(
        "api.main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        log_level="info"
    )
