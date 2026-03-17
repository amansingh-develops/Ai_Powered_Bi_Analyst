'use client';

import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BarChart3, LineChart, PieChart, ScatterChart, Table2,
  Database, TrendingUp, ChevronRight, Loader2, Maximize2, X, Pin, Trash2,
} from 'lucide-react';
import type { PlotParams } from 'react-plotly.js';
import { executeQuery, profileDataset } from '@/lib/api';
import { useAriaStore } from '@/lib/store';
import type { ChartSpec } from '@/lib/api';
import FileUpload from './FileUpload';
import DataQualityPanel from './DataQualityPanel';

// Plotly loaded only in browser
const Plot = dynamic<PlotParams>(() => import('react-plotly.js'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 text-zinc-600 animate-spin" />
    </div>
  ),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const ICON_MAP: Record<string, React.ElementType> = {
  bar: BarChart3, line: LineChart, pie: PieChart,
  scatter: ScatterChart, area: TrendingUp, table: Table2,
};

function applyEqualsFiltersToSql(sql: string, filters: Record<string, string[]>) {
  const entries = Object.entries(filters).filter(([, vals]) => Array.isArray(vals) && vals.length > 0);
  if (entries.length === 0) return sql;

  const clause = entries
    .map(([col, vals]) => {
      const escaped = vals.map((v) => v.replace(/'/g, "''"));
      const list = escaped.map((v) => `'${v}'`).join(', ');
      return `"${col}" IN (${list})`;
    })
    .join(' AND ');

  // Insert WHERE before GROUP BY / ORDER BY / LIMIT if present.
  const upper = sql.toUpperCase();
  const hasWhere = upper.includes(' WHERE ');
  const insertAt = (() => {
    const idxs = [
      upper.indexOf(' GROUP BY '),
      upper.indexOf(' ORDER BY '),
      upper.indexOf(' LIMIT '),
    ].filter((i) => i >= 0);
    return idxs.length ? Math.min(...idxs) : sql.length;
  })();

  if (hasWhere) {
    return sql.slice(0, insertAt) + ` AND ${clause} ` + sql.slice(insertAt);
  }
  return sql.slice(0, insertAt) + ` WHERE ${clause} ` + sql.slice(insertAt);
}

function chartToPlotlyData(spec: ChartSpec): PlotParams['data'] {
  const type = spec.type;
  const rows = spec.data as Record<string, string | number>[];

  if (!rows.length) return [];

  const keys = Object.keys(rows[0]);
  // Prefer the LLM-supplied labels; fall back to positional columns
  const xKey = (spec.x_label && keys.includes(spec.x_label)) ? spec.x_label : keys[0];
  const yKey = (spec.y_label && keys.includes(spec.y_label)) ? spec.y_label : (keys[1] ?? keys[0]);

  // For BI readability, prefer sorted bars when possible
  const sortable = type === 'bar' && rows.every((r) => typeof r[yKey] === 'number');
  const sortedRows = sortable
    ? [...rows].sort((a, b) => Number(b[yKey]) - Number(a[yKey]))
    : rows;

  const x = sortedRows.map((r) => r[xKey]);
  const y = sortedRows.map((r) => r[yKey]);

  if (type === 'pie') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return [{
      type: 'pie',
      labels: x as any,
      values: y as any,
      hole: 0.35,
      textinfo: 'label+percent',
      hovertemplate: `<b>%{label}</b><br>%{value:,} (%{percent})<extra></extra>`,
    } as any];
  }
  if (type === 'scatter') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return [{
      type: 'scatter',
      mode: 'markers',
      x,
      y,
      marker: { size: 9, opacity: 0.75, color: '#06b6d4' },
      hovertemplate: `<b>%{x}</b><br>%{y:,}<extra></extra>`,
    } as any];
  }
  if (type === 'area') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return [{
      type: 'scatter',
      mode: 'lines',
      fill: 'tozeroy',
      x,
      y,
      line: { width: 2, color: '#8b5cf6' },
      hovertemplate: `<b>%{x}</b><br>%{y:,}<extra></extra>`,
    } as any];
  }
  if (type === 'line') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return [{
      type: 'scatter',
      mode: 'lines+markers',
      x,
      y,
      line: { width: 2, color: '#10b981' },
      marker: { size: 6, opacity: 0.9 },
      hovertemplate: `<b>%{x}</b><br>%{y:,}<extra></extra>`,
    } as any];
  }
  if (type === 'table') {
    return [
      {
        type: 'table',
        header: { values: keys, fill: { color: '#27272a' }, font: { color: '#a1a1aa', size: 11 } },
        cells: {
          values: keys.map((k) => rows.map((r) => r[k])),
          fill: { color: '#18181b' },
          font: { color: '#d4d4d8', size: 11 },
        },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
    ];
  }
  // bar (default)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return [{
    type: 'bar',
    x: x as any,
    y: y as any,
    text: (y as any[]).map((v) => (typeof v === 'number' ? v.toLocaleString() : String(v))),
    textposition: 'outside',
    cliponaxis: false,
    hovertemplate: `<b>%{x}</b><br>%{y:,}<extra></extra>`,
    marker: { color: '#6366f1' },
  } as any];
}

