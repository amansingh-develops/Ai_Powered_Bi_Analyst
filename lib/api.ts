/**
 * lib/api.ts — typed client for the ARIA backend
 *
 * All functions talk to http://localhost:8000/api/*
 * Errors are thrown as plain Error objects with the server's detail message.
 */

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ColumnInfo {
  name: string;
  type: string;
}

export interface UploadResponse {
  session_id: string;
  file_name: string;
  table_name: string;
  columns: ColumnInfo[];
  row_count: number;
  file_size_mb: number;
  use_wasm: boolean;
  preview: Record<string, unknown>[];
}

export interface ChartConfig {
  type: "bar" | "line" | "pie" | "scatter" | "area" | "table";
  x_axis: string | null;
  y_axis: string | null;
  title: string | null;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
}

export interface ChatResponse {
  intent: string;
  message: string;
  sql_query: string | null;
  chart_config: ChartConfig | null;
  data: QueryResult | null;
  error: string | null;
}

export interface TopValue {
  value: string;
  count: number;
}

export interface ColumnProfile {
  name: string;
  type: string;
  null_count: number;
  null_pct: number;
  distinct_count: number;
  // numeric
  min?: number;
  max?: number;
  mean?: number;
  std?: number;
  median?: number;
  // categorical
  top_values?: TopValue[];
}

export interface DatasetProfile {
  session_id: string;
  file_name: string;
  row_count: number;
  column_count: number;
  numeric_cols: string[];
  categorical_cols: string[];
  date_cols: string[];
  use_wasm: boolean;
  file_size_mb: number;
  column_profiles: ColumnProfile[];
}

export interface SessionSummary {
  session_id: string;
  file_name: string;
  table_name: string;
  row_count: number;
  file_size_mb: number;
  use_wasm: boolean;
  column_count: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail ?? JSON.stringify(body);
    } catch {
      detail = await res.text();
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

// ── API Functions ─────────────────────────────────────────────────────────────

/** Upload a CSV file. Returns session metadata + 5-row preview. */
export async function uploadFile(file: File): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE_URL}/upload`, { method: "POST", body: form });
  return handleResponse<UploadResponse>(res);
}

/** Run full dataset profiling (Analyze button). */
export async function analyzeDataset(sessionId: string): Promise<DatasetProfile> {
  const res = await fetch(`${BASE_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: sessionId }),
  });
  return handleResponse<DatasetProfile>(res);
}

/**
 * Send a chat message. Optionally pass conversation history.
 * The server classifies intent, generates SQL if needed, and returns
 * a structured response with optional chart config + data.
 */
export async function sendMessage(
  message: string,
  sessionId: string | null,
  history: { role: string; content: string }[] = []
): Promise<ChatResponse> {
  const res = await fetch(`${BASE_URL}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: sessionId, message, history }),
  });
  return handleResponse<ChatResponse>(res);
}

/** Execute raw SQL against a session. */
export async function runQuery(
  sessionId: string,
  sql: string
): Promise<QueryResult> {
  const res = await fetch(`${BASE_URL}/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: sessionId, sql }),
  });
  return handleResponse<QueryResult>(res);
}

/** Fetch column schema for a session. */
export async function getSchema(sessionId: string) {
  const res = await fetch(`${BASE_URL}/schema/${sessionId}`);
  return handleResponse(res);
}

/** List all active sessions. */
export async function listSessions(): Promise<SessionSummary[]> {
  const res = await fetch(`${BASE_URL}/sessions`);
  return handleResponse<SessionSummary[]>(res);
}

/** Health check. */
export async function healthCheck() {
  const res = await fetch(`${BASE_URL}/health`);
  return handleResponse(res);
}
