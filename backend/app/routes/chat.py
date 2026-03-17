"""
POST /api/chat    — conversational query
POST /api/analyze — full dataset profiling (Analyze button)
"""

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Any

from app.services import intent_service, duckdb_service

logger = logging.getLogger(__name__)


router = APIRouter()


# ── Schemas ───────────────────────────────────────────────────────────────────

class ChatMessage(BaseModel):
    role: str   # "user" | "assistant"
    content: str


class ChatRequest(BaseModel):
    session_id: str | None = None
    message: str
    history: list[ChatMessage] = []


class ChatResponse(BaseModel):
    intent: str
    message: str
    sql: str | None = None
    data: list[dict[str, Any]] | None = None
    charts: list[dict[str, Any]] | None = None
    follow_up_questions: list[str] | None = None
    execution_time_ms: float | None = None
    error: str | None = None


class AnalyzeRequest(BaseModel):
    session_id: str


# ── Routes ────────────────────────────────────────────────────────────────────

@router.post("/chat", response_model=ChatResponse)
async def chat(req: ChatRequest):
    if not req.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    try:
        result = await intent_service.classify_and_respond(
            user_message=req.message,
            session_id=req.session_id,
            chat_history=[m.model_dump() for m in req.history],
        )
    except Exception as e:
        logger.exception("Chat endpoint error: %s", e)
        raise HTTPException(
            status_code=500,
            detail=f"LLM service error: {e}. Check that GEMINI_API_KEY (or the active provider key) is set in backend/.env",
        )

    # If the backend reloaded, the in-memory DuckDB sessions registry is wiped.
    # Returning 200 with an `error` field causes the UI to look "successful"
    # while the dashboard never updates. Treat session expiry as a hard error
    # so the frontend can surface it clearly.
    err = result.get("error") if isinstance(result, dict) else None
    if isinstance(err, str) and "Session" in err and "not found" in err:
        raise HTTPException(status_code=404, detail="Your session expired after a backend reload. Please re-upload the CSV.")

    return ChatResponse(**result)


@router.post("/analyze")
async def analyze(req: AnalyzeRequest) -> dict[str, Any]:
    """
    Full dataset profiling — called when the user clicks the Analyze button.
    Returns per-column stats and dataset overview to populate the dashboard.
    """
    session = duckdb_service.get_session(req.session_id)
    if not session:
        raise HTTPException(status_code=404, detail=f"Session {req.session_id!r} not found")

    try:
        profile = await duckdb_service.analyze_dataset(req.session_id)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    return profile
