"""
Profile route — GET /profile/{session_id}

Returns a DatasetProfile with per-column stats, a quality score,
detected issues, and actionable suggestions.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Any

from app.services import duckdb_service

router = APIRouter()


# ── Response models ────────────────────────────────────────────────────────────

class ColumnProfile(BaseModel):
    name: str
    type: str
    null_count: int
    null_pct: float
    distinct_count: int
    min: Any = None
    max: Any = None
    mean: float | None = None
    std: float | None = None
    median: Any = None
    top_values: list[dict] | None = None


class QualityIssue(BaseModel):
    column: str | None
    severity: str           # "high" | "medium" | "low"
    message: str


class DatasetProfile(BaseModel):
    session_id: str
    file_name: str
    row_count: int
    column_count: int
    numeric_cols: list[str]
    categorical_cols: list[str]
    date_cols: list[str]
    file_size_mb: float
    use_wasm: bool
    column_profiles: list[ColumnProfile]
    data_quality_score: float       # 0–100
    issues: list[QualityIssue]
    suggestions: list[str]


# ── Quality scoring helpers ────────────────────────────────────────────────────

def _score_and_issues(
    raw: dict,
) -> tuple[float, list[QualityIssue], list[str]]:
    """
    Derive a 0-100 quality score, a list of issues, and actionable suggestions
    from the raw analyze_dataset() output.
    """
    issues: list[QualityIssue] = []
    suggestions: list[str] = []
    penalies = 0.0

    profiles = raw.get("column_profiles", [])
    row_count = raw.get("row_count", 1) or 1

    for col in profiles:
        null_pct = col.get("null_pct", 0)
        distinct = col.get("distinct_count", 0)
        name = col["name"]
        col_type = col["type"].upper()

        # High null rate
        if null_pct >= 50:
            issues.append(QualityIssue(column=name, severity="high",
                message=f"'{name}' is {null_pct:.0f}% null — consider dropping or imputing."))
            penalies += 20
        elif null_pct >= 20:
            issues.append(QualityIssue(column=name, severity="medium",
                message=f"'{name}' has {null_pct:.0f}% missing values."))
            penalies += 8
        elif null_pct > 0:
            issues.append(QualityIssue(column=name, severity="low",
                message=f"'{name}' has {null_pct:.1f}% missing values."))
            penalies += 2

        # Low-cardinality numeric (might be an encoded categorical)
        if any(t in col_type for t in ("INT", "BIGINT")) and distinct <= 5 and row_count > 100:
            suggestions.append(
                f"'{name}' is numeric with only {distinct} distinct values — "
                "could be a categorical encoded as a number."
            )

        # Single-value column (no variance)
        if distinct == 1:
            issues.append(QualityIssue(column=name, severity="medium",
                message=f"'{name}' has a single unique value — likely a constant column."))
            penalies += 5

        # Potential ID column that's varchar (can bloat joins)
        if distinct == row_count and "VARCHAR" in col_type:
            suggestions.append(
                f"'{name}' looks like a unique ID column ({distinct} unique values)."
            )

    # Dataset-level checks
    if row_count < 10:
        issues.append(QualityIssue(column=None, severity="high",
            message="Dataset has fewer than 10 rows — charts may be unreliable."))
        penalies += 15

    if len(raw.get("numeric_cols", [])) == 0:
        suggestions.append("No numeric columns detected — aggregation queries may be limited.")

    if len(raw.get("date_cols", [])) > 0:
        suggestions.append("Date columns detected — try asking for time-series trends.")

    score = max(0.0, min(100.0, 100.0 - penalies))
    return round(score, 1), issues, suggestions


# ── Route ─────────────────────────────────────────────────────────────────────

@router.get("/profile/{session_id}", response_model=DatasetProfile)
async def get_profile(session_id: str):
    """Return a full dataset profile including quality score, issues, and suggestions."""
    try:
        raw = await duckdb_service.analyze_dataset(session_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Profiling failed: {exc}")

    score, issues, suggestions = _score_and_issues(raw)

    return DatasetProfile(
        session_id=raw["session_id"],
        file_name=raw["file_name"],
        row_count=raw["row_count"],
        column_count=raw["column_count"],
        numeric_cols=raw["numeric_cols"],
        categorical_cols=raw["categorical_cols"],
        date_cols=raw["date_cols"],
        file_size_mb=raw["file_size_mb"],
        use_wasm=raw["use_wasm"],
        column_profiles=[ColumnProfile(**p) for p in raw["column_profiles"]],
        data_quality_score=score,
        issues=issues,
        suggestions=suggestions,
    )
