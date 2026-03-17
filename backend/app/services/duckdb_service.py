"""
DuckDB Service — manages in-process DuckDB instances, one schema per session.
Also provides the full dataset analysis (profiling) for the Analyze button.
"""

import duckdb
import uuid
import os
import re
from typing import Any
from pathlib import Path
from dataclasses import dataclass, field

from config import settings


@dataclass
class SessionInfo:
    session_id: str
    file_name: str
    table_name: str
    file_path: str
    file_size_mb: float
    row_count: int
    columns: list[dict]   # [{"name": str, "type": str}]
    use_wasm: bool        # True if browser should handle this via DuckDB-WASM


# ── In-memory registry ──────────────────────────────────────────────────────

_sessions: dict[str, SessionInfo] = {}
_db: duckdb.DuckDBPyConnection = duckdb.connect(":memory:")


# ── Helpers ──────────────────────────────────────────────────────────────────

_SESSION_META_DIR = Path(settings.upload_dir) / ".sessions"
_SESSION_META_DIR.mkdir(parents=True, exist_ok=True)


def _session_meta_path(session_id: str) -> Path:
    return _SESSION_META_DIR / f"{session_id}.json"


def _persist_session(info: SessionInfo) -> None:
    """
    Persist minimal session metadata so sessions survive backend reloads.
    We rehydrate DuckDB tables lazily on the next request.
    """
    import json

    _SESSION_META_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "session_id": info.session_id,
        "file_name": info.file_name,
        "table_name": info.table_name,
        "file_path": info.file_path,
        "file_size_mb": info.file_size_mb,
        "row_count": info.row_count,
        "columns": info.columns,
        "use_wasm": info.use_wasm,
    }
    _session_meta_path(info.session_id).write_text(json.dumps(payload), encoding="utf-8")


def _load_persisted_session(session_id: str) -> SessionInfo | None:
    import json

    path = _session_meta_path(session_id)
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return SessionInfo(**raw)
    except Exception:
        return None


def _ensure_session_loaded(session_id: str) -> SessionInfo | None:
    """
    Ensure a session exists in memory.
    - If already loaded: return it
    - If not loaded but persisted metadata exists: recreate schema + table from CSV
    """
    existing = _sessions.get(session_id)
    if existing:
        return existing

    persisted = _load_persisted_session(session_id)
    if not persisted:
        return None

    file_path = persisted.file_path
    if not file_path or not Path(file_path).exists():
        return None

    schema_name = _schema_for(session_id)
    table_name = persisted.table_name or "data"

    _db.execute(f"CREATE SCHEMA IF NOT EXISTS {schema_name}")

    safe_path = file_path.replace("\\", "/")
    # Recreate table from CSV. We prefer DuckDB native reader.
    _db.execute(
        f"CREATE OR REPLACE TABLE {schema_name}.{table_name} AS "
        f"SELECT * FROM read_csv_auto('{safe_path}', header=true, sample_size=-1, ignore_errors=true)"
    )

    # Refresh row_count + columns (these are used in prompts and profiling)
    row_count = _db.execute(
        f"SELECT COUNT(*) FROM {schema_name}.{table_name}"
    ).fetchone()[0]
    col_rows = _db.execute(
        f"DESCRIBE {schema_name}.{table_name}"
    ).fetchall()
    columns = [{"name": r[0], "type": r[1]} for r in col_rows]

    hydrated = SessionInfo(
        session_id=session_id,
        file_name=persisted.file_name,
        table_name=table_name,
        file_path=file_path,
        file_size_mb=persisted.file_size_mb,
        row_count=row_count,
        columns=columns,
        use_wasm=persisted.use_wasm,
    )
    _sessions[session_id] = hydrated
    return hydrated


def _table_for(session_id: str) -> str:
    info = _ensure_session_loaded(session_id)
    if not info:
        raise ValueError(f"Session {session_id!r} not found")
    return f"s{session_id.replace('-', '_')}.{info.table_name}"


def _schema_for(session_id: str) -> str:
    return f"s{session_id.replace('-', '_')}"


# ── Public API ────────────────────────────────────────────────────────────────

