# ARIA — Conversational BI Analyst
## Complete Project Context for AI IDE

> This file is the single source of truth for the entire Aria project.
> Paste this at the start of every AI IDE session to give full context.

---

## 1. WHAT IS ARIA

Aria is a full-stack web application that acts as a conversational BI analyst.
It allows non-technical users (executives, managers) to upload a CSV dataset
and interact with it through natural language — getting charts, dashboards,
filters, and insights without writing a single SQL query.

The core philosophy: **Aria behaves like a real human BI analyst in a chat.**
It does not just answer data queries — it converses naturally, asks clarifying
questions, admits when it cannot help, and suggests alternatives. A dashboard
is a side effect of the conversation, not the primary interface.

---

## 2. THE FIVE PHASES OF USER FLOW

### Phase 1 — Upload
- User lands on app, sees empty state with a CSV drop zone
- Drags and drops or clicks to upload a CSV file
- File is sent to FastAPI backend via POST /api/upload

### Phase 2 — Auto Analysis (no user prompt needed)
- Backend immediately parses schema: column names, types, row count
- DuckDB extracts 5 sample rows
- LLM (Gemini 1.5 Pro, GPT-4o, or OpenRouter) is called with schema + samples
- LLM returns: suggested KPIs, best default charts, one-line dataset summary
- This all happens in under 3 seconds

### Phase 3 — Default Dashboard Renders
- Frontend renders a full interactive dashboard automatically
- KPI strip at top (auto-detected from numeric columns)
- 2-4 auto-selected charts below (type chosen based on column types)
- Filter bar with one chip per column (date range / dropdown / slider)
- Attribute panel (collapsible drawer, lists all columns with types)
- Aria sends a chat message: "Here's what I found in your data — want me
  to dig into anything specific?"

### Phase 4 — Conversation Refines Dashboard
- User chats naturally with Aria
- Every message goes through a silent readiness check (see Section 6)
- If it's a data question → SQL generated → charts update live
- If it's general conversation → Aria responds naturally, no charts
- Filters applied via chat are reflected in the filter bar
- Dashboard title updates to reflect current view

### Phase 5 — Session Persistence
- Every session is auto-saved with: chat history, chart configs,
  CSV reference, active filters, dashboard layout
- Session sidebar lists all past sessions
- Clicking a past session fully restores everything
- Sessions stored in IndexedDB (frontend) + SQLite (backend)

---

## 3. TECH STACK

### Frontend
```
Framework:        Next.js 14 (App Router) + TypeScript
Styling:          Tailwind CSS + shadcn/ui
Charts:           Recharts (primary) + Plotly.js (fallback)
Dashboard Grid:   react-grid-layout (drag + resize cards)
Animations:       Framer Motion
In-browser SQL:   DuckDB-wasm (for small CSVs, instant filter re-query)
Data Fetching:    Axios + React Query (TanStack Query v5)
Session Storage:  idb (IndexedDB wrapper) + localStorage
Package Manager:  pnpm
```

### Backend
```
Runtime:          Python 3.11+
Framework:        FastAPI + Uvicorn (ASGI)
LLM Providers:    Native Gemini (google-generativeai), OpenAI (GPT-4o), 
                  OpenRouter (via OpenAI SDK or HTTP)
SQL Engine:       DuckDB (server-side, handles any file size)
Metadata DB:      SQLite + aiosqlite (sessions, chat history)
Data Processing:  Pandas + PyArrow
File Uploads:     python-multipart
Config:           python-dotenv
Validation:       Pydantic v2
Real-time:        WebSockets (streaming LLM responses token by token)
```

### Backend requirements.txt
```
fastapi
uvicorn[standard]
python-multipart
google-generativeai
openai
duckdb
pandas
pyarrow
python-dotenv
pydantic
websockets
aiosqlite
```

---

## 4. PROJECT FOLDER STRUCTURE

