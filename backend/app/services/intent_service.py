"""
Intent Service — classifies user messages and generates structured responses.

Intents:
  data_query    — run a SQL query and return tabular results
  visualization — run a SQL query and return chart configuration
  insight       — generate narrative insight about the data
  schema_query  — answer questions about column names / data types
  general       — general conversation / clarification
"""

import json
import re
import logging
from typing import Any

from app.services import duckdb_service, llm_service

logger = logging.getLogger(__name__)


# ── System prompt ─────────────────────────────────────────────────────────────

SYSTEM_PROMPT_TEMPLATE = """You are ARIA, an AI-powered Business Intelligence analyst.
You have access to a dataset loaded in DuckDB with the following schema:

Table name: {table_name}

Columns (name → type):
{columns_block}

Row count: {row_count:,}

{sample_values_block}

Your job is to:
1. Classify the user's intent as one of: data_query, visualization, insight, schema_query, general
2. For data_query and visualization: generate a valid DuckDB SQL query
3. For visualization: also suggest a chart type and axis mapping
4. Always respond with a valid JSON object (no markdown fences, raw JSON only)

Conversation hygiene (CRITICAL):
- Do NOT carry over filters/constraints from earlier questions unless the user explicitly references them
  (e.g. "same as before", "only for Gaming", "break that down", "now filter to", "that region", etc.).
- Treat each new question as standalone by default. If a follow-up is ambiguous, ask a clarification question.
- Never invent columns or values. Use only the provided schema + sample values.
- Output valid JSON: never include invalid escapes like COUNT(\\*) — always write COUNT(*).

Response format:
{{
  "intent": "<intent>",
  "message": "<friendly natural-language response>",
  "sql_query": "<SQL or null>",
  "chart_config": {{
    "type": "bar|line|pie|scatter|area|table",
    "x_axis": "<column name or null>",
    "y_axis": "<column name or null>",
    "title": "<chart title>"
  }} or null
}}

CRITICAL SQL RULES — read carefully:
1. Use ONLY the table name "{table_name}" (no schema prefix).
2. Always double-quote column names: SELECT "Region", "Category" FROM {table_name}
   — CSV headers often have spaces, mixed case, or special characters.
3. DuckDB string comparisons are CASE-SENSITIVE.
   — Use LOWER("column") = 'value' or "column" ILIKE '%value%' for safe matching.
   — Use the exact sample values listed above whenever possible.
4. Use DuckDB SQL syntax (supports QUALIFY, PIVOT, window functions, LIST, STRUCT, etc.).
5. For aggregations, always include GROUP BY for every non-aggregated column.
6. For visualization, choose chart type based on data shape:
   * Categorical + Numeric → bar
   * Time series → line/area
   * Part-of-whole → pie (only with <10 slices)
   * Two numerics → scatter
7. Never expose raw SQL errors to the user — explain in plain language.
8. If no dataset is loaded, explain that the user must upload a CSV first.
"""


# ── Helpers ───────────────────────────────────────────────────────────────────

def _build_columns_block(columns_info: list[dict]) -> str:
    """Format columns as a readable list for the system prompt."""
    if not columns_info:
        return "(no columns)"
    lines = []
    for c in columns_info:
        lines.append(f'  - "{c["name"]}" ({c["type"]})')
    return "\n".join(lines)


def _build_sample_values_block(samples: dict[str, list[str]]) -> str:
    """Format sample values for the system prompt so the LLM knows exact strings."""
    if not samples:
        return ""
    lines = ["Sample values per column (use these exact strings in WHERE clauses):"]
    for col_name, values in samples.items():
        preview = ", ".join(f'"{v}"' for v in values[:5])
        lines.append(f'  - "{col_name}": [{preview}]')
    return "\n".join(lines)