async def ingest_csv(
    file_path: str,
    file_name: str,
    wasm_threshold_mb: float = 10.0,
) -> SessionInfo:
    """
    Load a CSV into an in-memory DuckDB schema and return session metadata.
    Uses a two-tier strategy:
      1. Try DuckDB's native read_csv_auto (fastest).
      2. If that fails (encoding issues, etc.), fall back to pandas.
    """
    session_id = str(uuid.uuid4())
    schema_name = _schema_for(session_id)
    table_name = "data"
    file_size_mb = os.path.getsize(file_path) / (1024 * 1024)
    use_wasm = file_size_mb < wasm_threshold_mb

    _db.execute(f"CREATE SCHEMA IF NOT EXISTS {schema_name}")

    # Normalize Windows backslashes → forward slashes for DuckDB
    safe_path = file_path.replace("\\", "/")

    try:
        # Tier 1: DuckDB native reader (fastest)
        _db.execute(
            f"CREATE TABLE {schema_name}.{table_name} AS "
            f"SELECT * FROM read_csv_auto('{safe_path}', header=true, "
            f"sample_size=-1, ignore_errors=true)"
        )
    except Exception:
        # Tier 2: Pandas fallback — handles encoding, bad quoting, etc.
        import pandas as pd

        # Try UTF-8 first, then fall back to latin-1 (which never fails)
        for encoding in ("utf-8", "utf-8-sig", "latin-1"):
            try:
                df = pd.read_csv(file_path, encoding=encoding, on_bad_lines="skip")
                break
            except Exception:
                continue
        else:
            raise ValueError(f"Could not parse CSV with any encoding: {file_name}")

        # Register the DataFrame and create a table from it
        _db.register("__tmp_upload", df)
        _db.execute(
            f"CREATE TABLE {schema_name}.{table_name} AS "
            f"SELECT * FROM __tmp_upload"
        )
        _db.unregister("__tmp_upload")

    # Row count
    row_count = _db.execute(
        f"SELECT COUNT(*) FROM {schema_name}.{table_name}"
    ).fetchone()[0]

    # Column info
    col_rows = _db.execute(
        f"DESCRIBE {schema_name}.{table_name}"
    ).fetchall()
    columns = [{"name": r[0], "type": r[1]} for r in col_rows]

    info = SessionInfo(
        session_id=session_id,
        file_name=file_name,
        table_name=table_name,
        file_path=file_path,
        file_size_mb=round(file_size_mb, 2),
        row_count=row_count,
        columns=columns,
        use_wasm=use_wasm,
    )
    _sessions[session_id] = info
    _persist_session(info)
    return info


def _qualify_table_refs(sql: str, schema_name: str, table_name: str) -> str:
    """
    Replace bare table references with fully-qualified schema.table.
    Handles: FROM data, JOIN data, FROM "data", etc.
    Avoids double-qualifying if schema is already present.
    """
    qualified = f"{schema_name}.{table_name}"
    qualified_quoted = f'{schema_name}."{table_name}"'

    # Already qualified — leave it alone
    if qualified in sql or qualified_quoted in sql:
        return sql

    # 1. Quoted form: "data" → schema_name."data"
    #    Lookbehind prevents re-matching an already-qualified schema."data"
    sql = re.sub(
        rf'(?<!\.)"{re.escape(table_name)}"',
        qualified_quoted,
        sql,
        flags=re.IGNORECASE,
    )

    # 2. Bare form: data → schema_name.data
    #    Lookbehinds prevent matching inside the quoted form we just wrote
    sql = re.sub(
        rf'(?<![\."])\b{re.escape(table_name)}\b(?!")',
        qualified,
        sql,
        flags=re.IGNORECASE,
    )

    return sql


async def execute_query(session_id: str, sql: str) -> dict[str, Any]:
    """Execute arbitrary SQL within the session's schema context."""
    info = _ensure_session_loaded(session_id)
    if not info:
        raise ValueError(f"Session {session_id!r} not found")

    schema_name = _schema_for(session_id)
    # Qualify bare table references → schema.table (no SET needed)
    qualified_sql = _qualify_table_refs(sql, schema_name, info.table_name)
    result = _db.execute(qualified_sql)
    rows = result.fetchall()
    description = result.description or []
    columns = [d[0] for d in description]

    return {
        "columns": columns,
        "rows": [dict(zip(columns, row)) for row in rows],
        "row_count": len(rows),
    }


def get_session(session_id: str) -> SessionInfo | None:
    return _ensure_session_loaded(session_id)


def list_sessions() -> list[SessionInfo]:
    # Only returns currently loaded sessions (persisted sessions are rehydrated on demand)
    return list(_sessions.values())