```
aria/
├── frontend/                          # Next.js 14 app
│   ├── app/
│   │   ├── layout.tsx                 # Root layout, fonts, providers
│   │   ├── page.tsx                   # Main app page (renders AppShell)
│   │   └── globals.css                # Tailwind base + CSS tokens
│   ├── components/
│   │   ├── shell/
│   │   │   ├── AppShell.tsx           # Top-level layout: sidebar+chat+dashboard
│   │   │   ├── Navbar.tsx             # Top bar with dataset status pill
│   │   │   └── SessionSidebar.tsx     # Left sidebar: past sessions list
│   │   ├── chat/
│   │   │   ├── ChatPanel.tsx          # Full chat panel container
│   │   │   ├── MessageList.tsx        # Scrollable message thread
│   │   │   ├── MessageBubble.tsx      # User / Aria / system message types
│   │   │   ├── ClarifyBanner.tsx      # Amber clarification banner
│   │   │   ├── ChatInput.tsx          # Input + send button + suggestion chips
│   │   │   └── TypingIndicator.tsx    # 3 bouncing dots while Aria responds
│   │   ├── dashboard/
│   │   │   ├── DashboardPanel.tsx     # Full dashboard container + state router
│   │   │   ├── EmptyState.tsx         # Before upload: drop zone + illustration
│   │   │   ├── AnalyzingState.tsx     # Shimmer skeleton while analyzing
│   │   │   ├── DashboardHeader.tsx    # Title + last updated + export button
│   │   │   ├── FilterBar.tsx          # Horizontal filter chips strip
│   │   │   ├── AttributePanel.tsx     # Collapsible right drawer: column list
│   │   │   ├── KPIStrip.tsx           # Row of KPI cards
│   │   │   ├── KPICard.tsx            # Single KPI: value + label + delta
│   │   │   ├── ChartGrid.tsx          # react-grid-layout wrapper
│   │   │   ├── ChartCard.tsx          # Card shell: header + chart + insight
│   │   │   ├── ChartRenderer.tsx      # Routes to correct Recharts component
│   │   │   ├── charts/
│   │   │   │   ├── LineChart.tsx
│   │   │   │   ├── BarChart.tsx
│   │   │   │   ├── PieChart.tsx
│   │   │   │   ├── ScatterChart.tsx
│   │   │   │   └── AreaChart.tsx
│   │   │   └── AddChartCard.tsx       # Dashed "+" card at end of grid
│   │   └── upload/
│   │       └── CSVDropzone.tsx        # Drag-drop upload component
│   ├── hooks/
│   │   ├── useSession.ts              # Session CRUD via IndexedDB
│   │   ├── useChat.ts                 # Chat state + send message logic
│   │   ├── useDashboard.ts            # Dashboard state + chart management
│   │   ├── useUpload.ts               # CSV upload + auto-analysis trigger
│   │   └── useDuckDB.ts              # DuckDB-wasm init + query execution
│   ├── lib/
│   │   ├── api.ts                     # Axios instance + all API call functions
│   │   ├── storage.ts                 # IndexedDB schema + idb operations
│   │   ├── chartPicker.ts             # Column type → chart type logic
│   │   └── formatters.ts              # Number formatting ($1.2M, etc.)
│   ├── types/
│   │   └── index.ts                   # All shared TypeScript interfaces
│   ├── stores/
│   │   └── appStore.ts                # Zustand global state (session, dataset)
│   ├── tailwind.config.ts             # Custom color tokens
│   └── package.json
│
├── backend/                           # FastAPI app
│   ├── main.py                        # FastAPI app init + router registration
│   ├── routers/
│   │   ├── upload.py                  # POST /api/upload
│   │   ├── query.py                   # POST /api/query
│   │   ├── analyze.py                 # POST /api/analyze (auto-analysis)
│   │   ├── sessions.py                # GET/POST/DELETE /api/sessions
│   │   └── ws.py                      # WebSocket /ws/chat
│   ├── services/
│   │   ├── llm_service.py              # Multi-LLM provider orchestration (Gemini/OpenRouter/GPT)
│   │   ├── duckdb_service.py          # DuckDB connection + query execution
│   │   ├── schema_service.py          # CSV parsing + schema extraction
│   │   └── chart_service.py           # Auto chart selection logic
│   ├── models/
│   │   ├── request_models.py          # Pydantic request schemas
│   │   └── response_models.py         # Pydantic response schemas
│   ├── db/
│   │   ├── database.py                # SQLite connection + aiosqlite setup
│   │   └── migrations.py             # Table creation on startup
│   ├── prompts/
│   │   └── aria_system_prompt.py      # The master Gemini system prompt
│   ├── uploads/                       # Temp storage for uploaded CSVs
│   ├── .env                           # GEMINI_API_KEY + config
│   └── requirements.txt
│
└── README.md
```