const PLOT_LAYOUT: PlotParams['layout'] = {
  autosize: true,
  paper_bgcolor: 'transparent',
  plot_bgcolor: 'transparent',
  font: { family: 'Inter, sans-serif', color: '#a1a1aa', size: 11 },
  margin: { t: 36, r: 16, b: 48, l: 48 },
  xaxis: { gridcolor: '#27272a', zerolinecolor: '#3f3f46', tickfont: { size: 10 } },
  yaxis: { gridcolor: '#27272a', zerolinecolor: '#3f3f46', tickfont: { size: 10 } },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  colorway: ['#6366f1', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ef4444'] as any,
  legend: { bgcolor: 'transparent', font: { color: '#a1a1aa' } },
};

// ── Chart Card ────────────────────────────────────────────────────────────────

function ChartCard({
  spec,
  index,
  onMaximize,
}: {
  spec: ChartSpec;
  index: number;
  onMaximize: (s: ChartSpec) => void;
}) {
  const Icon = ICON_MAP[spec.type] ?? BarChart3;
  const plotData = useMemo(() => chartToPlotlyData(spec), [spec]);

  const layout: Partial<Plotly.Layout> = useMemo(() => {
    const base: Partial<Plotly.Layout> = {
      ...PLOT_LAYOUT,
      title: { text: '' }, // title shown separately
    };

    // If bar values are very close, auto-zoom y-axis to make differences readable.
    // This is common in "top N" comparisons where counts are similar.
    if (spec.type === 'bar' && spec.data?.length) {
      const rows = spec.data as Record<string, unknown>[];
      const keys = Object.keys(rows[0] ?? {});
      const yKey = (spec.y_label && keys.includes(spec.y_label)) ? spec.y_label : (keys[1] ?? keys[0]);
      const ys = rows
        .map((r) => r[yKey])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

      if (ys.length >= 2) {
        const min = Math.min(...ys);
        const max = Math.max(...ys);
        const spread = max > 0 ? (max - min) / max : 0;
        if (spread > 0 && spread < 0.06) {
          // Keep a small padding; do NOT start at 0 in this case.
          const pad = (max - min) * 0.25 || max * 0.01;
          base.yaxis = {
            ...base.yaxis,
            rangemode: 'normal',
            range: [Math.max(0, min - pad), max + pad],
          };
          base.margin = { ...(base.margin ?? {}), t: 44, b: 56, l: 56, r: 20 };
        } else {
          base.margin = { ...(base.margin ?? {}), t: 44, b: 56, l: 56, r: 20 };
        }
      }
    }

    return base;
  }, [spec]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.07 }}
      className="bg-zinc-900/60 border border-zinc-800/60 rounded-2xl overflow-hidden"
    >
      {/* Card header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800/40">
        <Icon className="w-4 h-4 text-indigo-400 shrink-0" />
        <h3 className="text-sm font-semibold text-zinc-200 truncate flex-1">{spec.title}</h3>
        <span className="text-[10px] text-zinc-600 uppercase tracking-wider">{spec.type}</span>
        <button
          onClick={() => onMaximize(spec)}
          className="ml-1 inline-flex items-center justify-center w-7 h-7 rounded-md border border-zinc-800/70 bg-zinc-950/30 hover:bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 transition-colors"
          title="Maximize"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Plot */}
      <div className="px-2 py-2">
        <Plot
          data={plotData}
          layout={{ ...layout, width: undefined, height: 260 }}
          config={{ displayModeBar: false, responsive: true }}
          style={{ width: '100%', height: 260 }}
          useResizeHandler
        />
      </div>

      {/* Insights */}
      {spec.insights?.length ? (
        <div className="px-4 pb-3">
          {spec.insights.slice(0, 2).map((ins) => (
            <div key={ins} className="flex items-start gap-1.5 mt-1">
              <ChevronRight className="w-3 h-3 text-indigo-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-zinc-500 leading-snug">{ins}</p>
            </div>
          ))}
        </div>
      ) : null}
    </motion.div>
  );
}

