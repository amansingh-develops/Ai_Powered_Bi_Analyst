/**
 * lib/api.ts — typed client for the ARIA FastAPI backend
 *
 * All backend communication goes through this module.
 * BASE_URL defaults to http://localhost:8000 in dev; override with
 * NEXT_PUBLIC_API_URL.
 */

import axios from 'axios';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000';

const client = axios.create({
  baseURL: `${BASE}/api`,
  timeout: 120_000,           // charts / SQL can take time
  headers: { 'Content-Type': 'application/json' },
});

// ── Types (mirror backend Pydantic models) ────────────────────────────────────

export interface ColumnInfo {
  name: string;
  dtype: string;
  sample_values: (string | number | null)[];
  null_count: number;
  unique_count: number;
}

export interface UploadResponse {
  session_id: string;
  file_name: string;
  table_name: string;
  row_count: number;
  file_size_mb: number;
  columns: ColumnInfo[];
  use_wasm: boolean;
  preview: Record<string, unknown>[];
  message: string;
}

export interface ColumnProfile {
  name: string;
  type: string;
  null_count: number;
  null_pct: number;
  distinct_count: number;
  min?: number | string | null;
  max?: number | string | null;
  mean?: number | null;
  std?: number | null;
  median?: number | string | null;
  top_values?: Record<string, number>[] | null;
}

export interface QualityIssue {
  column: string | null;
  severity: 'high' | 'medium' | 'low';
  message: string;
}

export interface DatasetProfile {
  session_id: string;
  file_name: string;
  row_count: number;
  column_count: number;
  numeric_cols: string[];
  categorical_cols: string[];
  date_cols: string[];
  file_size_mb: number;
  use_wasm: boolean;
  column_profiles: ColumnProfile[];
  data_quality_score: number;
  issues: QualityIssue[];
  suggestions: string[];
}

export interface ChartSpec {
  type: 'bar' | 'line' | 'scatter' | 'pie' | 'area' | 'table';
  title: string;
  x_label?: string;
  y_label?: string;
  data: Record<string, unknown>[];
  insights?: string[];
}

export interface ChatResponse {
  session_id: string;
  intent: string;
  message: string;
  sql?: string;
  data?: Record<string, unknown>[];
  charts?: ChartSpec[];
  follow_up_questions?: string[];
  execution_time_ms?: number;
}

export interface QueryResponse {
  session_id: string;
  sql: string;
  rows: Record<string, unknown>[];
  row_count: number;
  columns: string[];
  execution_time_ms: number;
}

export interface HealthResponse {
  status: string;
  version: string;
  duckdb_version: string;
  active_sessions: number;
}

// ── API calls ─────────────────────────────────────────────────────────────────

/** Health-check */
export async function healthCheck(): Promise<HealthResponse> {
  const { data } = await client.get<HealthResponse>('/health');
  return data;
}

/** Upload a CSV file and start a session */
export async function uploadFile(file: File): Promise<UploadResponse> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await client.post<UploadResponse>('/upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

/** Get the full analytical profile for the current session */
export async function profileDataset(sessionId: string): Promise<DatasetProfile> {
  const { data } = await client.get<DatasetProfile>(`/profile/${sessionId}`);
  return data;
}

/** Send a natural-language chat message */
export async function sendChat(
  sessionId: string,
  message: string,
  history: { role: string; content: string }[] = [],
): Promise<ChatResponse> {
  const { data } = await client.post<ChatResponse>('/chat', {
    session_id: sessionId,
    message,
    history,
  });
  return data;
}

/** Execute raw SQL against the session's DuckDB table */
export async function executeQuery(
  sessionId: string,
  sql: string,
): Promise<QueryResponse> {
  const { data } = await client.post<QueryResponse>('/query', {
    session_id: sessionId,
    sql,
  });
  return data;
}