async def analyze_dataset(session_id: str) -> dict[str, Any]:
    """
    Full profiling pass — called by the Analyze button.
    Returns per-column stats: type, nulls, distinct count, min/max/mean
    for numerics, top-5 values for categoricals, and a dataset overview.
    """
    info = _ensure_session_loaded(session_id)
    if not info:
        raise ValueError(f"Session {session_id!r} not found")

    schema_name = _schema_for(session_id)
    table = f"{schema_name}.{info.table_name}"

    column_profiles = []
    for col in info.columns:
        name = col["name"]
        dtype = col["type"]
        safe_name = f'"{name}"'

        # Null count
        null_count = _db.execute(
            f"SELECT COUNT(*) FROM {table} WHERE {safe_name} IS NULL"
        ).fetchone()[0]

        # Distinct count
        distinct_count = _db.execute(
            f"SELECT COUNT(DISTINCT {safe_name}) FROM {table}"
        ).fetchone()[0]

        profile: dict[str, Any] = {
            "name": name,
            "type": dtype,
            "null_count": null_count,
            "null_pct": round(null_count / info.row_count * 100, 1) if info.row_count else 0,
            "distinct_count": distinct_count,
        }

        is_numeric = any(t in dtype.upper() for t in ("INT", "FLOAT", "DOUBLE", "DECIMAL", "NUMERIC", "BIGINT", "REAL"))
        is_date = any(t in dtype.upper() for t in ("DATE", "TIMESTAMP", "TIME"))

        if is_numeric:
            stats = _db.execute(
                f"SELECT MIN({safe_name}), MAX({safe_name}), AVG({safe_name}), "
                f"STDDEV({safe_name}), MEDIAN({safe_name}) FROM {table}"
            ).fetchone()
            profile.update({
                "min": stats[0],
                "max": stats[1],
                "mean": round(stats[2], 4) if stats[2] is not None else None,
                "std": round(stats[3], 4) if stats[3] is not None else None,
                "median": stats[4],
            })
        elif is_date:
            stats = _db.execute(
                f"SELECT MIN({safe_name}), MAX({safe_name}) FROM {table}"
            ).fetchone()
            profile.update({"min": str(stats[0]), "max": str(stats[1])})
        else:
            # Categorical — top 5 values
            top = _db.execute(
                f"SELECT {safe_name}, COUNT(*) AS cnt FROM {table} "
                f"WHERE {safe_name} IS NOT NULL "
                f"GROUP BY {safe_name} ORDER BY cnt DESC LIMIT 5"
            ).fetchall()
            profile["top_values"] = [{"value": str(r[0]), "count": r[1]} for r in top]

        column_profiles.append(profile)

    # Quick dataset-level summary
    numeric_cols = [c["name"] for c in info.columns if any(
        t in c["type"].upper() for t in ("INT", "FLOAT", "DOUBLE", "DECIMAL", "NUMERIC", "BIGINT", "REAL")
    )]
    categorical_cols = [c["name"] for c in info.columns if c["name"] not in numeric_cols]
    date_cols = [c["name"] for c in info.columns if any(
        t in c["type"].upper() for t in ("DATE", "TIMESTAMP", "TIME")
    )]

    return {
        "session_id": session_id,
        "file_name": info.file_name,
        "row_count": info.row_count,
        "column_count": len(info.columns),
        "numeric_cols": numeric_cols,
        "categorical_cols": categorical_cols,
        "date_cols": date_cols,
        "use_wasm": info.use_wasm,
        "file_size_mb": info.file_size_mb,
        "column_profiles": column_profiles,
    }


async def get_column_samples(session_id: str, max_values: int = 5) -> dict[str, list[str]]:
    """
    Return top distinct sample values for each non-numeric column.
    This gives the LLM real data to write accurate WHERE clauses.
    """
    info = _ensure_session_loaded(session_id)
    if not info:
        return {}

    schema_name = _schema_for(session_id)
    table = f"{schema_name}.{info.table_name}"
    samples: dict[str, list[str]] = {}

    for col in info.columns:
        dtype = col["type"].upper()
        is_numeric = any(t in dtype for t in (
            "INT", "FLOAT", "DOUBLE", "DECIMAL", "NUMERIC", "BIGINT", "REAL",
        ))
        if is_numeric:
            continue  # skip numerics — the LLM doesn't need sample numbers

        safe_name = f'"{ col["name"] }"'
        try:
            rows = _db.execute(
                f"SELECT DISTINCT {safe_name} FROM {table} "
                f"WHERE {safe_name} IS NOT NULL "
                f"ORDER BY {safe_name} LIMIT {max_values}"
            ).fetchall()
            samples[col["name"]] = [str(r[0]) for r in rows]
        except Exception:
            pass  # skip columns that error out

    return samples