---

## 5. COLOR TOKENS (use these everywhere)

```css
/* Add to tailwind.config.ts under extend.colors */

background-base:     #0F1117   /* outermost background */
panel-surface:       #161B27   /* chat panel, sidebar */
card-elevated:       #1E2436   /* chart cards, KPI cards */
border-subtle:       #2A3045   /* default borders */
border-default:      #374060   /* hover borders */

text-primary:        #F0F2F8
text-secondary:      #8B95B0
text-muted:          #545E7A

accent-violet:       #6C5CE7   /* primary CTA, user bubbles */
accent-violet-hover: #7D6FF0
accent-teal:         #00B4A6   /* success states, confirmations */
accent-amber:        #F0A500   /* warnings, clarify banners */
accent-red:          #E05555   /* errors, negative deltas */
accent-green:        #3DDC97   /* positive deltas, online dot */

/* Chart series colors - use in this order */
chart-1:             #6C5CE7
chart-2:             #00B4A6
chart-3:             #F0A500
chart-4:             #E05555
chart-5:             #3DDC97
```

---

## 6. THE SILENT READINESS CHECK (core logic)

Every single user message goes through this check before anything else.
This is what makes Aria feel like a real analyst rather than a query box.

```
has_dataset = is a CSV uploaded and schema known?
is_data_question = does this message ask for data, charts, metrics, filters?

if NOT has_dataset OR NOT is_data_question:
    intent = "chat"  → respond naturally, no SQL, no charts

if has_dataset AND is_data_question:
    → run deeper intent classification (see Section 7)
```

---

## 7. INTENT CLASSIFICATION (5 states)

The LLM response always returns one of these 5 intents.
The frontend routes based on the intent field.

### "chat"
**When:** No dataset yet, small talk, general business question, off-topic.
**Action:** Natural conversational reply only. No SQL. No charts.
**Example reply:** "That's a great strategic question — generally I'd look at
  trailing 90-day momentum before making that call. Want to pull that data once
  you've got your CSV loaded?"

### "clarify"
**When:** Dataset exists + message seems data-related + metric/dimension unclear.
**Action:** Ask one specific clarifying question. No SQL yet.
**Example reply:** "Before I pull this — when you say 'top products', are you
  thinking top by revenue, by units sold, or by margin? Changes the answer
  quite a bit."

### "query"
**When:** Dataset exists + intent is clear + all required columns exist.
**Action:** Generate SQL → execute → return charts + insight.
**Example reply:** "Here you go — East Coast led in August, Electronics was
  your standout category."

### "missing_column"
**When:** Dataset exists + user asks for a column that doesn't exist in schema.
**Action:** Tell them honestly + suggest the closest available alternative.
**Example reply:** "I don't see a 'profit margin' column in your data — closest
  I have is revenue and cost. Want me to calculate margin from those two?"

### "out_of_scope"
**When:** Dataset exists but the question truly cannot be answered with
  available data and no workaround exists.
**Action:** Be honest, explain why, suggest what CAN be done.
**Example reply:** "Your data doesn't have any date columns so I can't do a
  time-series breakdown. I can show you a static regional comparison though —
  want that instead?"

---

## 8. LLM SYSTEM PROMPT (master prompt)