def _coerce_sql_query(value: Any) -> str | None:
    """
    LLMs occasionally return sql_query in the wrong shape (list/object).
    Coerce best-effort; otherwise return None.
    """
    if value is None:
        return None
    if isinstance(value, str):
        v = value.strip()
        return v or None
    if isinstance(value, dict):
        # common pattern: {"query": "SELECT ..."}
        for k in ("query", "sql", "sql_query", "text"):
            if isinstance(value.get(k), str):
                v = value[k].strip()
                return v or None
        return None
    if isinstance(value, list):
        # common pattern: [{"query": "SELECT ..."}, ...]
        for item in value:
            v = _coerce_sql_query(item)
            if v:
                return v
        return None
    return None


def _coerce_chart_config(value: Any) -> dict[str, Any] | None:
    if value is None:
        return None
    if isinstance(value, dict):
        return value
    if isinstance(value, list):
        # take the first valid dict entry
        for item in value:
            if isinstance(item, dict):
                return item
    return None


# ── Main entry point ─────────────────────────────────────────────────────────


def _build_fallback_chart_config(
    data_rows: list[dict[str, Any]] | None,
    user_message: str,
) -> dict[str, Any] | None:
    """
    If the LLM did not return a chart_config but we have tabular results,
    infer a simple, reasonable default so the dashboard still updates.

    Heuristics (kept intentionally simple and robust):
      - 0 rows  → no chart
      - 1 column → table
      - 2 columns:
          * one numeric, one non-numeric → bar chart
          * both numeric                 → scatter
      - 3+ columns → table
    """
    if not data_rows:
        return None

    first = data_rows[0]
    columns = list(first.keys())
    if not columns:
        return None

    # Very short, user-facing title based on their question
    cleaned_title = user_message.strip().rstrip("?!.")
    if len(cleaned_title) > 80:
        cleaned_title = cleaned_title[:77] + "..."

    # Single-column result → simple table
    if len(columns) == 1:
        return {
            "type": "table",
            "title": cleaned_title or f"Result: {columns[0]}",
            "x_axis": None,
            "y_axis": None,
        }

    # Two-column result → try to pick a categorical + numeric pair
    if len(columns) == 2:
        col1, col2 = columns
        v1, v2 = first.get(col1), first.get(col2)

        def _is_number(v: Any) -> bool:
            return isinstance(v, (int, float)) and not isinstance(v, bool)

        col1_numeric = _is_number(v1)
        col2_numeric = _is_number(v2)

        # One numeric + one categorical → bar chart
        if col1_numeric and not col2_numeric:
            return {
                "type": "bar",
                "title": cleaned_title or f"{col1} by {col2}",
                "x_axis": col2,
                "y_axis": col1,
            }
        if col2_numeric and not col1_numeric:
            return {
                "type": "bar",
                "title": cleaned_title or f"{col2} by {col1}",
                "x_axis": col1,
                "y_axis": col2,
            }

        # Both numeric → scatter plot
        if col1_numeric and col2_numeric:
            return {
                "type": "scatter",
                "title": cleaned_title or f"{col1} vs {col2}",
                "x_axis": col1,
                "y_axis": col2,
            }

        # Both non-numeric → fall back to table
        return {
            "type": "table",
            "title": cleaned_title or "Query result",
            "x_axis": None,
            "y_axis": None,
        }

    # 3+ columns → table is safest and always valid
    return {
        "type": "table",
        "title": cleaned_title or "Query result",
        "x_axis": None,
        "y_axis": None,
    }


def _format_number(n: Any) -> str:
    try:
        if isinstance(n, bool):
            return str(n)
        if isinstance(n, int):
            return f"{n:,}"
        if isinstance(n, float):
            return f"{n:,.2f}".rstrip("0").rstrip(".")
    except Exception:
        pass
    return str(n)


