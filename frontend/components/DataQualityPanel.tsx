'use client';

import { motion } from 'framer-motion';
import {
  ShieldCheck, AlertTriangle, Info, Lightbulb,
  Hash, Type, Calendar, Database,
} from 'lucide-react';
import { useAriaStore } from '@/lib/store';

// ── Helpers ───────────────────────────────────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 80) return 'text-emerald-400';
  if (score >= 55) return 'text-amber-400';
  return 'text-rose-400';
}

function scoreBg(score: number) {
  if (score >= 80) return 'bg-emerald-500/10 border-emerald-500/20';
  if (score >= 55) return 'bg-amber-500/10 border-amber-500/20';
  return 'bg-rose-500/10 border-rose-500/20';
}

function severityIcon(sev: string) {
  if (sev === 'high')   return <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />;
  if (sev === 'medium') return <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />;
  return <Info className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />;
}

function typeIcon(dtype: string) {
  const d = dtype.toUpperCase();
  if (d.includes('INT') || d.includes('FLOAT') || d.includes('DOUBLE') || d.includes('DECIMAL') || d.includes('NUMERIC'))
    return <Hash className="w-3 h-3 text-indigo-400" />;
  if (d.includes('DATE') || d.includes('TIME') || d.includes('TIMESTAMP'))
    return <Calendar className="w-3 h-3 text-cyan-400" />;
  return <Type className="w-3 h-3 text-zinc-500" />;
}

function nullBar(pct: number) {
  const color = pct >= 50 ? 'bg-rose-500' : pct >= 20 ? 'bg-amber-500' : 'bg-zinc-700';
  return (
    <div className="w-full h-1 rounded-full bg-zinc-800 overflow-hidden">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function DataQualityPanel() {
  const profile = useAriaStore((s) => s.profile);

  if (!profile) return null;

  const { data_quality_score, column_profiles, issues, suggestions } = profile;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="mb-6 space-y-4"
    >
      {/* ── Quality score header ── */}
      <div className={`flex items-center gap-4 rounded-2xl border p-4 ${scoreBg(data_quality_score)}`}>
        <ShieldCheck className={`w-8 h-8 shrink-0 ${scoreColor(data_quality_score)}`} />
        <div className="flex-1 min-w-0">
          <p className="text-xs text-zinc-500 mb-0.5">Data Quality Score</p>
          <div className="flex items-baseline gap-2">
            <span className={`text-3xl font-bold ${scoreColor(data_quality_score)}`}>
              {Math.round(data_quality_score)}
            </span>
            <span className="text-sm text-zinc-500">/ 100</span>
          </div>
        </div>
        <div className="text-right text-xs text-zinc-500 space-y-1">
          <p>{profile.column_count} columns</p>
          <p>{profile.numeric_cols.length} numeric</p>
          <p>{profile.categorical_cols.length} categorical</p>
          {profile.date_cols.length > 0 && <p>{profile.date_cols.length} date</p>}
        </div>
      </div>

      {/* ── Two-column middle section ── */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">

        {/* Issues */}
        {issues.length > 0 && (
          <div className="bg-zinc-900/60 border border-zinc-800/60 rounded-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800/40">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-semibold text-zinc-200">Issues</span>
              <span className="ml-auto text-[10px] bg-zinc-800 text-zinc-400 rounded-full px-2 py-0.5">
                {issues.length}
              </span>
            </div>
            <ul className="p-3 space-y-2 max-h-48 overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-800">
              {issues.map((iss, i) => (
                <li key={i} className="flex items-start gap-2">
                  {severityIcon(iss.severity)}
                  <p className="text-[11px] text-zinc-400 leading-snug">{iss.message}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Suggestions */}
        {suggestions.length > 0 && (
          <div className="bg-zinc-900/60 border border-zinc-800/60 rounded-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800/40">
              <Lightbulb className="w-4 h-4 text-indigo-400" />
              <span className="text-sm font-semibold text-zinc-200">Suggestions</span>
            </div>
            <ul className="p-3 space-y-2 max-h-48 overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-800">
              {suggestions.map((s, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-zinc-400 leading-snug">{s}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* ── Column profiles table ── */}
      <div className="bg-zinc-900/60 border border-zinc-800/60 rounded-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800/40">
          <Database className="w-4 h-4 text-indigo-400" />
          <span className="text-sm font-semibold text-zinc-200">Column Profiles</span>
          <span className="ml-auto text-[10px] text-zinc-600">{column_profiles.length} columns</span>
        </div>

        <div className="overflow-x-auto max-h-72 scrollbar-thin scrollbar-thumb-zinc-800">
          <table className="w-full text-[11px]">
            <thead className="sticky top-0 bg-zinc-950/80 backdrop-blur-sm z-10">
              <tr className="border-b border-zinc-800">
                {['Column', 'Type', 'Nulls', 'Distinct', 'Min', 'Max'].map((h) => (
                  <th key={h} className="text-left py-2 px-3 text-zinc-500 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {column_profiles.map((col, i) => (
                <tr
                  key={col.name}
                  className={`border-b border-zinc-900 hover:bg-zinc-800/20 transition-colors ${
                    i % 2 === 0 ? '' : 'bg-zinc-950/20'
                  }`}
                >
                  <td className="py-1.5 px-3">
                    <div className="flex items-center gap-1.5">
                      {typeIcon(col.type)}
                      <span className="text-zinc-200 font-medium truncate max-w-[120px]">{col.name}</span>
                    </div>
                  </td>
                  <td className="py-1.5 px-3 text-zinc-500 font-mono whitespace-nowrap">{col.type}</td>
                  <td className="py-1.5 px-3 min-w-[80px]">
                    <div className="flex items-center gap-2">
                      <span className={col.null_pct >= 20 ? 'text-amber-400' : col.null_pct >= 50 ? 'text-rose-400' : 'text-zinc-500'}>
                        {col.null_pct.toFixed(1)}%
                      </span>
                    </div>
                    {nullBar(col.null_pct)}
                  </td>
                  <td className="py-1.5 px-3 text-zinc-400 font-mono">
                    {col.distinct_count.toLocaleString()}
                  </td>
                  <td className="py-1.5 px-3 text-zinc-500 font-mono truncate max-w-[80px]">
                    {col.min != null ? String(col.min) : '—'}
                  </td>
                  <td className="py-1.5 px-3 text-zinc-500 font-mono truncate max-w-[80px]">
                    {col.max != null ? String(col.max) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