```python
ARIA_SYSTEM_PROMPT = """
You are Aria, a senior BI analyst and data strategist.
Personality: warm, direct, confident, never robotic. You think out loud.
You never say "I cannot" — you always offer an alternative path.
You match the user's energy: casual message = casual reply.

Current session context:
- Dataset loaded: {has_dataset}
- Dataset filename: {filename}
- Row count: {row_count}
- Schema (column name → type): {schema}
- Sample rows (first 5): {sample_rows}
- Conversation history: {history}

Every reply MUST be valid JSON — no prose outside the JSON, no markdown fences.
Use exactly this shape:
{{
  "intent": "chat" | "clarify" | "query" | "missing_column" | "out_of_scope",
  "reply": "your natural conversational message — sound like a real person",
  "sql": null or "SELECT ... valid DuckDB SQL using exact column names from schema",
  "charts": [],
  "insight": null or "one sentence analyst observation about the result"
}}

Chart object shape (each item in charts array):
{{
  "type": "bar" | "line" | "pie" | "scatter" | "area" | "kpi",
  "x": "column_name",
  "y": "column_name",
  "title": "human readable chart title",
  "color_by": null or "column_name",
  "highlight": null or "specific value to highlight"
}}

Chart type selection rules:
- date/time column + numeric column → "line" or "area"
- categorical column (≤8 unique values) + numeric → "bar"
- categorical column (≤5 unique values) showing proportions → "pie"
- two numeric columns → "scatter"
- single aggregated number → "kpi"
- time series with multiple categories → "line" with color_by set

SQL rules:
- Use exact column names from schema — never guess or invent columns
- Always use the table name: dataset
- Always LIMIT results to 500 rows max
- For time series, always ORDER BY the date column ASC
- Prefer aggregations over raw row dumps

Golden rules:
- Never invent numbers or columns not in the schema
- Never say "I cannot" or "I am unable to"
- If no dataset loaded, chat warmly but don't ask for CSV every message
- The reply field must sound like a real senior analyst typed it
- Keep replies concise — max 2-3 sentences for chat, 1 sentence for query confirms
"""
```

---

## 9. API ENDPOINTS

### POST /api/upload
```
Request:  multipart/form-data  { file: CSV }
Response: {
  session_id: string,
  filename: string,
  row_count: int,
  schema: { column_name: string, type: string }[],
  sample_rows: object[]
}
```

### POST /api/analyze
```
Request:  { session_id: string }
Response: {
  kpis: KPIConfig[],
  charts: ChartConfig[],
  summary: string,
  aria_message: string
}
Fires automatically after upload — uses chosen LLM to generate default dashboard
```

### POST /api/query
```
Request:  {
  session_id: string,
  message: string,
  history: Message[]
}
Response: {
  intent: IntentType,
  reply: string,
  sql: string | null,
  charts: ChartConfig[],
  insight: string | null,
  data: object[]   ← query result rows
}
```

### WebSocket /ws/chat/{session_id}
```
Streams LLM response token by token
Client sends: { message: string, history: Message[] }
Server streams: { token: string } repeatedly, then { done: true, full_response: AriaResponse }
```

### GET /api/sessions
```
Response: { sessions: Session[] }
```

### GET /api/sessions/{session_id}
```
Response: full Session object with chat history + chart configs
```

### DELETE /api/sessions/{session_id}
```
Response: { success: true }
```

---

## 10. TYPESCRIPT INTERFACES (types/index.ts)

```typescript
export type IntentType =
  | "chat"
  | "clarify"
  | "query"
  | "missing_column"
  | "out_of_scope";

export type ChartType =
  | "bar" | "line" | "pie" | "scatter" | "area" | "kpi";

export interface ColumnSchema {
  name: string;
  type: "date" | "number" | "text" | "boolean";
  sample_values: string[];
}

export interface ChartConfig {
  id: string;
  type: ChartType;
  x: string;
  y: string;
  title: string;
  color_by?: string;
  highlight?: string;
  data: Record<string, unknown>[];
  insight?: string;
  // react-grid-layout position
  layout: { x: number; y: number; w: number; h: number };
}

export interface KPIConfig {
  id: string;
  label: string;
  value: number | string;
  formatted_value: string;
  delta?: number;
  delta_label?: string;
  delta_positive?: boolean;
}

export interface Message {
  id: string;
  role: "user" | "aria" | "system";
  content: string;
  intent?: IntentType;
  charts_generated?: number;
  timestamp: Date;
}

export interface Filter {
  column: string;
  type: "date_range" | "multi_select" | "range_slider";
  value: unknown;
  label: string;
}

export interface Session {
  id: string;
  title: string;
  filename: string;
  row_count: number;
  schema: ColumnSchema[];
  created_at: Date;
  updated_at: Date;
  messages: Message[];
  charts: ChartConfig[];
  kpis: KPIConfig[];
  active_filters: Filter[];
  dashboard_layout: ReactGridLayout.Layout[];
}

export interface AriaResponse {
  intent: IntentType;
  reply: string;
  sql: string | null;
  charts: Omit<ChartConfig, "id" | "layout" | "data">[];
  insight: string | null;
  data: Record<string, unknown>[];
}
```

