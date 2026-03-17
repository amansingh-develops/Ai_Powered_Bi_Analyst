"""FastAPI application entry point."""

import sys
import os
# Ensure the backend directory is on the path for absolute imports
sys.path.insert(0, os.path.dirname(__file__))

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from app.routes import upload, chat, query, schema, sessions, profile

logger = logging.getLogger(__name__)


app = FastAPI(
    title="ARIA — AI-Powered BI Analyst",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

# ── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url, "http://localhost:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routes ────────────────────────────────────────────────────────────────────
app.include_router(upload.router, prefix="/api", tags=["File Upload"])
app.include_router(chat.router, prefix="/api", tags=["Chat & Analysis"])
app.include_router(query.router, prefix="/api", tags=["SQL Query"])
app.include_router(schema.router, prefix="/api", tags=["Schema"])
app.include_router(sessions.router, prefix="/api", tags=["Sessions"])
app.include_router(profile.router, prefix="/api", tags=["Profile"])


@app.get("/api/health")
async def health():
    return {"status": "ok", "provider": settings.llm_provider, "model": settings.active_model}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
