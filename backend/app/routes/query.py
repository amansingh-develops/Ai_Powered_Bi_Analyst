"""POST /api/query — raw SQL execution against a session"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Any

from app.services import duckdb_service


router = APIRouter()


class QueryRequest(BaseModel):
    session_id: str
    sql: str


class QueryResponse(BaseModel):
    columns: list[str]
    rows: list[dict[str, Any]]
    row_count: int


@router.post("/query", response_model=QueryResponse)
async def run_query(req: QueryRequest):
    session = duckdb_service.get_session(req.session_id)
    if not session:
        raise HTTPException(status_code=404, detail=f"Session {req.session_id!r} not found")

    if not req.sql.strip():
        raise HTTPException(status_code=400, detail="SQL query cannot be empty")

    try:
        result = await duckdb_service.execute_query(req.session_id, req.sql)
    except Exception as e:
        raise HTTPException(status_code=422, detail=str(e))

    return QueryResponse(**result)