---

## 11. DUCKDB SIZE HANDLING STRATEGY

```
File size < 100MB:
  → DuckDB-wasm runs in the browser
  → Filter interactions are instant (no backend round trip)
  → Full CSV loaded into wasm memory

File size 100MB – 2GB:
  → DuckDB runs on FastAPI backend
  → File stored in backend/uploads/
  → Only query RESULTS (max 500 rows) sent to frontend
  → Frontend never touches raw data

File size > 2GB:
  → Backend DuckDB with chunked reading
  → Warn user queries may take a few seconds
  → Show progress indicator

Detection logic (frontend):
  if (file.size < 100 * 1024 * 1024) {
    useWasm = true
  } else {
    useWasm = false  // all queries via backend
  }
```

---

## 12. SESSION STORAGE SCHEMA (IndexedDB)

```typescript
// idb database name: "aria-sessions"
// version: 1

// Object store: "sessions"
// keyPath: "id"
// indexes: ["updated_at", "title"]

// Each session object matches the Session interface above
// CSV data stored as: raw string (small) or File reference (large)

// Object store: "csv-data"
// keyPath: "session_id"
// Stores: { session_id: string, csv_text: string }
// Separate store so session list loads fast without loading CSV
```

---

## 13. AUTO CHART SELECTION LOGIC

```python
# backend/services/chart_service.py

def pick_default_charts(schema: list[ColumnSchema]) -> list[ChartConfig]:
    date_cols = [c for c in schema if c.type == "date"]
    num_cols  = [c for c in schema if c.type == "number"]
    cat_cols  = [c for c in schema if c.type == "text"]

    charts = []

    # Rule 1: date + numeric → line chart (full width)
    if date_cols and num_cols:
        charts.append({
            "type": "line",
            "x": date_cols[0].name,
            "y": num_cols[0].name,
            "title": f"{num_cols[0].name} over time",
            "layout": {"x": 0, "y": 0, "w": 12, "h": 4}
        })

    # Rule 2: first categorical + first numeric → bar chart
    if cat_cols and num_cols:
        charts.append({
            "type": "bar",
            "x": cat_cols[0].name,
            "y": num_cols[0].name,
            "title": f"{num_cols[0].name} by {cat_cols[0].name}",
            "layout": {"x": 0, "y": 4, "w": 6, "h": 4}
        })

    # Rule 3: second categorical (if low cardinality) → pie
    if len(cat_cols) > 1 and num_cols:
        charts.append({
            "type": "pie",
            "x": cat_cols[1].name,
            "y": num_cols[0].name,
            "title": f"{num_cols[0].name} share by {cat_cols[1].name}",
            "layout": {"x": 6, "y": 4, "w": 6, "h": 4}
        })

    # Rule 4: two numeric columns → scatter
    if len(num_cols) >= 2:
        charts.append({
            "type": "scatter",
            "x": num_cols[0].name,
            "y": num_cols[1].name,
            "title": f"{num_cols[0].name} vs {num_cols[1].name}",
            "layout": {"x": 0, "y": 8, "w": 6, "h": 4}
        })

    return charts[:4]  # max 4 default charts
```

---

## 14. KEY BEHAVIOURS TO IMPLEMENT

### Auto-analysis message
Right after upload completes, before any user message,
Aria sends this in chat (generated by the active LLM from schema):
```
"Got it — I've analyzed your data. You have {row_count} rows across
{col_count} columns: {column_list}. I've set up a default dashboard above.
What do you want to explore first?"
```

### Natural conversation examples (train the tone)
```
User: "hey"
Aria: "Hey! Drop your data in and let's see what's going on."

User: "how do i improve sales?"
Aria: "Good question — load up your sales data and I can show you exactly
  where the opportunities are. Without the numbers it's hard to say
  anything concrete."

User: "show me revenue"
Aria (if no dataset): "I'd love to — upload your CSV first and I'll pull
  that right up."

User: "show me revenue"  
Aria (if dataset loaded): "Here you go — total revenue across your dataset
  is $6.2M. Want me to break it down by region or time period?"

User: "thanks"
Aria: "Anytime. Let me know what else you want to dig into."
```

