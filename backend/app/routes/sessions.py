"""GET /api/sessions — list active sessions"""

from fastapi import APIRouter
from pydantic import BaseModel

from app.services import duckdb_service


router = APIRouter()


class SessionSummary(BaseModel):
    session_id: str
    file_name: str
    table_name: str
    row_count: int
    file_size_mb: float
    use_wasm: bool
    column_count: int


@router.get("/sessions", response_model=list[SessionSummary])
async def list_sessions():
    sessions = duckdb_service.list_sessions()
    return [
        SessionSummary(
            session_id=s.session_id,
            file_name=s.file_name,
            table_name=s.table_name,
            row_count=s.row_count,
            file_size_mb=s.file_size_mb,
            use_wasm=s.use_wasm,
            column_count=len(s.columns),
        )
        for s in sessions
    ]
