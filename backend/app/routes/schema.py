"""GET /api/schema/{session_id} — return column names and types"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services import duckdb_service


router = APIRouter()


class SchemaResponse(BaseModel):
    session_id: str
    table_name: str
    columns: list[dict]
    row_count: int
    file_size_mb: float
    use_wasm: bool


@router.get("/schema/{session_id}", response_model=SchemaResponse)
async def get_schema(session_id: str):
    session = duckdb_service.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail=f"Session {session_id!r} not found")

    return SchemaResponse(
        session_id=session.session_id,
        table_name=session.table_name,
        columns=session.columns,
        row_count=session.row_count,
        file_size_mb=session.file_size_mb,
        use_wasm=session.use_wasm,
    )