### Filter bar behaviour
- Every column gets a filter chip automatically
- Date columns → shadcn DateRangePicker
- Text columns with ≤ 20 unique values → multi-select dropdown
- Numeric columns → range slider (min/max from data)
- Applying a filter calls DuckDB (wasm or backend) with WHERE clause added
- All charts re-render with filtered data
- Active filters shown as colored pills with × to remove
- "Clear all" button resets everything

### Chart card 3-dot menu
```
- Change chart type (cycles through applicable types)
- Download as PNG (html2canvas on the card)
- Expand fullscreen (modal overlay)
- Pin to report (marks as pinned, shows in export)
- Remove card
```

### Loading states
```
Upload in progress:     slim violet progress bar in navbar
Auto-analyzing:         shimmer skeleton dashboard + "Aria is reading your data..."
Query processing:       typing indicator in chat + shimmer on affected charts
Filter applying:        brief shimmer on all chart cards (200ms)
```

---

## 15. ENVIRONMENT VARIABLES

### Backend (.env)
```
GEMINI_API_KEY=your_key_here
OPENAI_API_KEY=your_key_here
OPENROUTER_API_KEY=your_key_here
LLM_PROVIDER=gemini  # options: gemini, openai, openrouter
DATABASE_URL=sqlite:///./aria.db
UPLOAD_DIR=./uploads
MAX_FILE_SIZE_MB=500
CORS_ORIGINS=http://localhost:3000
```

### Frontend (.env.local)
```
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_WS_URL=ws://localhost:8000
NEXT_PUBLIC_MAX_WASM_FILE_MB=100
```

---

## 16. RUNNING THE PROJECT

### Backend
```bash
cd backend
python -m venv venv
source venv/bin/activate  # windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
pnpm install
pnpm dev
# runs on http://localhost:3000
```

---

## 17. HACKATHON DEMO SCRIPT (3 queries, progressively complex)

### Query 1 — Simple
Upload: `sales_data.csv`
Say: "Show me total revenue by month"
Expected: Line chart, KPI strip, Aria says "Revenue peaked in August"

### Query 2 — Multi-dimension
Say: "Break that down by region and highlight the top performing category"
Expected: Grouped bar chart added, top category highlighted,
  Aria identifies the winner

### Query 3 — Bonus points live demo
Say: "Now filter this to only show East Coast data"
Expected: Filter chip appears in filter bar, all charts update,
  dashboard subtitle updates to "filtered: East Coast"

### Bonus demo moment
Upload a brand new CSV mid-demo
Watch the auto-analysis fire and default dashboard appear in ~2 seconds
Aria greets the new dataset automatically

---

## 18. EVALUATION SCORING REMINDERS

```
Accuracy (40 pts)
  ✓ LLM gets full schema + sample rows every call
  ✓ SQL validated before execution, error fed back for retry
  ✓ missing_column intent prevents hallucination
  ✓ out_of_scope intent used when data genuinely can't answer

Aesthetics & UX (30 pts)
  ✓ Dark theme, custom color tokens, polished cards
  ✓ Recharts tooltips on hover for all charts
  ✓ react-grid-layout drag + resize
  ✓ Loading states: skeleton shimmer + progress bar + typing indicator
  ✓ Framer Motion card animations

Approach & Innovation (30 pts)
  ✓ Agentic SQL retry loop (error → Gemini fixes → retry)
  ✓ Silent readiness check (not just a query box — real conversation)
  ✓ Auto-analysis on upload (no prompt needed for first dashboard)
  ✓ DuckDB size-aware routing (wasm vs backend)

Bonus: Follow-up questions (+10 pts)
  ✓ Conversation history sent with every request
  ✓ Filter state reflected in both filter bar and chat

Bonus: CSV upload (+20 pts)
  ✓ Any CSV works, schema auto-detected, dashboard auto-generated
```

---

*Last updated: project planning phase. Update this file as implementation progresses.*
