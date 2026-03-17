"""POST /api/upload — ingest a CSV file into a DuckDB session"""

import shutil
import os
from pathlib import Path

from fastapi import APIRouter, UploadFile, File, HTTPException
from pydantic import BaseModel

from config import settings
from app.services import duckdb_service


router = APIRouter()


class UploadResponse(BaseModel):
    session_id: str
    file_name: str
    table_name: str
    columns: list[dict]
    row_count: int
    file_size_mb: float
    use_wasm: bool
    preview: list[dict]


@router.post("/upload", response_model=UploadResponse)
async def upload_file(file: UploadFile = File(...)):
    # Validate extension
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files are supported")

    # Check file size
    contents = await file.read()
    size_mb = len(contents) / (1024 * 1024)
    if size_mb > settings.max_file_size_mb:
        raise HTTPException(
            status_code=413,
            detail=f"File too large ({size_mb:.1f} MB). Maximum is {settings.max_file_size_mb} MB.",
        )

    # Save to disk
    upload_dir = Path(settings.upload_dir)
    upload_dir.mkdir(parents=True, exist_ok=True)
    dest_path = upload_dir / file.filename

    with open(dest_path, "wb") as f:
        f.write(contents)

    # Ingest into DuckDB
    try:
        info = await duckdb_service.ingest_csv(
            file_path=str(dest_path),
            file_name=file.filename,
            wasm_threshold_mb=settings.wasm_threshold_mb,
        )
    except Exception as e:
        os.remove(dest_path)
        raise HTTPException(status_code=422, detail=f"Failed to parse CSV: {str(e)}")

    # Fetch preview (first 5 rows)
    try:
        preview_result = await duckdb_service.execute_query(
            info.session_id, f"SELECT * FROM {info.table_name} LIMIT 5"
        )
        preview = preview_result["rows"]
    except Exception:
        preview = []

    return UploadResponse(
        session_id=info.session_id,
        file_name=info.file_name,
        table_name=info.table_name,
        columns=info.columns,
        row_count=info.row_count,
        file_size_mb=info.file_size_mb,
        use_wasm=info.use_wasm,
        preview=preview,
    )