// ── Stats strip (dataset info) ────────────────────────────────────────────────

function DatasetStats() {
  const uploadMeta = useAriaStore((s) => s.uploadMeta);
  const profile    = useAriaStore((s) => s.profile);
  const sessionId  = useAriaStore((s) => s.sessionId);

  const [sql, setSql] = useState('');
  const [queryResult, setQueryResult] = useState<Record<string, unknown>[] | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const runQuery = async () => {
    if (!sql.trim() || !sessionId) return;
    setIsRunning(true);
    setQueryError(null);
    try {
      const resp = await executeQuery(sessionId, sql);
      setQueryResult(resp.rows);
    } catch (err: unknown) {
      setQueryError(err instanceof Error ? err.message : 'Query failed');
    } finally {
      setIsRunning(false);
    }
  };

  if (!uploadMeta) return null;

  return (
    <>
      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {[
          { label: 'Rows', value: uploadMeta.row_count.toLocaleString() },
          { label: 'Columns', value: uploadMeta.columns.length },
          { label: 'File size', value: `${uploadMeta.file_size_mb.toFixed(1)} MB` },
          { label: 'Quality', value: profile ? `${Math.round(profile.data_quality_score)}%` : '—' },
        ].map((s) => (
          <div key={s.label} className="bg-zinc-900/60 border border-zinc-800/60 rounded-xl p-3">
            <p className="text-xs text-zinc-500">{s.label}</p>
            <p className="text-xl font-bold text-zinc-100 mt-0.5">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Quick SQL runner */}
      <div className="mb-6 bg-zinc-900/60 border border-zinc-800/60 rounded-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800/40">
          <Database className="w-4 h-4 text-indigo-400" />
          <span className="text-sm font-semibold text-zinc-200">Quick SQL</span>
        </div>
        <div className="p-4 flex flex-col gap-2">
          <textarea
            rows={3}
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            placeholder={`SELECT * FROM ${uploadMeta.table_name} LIMIT 10`}
            className="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-300 placeholder:text-zinc-700 outline-none focus:border-indigo-500/50 resize-none"
          />
          <button
            onClick={runQuery}
            disabled={isRunning || !sql.trim()}
            className="self-end flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white text-xs px-3 py-1.5 rounded-lg transition-colors"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
            Run query
          </button>
          {queryError && (
            <p className="text-xs text-rose-400">{queryError}</p>
          )}
          {queryResult && (
            <div className="overflow-x-auto max-h-48 mt-1">
              <table className="text-[11px] w-full">
                <thead>
                  <tr className="border-b border-zinc-800">
                    {Object.keys(queryResult[0] ?? {}).map((k) => (
                      <th key={k} className="text-left py-1 px-2 text-zinc-500 font-medium">{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {queryResult.slice(0, 20).map((row, i) => (
                    <tr key={i} className="border-b border-zinc-900 hover:bg-zinc-900/40">
                      {Object.values(row).map((v, j) => (
                        <td key={j} className="py-1 px-2 text-zinc-400 font-mono whitespace-nowrap">
                          {String(v ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function DashboardArea() {
  const sessionId       = useAriaStore((s) => s.sessionId);
  const dashboardCharts = useAriaStore((s) => s.dashboardCharts);
  const sheets          = useAriaStore((s) => s.sheets);
  const activeSheetId   = useAriaStore((s) => s.activeSheetId);
  const setActiveSheet  = useAriaStore((s) => s.setActiveSheet);
  const showOverview    = useAriaStore((s) => s.showOverview);
  const renameSheet     = useAriaStore((s) => s.renameSheet);
  const deleteSheet     = useAriaStore((s) => s.deleteSheet);
  const togglePinSheet  = useAriaStore((s) => s.togglePinSheet);
  const setSheetFilters = useAriaStore((s) => s.setSheetFilters);
  const uploadMeta      = useAriaStore((s) => s.uploadMeta);
  const dashboardFocusNonce = useAriaStore((s) => s.dashboardFocusNonce);
  const lastRefreshedAt = useAriaStore((s) => s.lastRefreshedAt);
  const setProfile      = useAriaStore((s) => s.setProfile);
  const setLastRefreshedAt = useAriaStore((s) => s.setLastRefreshedAt);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetsRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState<ChartSpec | null>(null);
  const [isFiltering, setIsFiltering] = useState(false);

  // ── Auto-refresh profile every 30 s ──────────────────────────────────────
  const refreshProfile = useCallback(async () => {
    if (!sessionId) return;
    try {
      const p = await profileDataset(sessionId);
      setProfile(p);
      setLastRefreshedAt(Date.now());
    } catch {
      // silently ignore refresh errors
    }
  }, [sessionId, setProfile, setLastRefreshedAt]);

  useEffect(() => {
    if (!sessionId) return;
    refreshProfile(); // initial load
    const timer = setInterval(refreshProfile, 30_000);
    return () => clearInterval(timer);
  }, [sessionId, refreshProfile]);

  // When a new sheet is created, bring the dashboard context into view
  useEffect(() => {
    if (!dashboardFocusNonce) return;
    const scroller = scrollerRef.current;
    const target = sheetsRef.current;
    if (!scroller || !target) return;

    // Scroll only the dashboard pane (not the window), so the right chat sidebar stays static.
    const top = target.offsetTop - 12;
    scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [dashboardFocusNonce]);

  function formatRefresh(ts: number | null) {
    if (!ts) return null;
    const diff = Math.round((Date.now() - ts) / 1000);
    if (diff < 5)  return 'just now';
    if (diff < 60) return `${diff}s ago`;
    return `${Math.round(diff / 60)}m ago`;
  }

  const activeSheet = useMemo(
    () => (activeSheetId ? sheets.find((s) => s.id === activeSheetId) : null),
    [sheets, activeSheetId],
  );

  const categoryOptions = useMemo(() => {
    // Simple MVP: if the dataset has a "category" column, show it as a filter option.
    // (This matches your example: movie/gaming/kids/etc.)
    const hasCategory = uploadMeta?.columns?.some((c) => c.name === 'category');
    if (!hasCategory || !sessionId) return [];
    return ['Gaming', 'Education', 'Vlogs', 'Tech Reviews', 'Music', 'Kids', 'Movies'];
  }, [uploadMeta, sessionId]);

  const runActiveSheetWithFilters = useCallback(async (filters: Record<string, string[]>) => {
    if (!activeSheet || !activeSheet.sql || !sessionId) return;
    setIsFiltering(true);
    try {
      const sql = applyEqualsFiltersToSql(activeSheet.sql, filters);
      const q = await executeQuery(sessionId, sql);
      // Reuse existing chart spec(s), just swap the data (MVP: first chart only)
      const charts = activeSheet.charts.length
        ? activeSheet.charts.map((c, i) => (i === 0 ? { ...c, data: q.rows } : c))
        : [{ type: 'table', title: activeSheet.title, data: q.rows }];

      // Update sheet filters + charts
      setSheetFilters(activeSheet.id, filters);
      // Re-write the sheet charts in-place via renameSheet trick? We don't have an updateSheet action yet,
      // so we update the dashboardCharts view directly for the active sheet.
      useAriaStore.setState((st) => ({
        sheets: st.sheets.map((sh) => (sh.id === activeSheet.id ? { ...sh, charts, filters } : sh)),
        dashboardCharts: charts,
      }));
    } finally {
      setIsFiltering(false);
    }
  }, [activeSheet, sessionId, setSheetFilters]);

  return (
    <div
      ref={scrollerRef}
      className="h-full overflow-y-auto px-6 py-6 scrollbar-thin scrollbar-thumb-zinc-800"
    >
      <AnimatePresence mode="wait">
        {!sessionId ? (
          /* ── No session: show upload ── */
          <motion.div
            key="upload"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="h-full"
          >
            <FileUpload />
          </motion.div>
        ) : (
          <motion.div
            key="dashboard"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            {/* Dataset stats + SQL runner */}
            <DatasetStats />

            {/* Sheets (each user question becomes a sheet) */}
            {sheets.length > 0 && (
              <div ref={sheetsRef} className="mb-4">
                <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-800">
                  <button
                    onClick={showOverview}
                    className={[
                      'shrink-0 text-xs px-3 py-1.5 rounded-full border transition-colors',
                      activeSheetId === null
                        ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200'
                        : 'bg-zinc-900/40 border-zinc-800/60 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700/70',
                    ].join(' ')}
                    title="Master dashboard overview"
                  >
                    Overview
                  </button>
                  {sheets.map((sh, idx) => {
                    const active = sh.id === activeSheetId;
                    return (
                      <button
                        key={sh.id}
                        onClick={() => setActiveSheet(sh.id)}
                        className={[
                          'shrink-0 text-xs px-3 py-1.5 rounded-full border transition-colors',
                          active
                            ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200'
                            : 'bg-zinc-900/40 border-zinc-800/60 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700/70',
                        ].join(' ')}
                        title={sh.question}
                      >
                        {sh.title || `Sheet ${idx + 1}`}
                      </button>
                    );
                  })}
                </div>

                {activeSheetId && activeSheet && (
                  <div className="mt-1 bg-zinc-900/40 border border-zinc-800/60 rounded-xl px-4 py-3">
                    <div className="flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-zinc-500">Sheet title</p>
                        <input
                          value={activeSheet.title}
                          onChange={(e) => renameSheet(activeSheet.id, e.target.value)}
                          className="mt-1 w-full bg-zinc-950/30 border border-zinc-800/60 rounded-lg px-3 py-2 text-sm text-zinc-200 outline-none focus:border-indigo-500/40"
                        />
                      </div>
                      <button
                        onClick={() => togglePinSheet(activeSheet.id)}
                        className={[
                          'mt-6 inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border transition-colors',
                          activeSheet.pinned
                            ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200'
                            : 'bg-zinc-950/30 border-zinc-800/60 text-zinc-500 hover:text-zinc-200',
                        ].join(' ')}
                        title="Pin to Overview"
                      >
                        <Pin className="w-3.5 h-3.5" />
                        {activeSheet.pinned ? 'Pinned' : 'Pin'}
                      </button>
                      <button
                        onClick={() => deleteSheet(activeSheet.id)}
                        className="mt-6 inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15 transition-colors"
                        title="Delete sheet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>

                    <p className="text-xs text-zinc-500 mt-3">Question</p>
                    <p className="text-sm text-zinc-200 mt-0.5">{activeSheet.question}</p>
                    <p className="text-xs text-zinc-500 mt-2">Answer</p>
                    <p className="text-sm text-zinc-200 mt-0.5">{activeSheet.answer}</p>

                    {/* Simple category filter (MVP) */}
                    {categoryOptions.length > 0 && activeSheet.sql && (
                      <div className="mt-3 flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-zinc-500 mr-1">Filter category:</span>
                        {categoryOptions.map((opt) => {
                          const active = (activeSheet.filters?.category ?? []).includes(opt);
                          return (
                            <button
                              key={opt}
                              onClick={() => {
                                const current = new Set(activeSheet.filters?.category ?? []);
                                if (current.has(opt)) current.delete(opt); else current.add(opt);
                                runActiveSheetWithFilters({ ...activeSheet.filters, category: Array.from(current) });
                              }}
                              className={[
                                'text-[11px] px-2.5 py-1 rounded-full border transition-colors',
                                active
                                  ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200'
                                  : 'bg-zinc-950/20 border-zinc-800/60 text-zinc-500 hover:text-zinc-200',
                              ].join(' ')}
                              title="Re-run this sheet with the filter"
                            >
                              {opt}
                            </button>
                          );
                        })}
                        {isFiltering && (
                          <span className="text-[11px] text-zinc-600 inline-flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            updating…
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Charts */}
            {activeSheetId === null ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {sheets
                  .filter((s) => s.pinned)
                  .map((s, i) => (s.charts[0] ? (
                    <ChartCard key={s.id} spec={s.charts[0]} index={i} onMaximize={setFullscreen} />
                  ) : null))}
                {sheets.filter((s) => s.pinned).length === 0 && (
                  <div className="flex flex-col items-center justify-center py-14 gap-2 text-center bg-zinc-900/30 border border-zinc-800/60 rounded-2xl">
                    <Pin className="w-6 h-6 text-zinc-700" />
                    <p className="text-sm text-zinc-600">Pin sheets to build your executive overview.</p>
                    <p className="text-xs text-zinc-700">Open a sheet and click “Pin”.</p>
                  </div>
                )}
              </div>
            ) : dashboardCharts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3 text-center">
                <BarChart3 className="w-10 h-10 text-zinc-800" />
                <p className="text-sm text-zinc-600 max-w-xs">
                  No charts yet — ask ARIA to visualize your data in the chat panel
                </p>
                <p className="text-xs text-zinc-700">
                  Try: <em>"Show me a bar chart of sales by region"</em>
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {dashboardCharts.map((spec, i) => (
                  <ChartCard key={`${spec.title}-${i}`} spec={spec} index={i} onMaximize={setFullscreen} />
                ))}
              </div>
            )}

            {/* Fullscreen modal */}
            {fullscreen && (
              <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6">
                <div className="w-full max-w-5xl bg-zinc-950 border border-zinc-800/70 rounded-2xl overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800/60">
                    <span className="text-sm font-semibold text-zinc-200 truncate flex-1">{fullscreen.title}</span>
                    <button
                      onClick={() => setFullscreen(null)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-zinc-800/70 bg-zinc-950/30 hover:bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 transition-colors"
                      title="Close"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="p-3">
                    <Plot
                      data={chartToPlotlyData(fullscreen)}
                      layout={{ ...PLOT_LAYOUT, width: undefined, height: 560 }}
                      config={{ displayModeBar: true, responsive: true }}
                      style={{ width: '100%', height: 560 }}
                      useResizeHandler
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Data quality panel (shown after profiling) */}
            <div className="mt-6">
              {/* Last-refreshed badge */}
              {lastRefreshedAt && (
                <p className="-mt-2 mb-2 text-[10px] text-zinc-700 text-right pr-1">
                  Profile refreshed {formatRefresh(lastRefreshedAt)}
                </p>
              )}
              <DataQualityPanel />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