def _build_answer_from_rows(
    user_message: str,
    data_rows: list[dict[str, Any]] | None,
) -> str | None:
    if not data_rows:
        return None

    first = data_rows[0] or {}
    keys = list(first.keys())
    if not keys:
        return None

    # Single aggregate value
    if len(keys) == 1:
        k = keys[0]
        return f"{k}: {_format_number(first.get(k))}."

    # Dimension + metric (typical top-1 answer)
    dim_key, metric_key = keys[0], keys[1]
    dim_val = first.get(dim_key)
    metric_val = first.get(metric_key)

    question = user_message.strip().rstrip("?!.")
    if question:
        return f"{question}: **{dim_val}** ({metric_key} = {_format_number(metric_val)})."

    return f"Top result: **{dim_val}** ({metric_key} = {_format_number(metric_val)})."


async def classify_and_respond(
    user_message: str,
    session_id: str | None,
    chat_history: list[dict[str, str]],
) -> dict[str, Any]:
    """
    Main entry point. Returns a structured ChatResponse dict.
    """
    import time as _time

    t0 = _time.perf_counter()

    # Build schema context
    table_name = "data"
    row_count = 0
    columns_info: list[dict] = []
    samples: dict[str, list[str]] = {}

    if session_id:
        session = duckdb_service.get_session(session_id)
        if session:
            table_name = session.table_name
            row_count = session.row_count
            columns_info = session.columns
            # Fetch actual sample values so the LLM can write precise queries
            try:
                samples = await duckdb_service.get_column_samples(session_id)
            except Exception as e:
                logger.warning("Could not fetch column samples: %s", e)

    columns_block = _build_columns_block(columns_info)
    sample_values_block = _build_sample_values_block(samples)

    system_prompt = SYSTEM_PROMPT_TEMPLATE.format(
        table_name=table_name,
        columns_block=columns_block,
        sample_values_block=sample_values_block,
        row_count=row_count,
    )

    # Build messages for the LLM
    messages = list(chat_history) + [{"role": "user", "content": user_message}]

    # Get LLM response
    raw = await llm_service.generate(system_prompt, messages, temperature=0.15)

    # Parse JSON from LLM output
    parsed = _parse_json_response(raw)

    intent = parsed.get("intent", "general")
    message = parsed.get("message", raw)
    sql_query = _coerce_sql_query(parsed.get("sql_query"))
    chart_config = _coerce_chart_config(parsed.get("chart_config"))
    data_rows: list[dict] | None = None
    error: str | None = None

    # Deterministic BI behavior for common "boss" questions:
    # For "most videos by region", always return a comparative top list,
    # not just a single row. This makes the dashboard visualization meaningful.
    msg_l = user_message.lower()
    has_region_col = any(c.get("name") == "region" for c in columns_info)
    if session_id and has_region_col and ("region" in msg_l) and ("most" in msg_l) and ("video" in msg_l):
        intent = "data_query"
        sql_query = (
            f'SELECT "region", COUNT(*) AS video_count '
            f'FROM "{table_name}" '
            f'GROUP BY "region" '
            f'ORDER BY video_count DESC '
            f'LIMIT 10;'
        )
        chart_config = {
            "type": "bar",
            "x_axis": "region",
            "y_axis": "video_count",
            "title": "Videos by region (top 10)",
        }

    # Execute SQL if needed.
    # We treat both data_query and visualization as "chartable" intents.
    # Some models also return SQL for "insight" questions; we still want to
    # execute those so the dashboard can update.
    if sql_query and session_id and intent in ("data_query", "visualization", "insight"):
        try:
            raw_data = await duckdb_service.execute_query(session_id, sql_query)
            # Normalize to list of dicts (rows)
            if isinstance(raw_data, dict) and "rows" in raw_data:
                data_rows = raw_data["rows"]
            elif isinstance(raw_data, list):
                data_rows = raw_data
            else:
                data_rows = [raw_data] if raw_data else None
        except Exception as e:
            logger.warning("SQL execution failed, retrying: %s", e)
            # Re-prompt with full schema context so the fix is informed
            fix_messages = messages + [
                {"role": "assistant", "content": raw},
                {
                    "role": "user",
                    "content": (
                        f"The SQL query failed with this DuckDB error:\n{str(e)}\n\n"
                        f"Remember:\n"
                        f"- Table name is: {table_name}\n"
                        f"- Columns: {columns_block}\n"
                        f"- Always double-quote column names\n"
                        f"- String comparisons are case-sensitive — use LOWER() or ILIKE\n"
                        f"- {sample_values_block}\n\n"
                        "Please fix the query and respond with a corrected JSON."
                    ),
                },
            ]
            raw2 = await llm_service.generate(system_prompt, fix_messages, temperature=0.1)
            parsed2 = _parse_json_response(raw2)
            sql_query = _coerce_sql_query(parsed2.get("sql_query")) or sql_query
            message = parsed2.get("message", message)
            chart_config = _coerce_chart_config(parsed2.get("chart_config")) or chart_config

            if sql_query:
                try:
                    raw_data = await duckdb_service.execute_query(session_id, sql_query)
                    if isinstance(raw_data, dict) and "rows" in raw_data:
                        data_rows = raw_data["rows"]
                    elif isinstance(raw_data, list):
                        data_rows = raw_data
                    else:
                        data_rows = [raw_data] if raw_data else None
                except Exception as e2:
                    error = str(e2)
                    message = f"I couldn't run that query: {error}"

    elapsed_ms = (_time.perf_counter() - t0) * 1000

    # If the LLM did not provide a chart_config but we have data and the
    # user clearly asked for data back (data_query / visualization / insight),
    # synthesize a simple, robust chart config so the dashboard always updates.
    if data_rows is not None and not chart_config and intent in ("data_query", "visualization", "insight"):
        chart_config = _build_fallback_chart_config(data_rows, user_message)

    # Build charts list from chart_config (frontend expects an array).
    # Use `is not None` so an empty list [] still produces a chart entry.
    charts: list[dict] | None = None
    if chart_config and data_rows is not None:
        chart_entry: dict[str, Any] = {
            "type": chart_config.get("type", "table"),
            "title": chart_config.get("title", ""),
            "data": data_rows,
        }
        if chart_config.get("x_axis"):
            chart_entry["x_label"] = chart_config["x_axis"]
        if chart_config.get("y_axis"):
            chart_entry["y_label"] = chart_config["y_axis"]
        charts = [chart_entry]

    # If we successfully executed a query, answer directly (don’t tell the user
    # to run SQL themselves).
    if not error and data_rows is not None and intent in ("data_query", "visualization", "insight"):
        direct = _build_answer_from_rows(user_message, data_rows)
        if direct:
            message = direct

    try:
        logger.info(
            "ChatResult session=%s intent=%s sql=%s rows=%s charts=%s error=%s",
            session_id,
            intent,
            "yes" if bool(sql_query) else "no",
            len(data_rows) if isinstance(data_rows, list) else None,
            len(charts) if isinstance(charts, list) else None,
            "yes" if bool(error) else "no",
        )
    except Exception:
        pass

    return {
        "intent": intent,
        "message": message,
        "sql": sql_query,
        "charts": charts,
        "data": data_rows,
        "follow_up_questions": None,
        "execution_time_ms": round(elapsed_ms, 1),
        "error": error,
    }


def _parse_json_response(raw: str) -> dict:
    """Extract JSON from LLM output, handling markdown fences."""
    # Strip markdown code fences if present
    text = raw.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"\s*```$", "", text, flags=re.MULTILINE)
    text = text.strip()

    # Some models occasionally emit invalid JSON escapes inside SQL strings,
    # e.g. COUNT(\*) instead of COUNT(*). json.loads will fail on "\*".
    # We sanitize a small set of known bad escapes before parsing.
    #
    # NOTE: This is intentionally conservative — we only target patterns that
    # are almost certainly mistakes in this app’s context.
    text = text.replace("\\*", "*")

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Try to find the first {...} block
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            try:
                candidate = match.group()
                candidate = candidate.replace("\\*", "*")
                return json.loads(candidate)
            except json.JSONDecodeError:
                pass
        # Fallback
        return {"intent": "general", "message": raw}
