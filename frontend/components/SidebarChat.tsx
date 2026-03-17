'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, Bot, User, Loader2, Lightbulb, Code2, AlertCircle } from 'lucide-react';
import { sendChat, executeQuery } from '@/lib/api';
import { useAriaStore } from '@/lib/store';
import type { ChatMessage } from '@/lib/store';

// ── Sub-components ─────────────────────────────────────────────────────────────

function inferChartFromRows(
  rows: Record<string, unknown>[] | undefined,
  title: string,
) {
  if (!rows?.length) return null;
  const first = rows[0] ?? {};
  const keys = Object.keys(first);
  if (keys.length < 2) {
    return { type: 'table' as const, title, data: rows };
  }

  const [k1, k2] = keys;
  const v1 = first[k1];
  const v2 = first[k2];

  const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const k1Num = isNumber(v1);
  const k2Num = isNumber(v2);

  // categorical + numeric → bar
  if (k1Num && !k2Num) return { type: 'bar' as const, title, x_label: k2, y_label: k1, data: rows };
  if (k2Num && !k1Num) return { type: 'bar' as const, title, x_label: k1, y_label: k2, data: rows };

  // numeric + numeric → scatter
  if (k1Num && k2Num) return { type: 'scatter' as const, title, x_label: k1, y_label: k2, data: rows };

  return { type: 'table' as const, title, data: rows };
}

function MessageBubble({ msg }: { msg: ChatMessage }) {
  const isUser = msg.role === 'user';
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex gap-2.5 ${isUser ? 'flex-row-reverse' : ''}`}
    >
      {/* Avatar */}
      <span className={`shrink-0 flex items-center justify-center w-7 h-7 rounded-full text-xs font-semibold mt-0.5 ${
        isUser ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
      }`}>
        {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
      </span>

      {/* Bubble */}
      <div className={`flex-1 max-w-[86%] ${isUser ? 'items-end flex flex-col' : ''}`}>
        <div className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
          isUser
            ? 'bg-indigo-600 text-white rounded-tr-sm'
            : 'bg-zinc-800/80 text-zinc-200 rounded-tl-sm border border-zinc-700/40'
        }`}>
          {/* Simple markdown: bold (**...**) */}
          <p
            className="whitespace-pre-wrap break-words"
            dangerouslySetInnerHTML={{
              __html: msg.text
                .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                .replace(/`(.+?)`/g, '<code class="bg-zinc-700/50 px-1 rounded text-xs font-mono">$1</code>'),
            }}
          />
        </div>

        {/* SQL badge */}
        {msg.sql && (
          <button
            className="flex items-center gap-1.5 mt-1.5 text-[11px] text-zinc-500 hover:text-indigo-400 transition-colors group"
            onClick={() => navigator.clipboard.writeText(msg.sql!)}
            title="Click to copy SQL"
          >
            <Code2 className="w-3 h-3" />
            <span className="font-mono truncate max-w-[180px] group-hover:underline">
              {msg.sql.length > 60 ? msg.sql.slice(0, 60) + '…' : msg.sql}
            </span>
          </button>
        )}

        {/* Follow-up quick replies */}
        {msg.followUps && msg.followUps.length > 0 && (
          <div className="flex flex-col gap-1 mt-2">
            {msg.followUps.slice(0, 3).map((q) => (
              <FollowUpChip key={q} text={q} />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function FollowUpChip({ text }: { text: string }) {
  const sessionId            = useAriaStore((s) => s.sessionId);
  const messages             = useAriaStore((s) => s.messages);
  const addMessage           = useAriaStore((s) => s.addMessage);
  const setIsBotTyping       = useAriaStore((s) => s.setIsBotTyping);
  const addSheet              = useAriaStore((s) => s.addSheet);
  const send = useCallback(async () => {
    if (!sessionId) return;
    addMessage({ role: 'user', text });
    setIsBotTyping(true);
    try {
      const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.text }));
      const resp = await sendChat(sessionId, text, history);
      addMessage({
        role: 'assistant',
        text: resp.message,
        sql: resp.sql,
        charts: resp.charts,
        followUps: resp.follow_up_questions,
      });
      if (resp.charts?.length) {
        addSheet({
          title: text.length > 44 ? text.slice(0, 44) + '…' : text,
          question: text,
          answer: resp.message,
          sql: resp.sql,
          charts: resp.charts,
          pinned: false,
          filters: {},
        });
      } else if (resp.sql) {
        // Safety net: if backend didn’t return charts, run SQL client-side via /api/query
        // and build a minimal chart so the dashboard always updates.
        try {
          const q = await executeQuery(sessionId, resp.sql);
          const inferred = inferChartFromRows(q.rows, text);
          if (inferred) addSheet({
            title: text.length > 44 ? text.slice(0, 44) + '…' : text,
            question: text,
            answer: resp.message,
            sql: resp.sql,
            charts: [inferred],
            pinned: false,
            filters: {},
          });
        } catch {
          // ignore — chat reply already shown
        }
      }
    } finally {
      setIsBotTyping(false);
    }
  }, [sessionId, text, messages, addMessage, setIsBotTyping, addSheet]);

  return (
    <button
      onClick={send}
      className="flex items-center gap-1.5 text-left text-[11px] text-zinc-500 hover:text-indigo-400 border border-zinc-700/40 hover:border-indigo-500/40 bg-zinc-900/40 hover:bg-indigo-500/5 rounded-lg px-2.5 py-1.5 transition-all"
    >
      <Lightbulb className="w-3 h-3 shrink-0" />
      <span className="leading-tight">{text}</span>
    </button>
  );
}

function TypingIndicator() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className="flex items-center gap-2"
    >
      <span className="flex items-center justify-center w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700">
        <Bot className="w-3.5 h-3.5 text-zinc-300" />
      </span>
      <div className="bg-zinc-800/80 border border-zinc-700/40 rounded-2xl rounded-tl-sm px-3.5 py-2.5 flex gap-1.5 items-center">
        {[0, 0.2, 0.4].map((d) => (
          <motion.span
            key={d}
            className="w-1.5 h-1.5 rounded-full bg-zinc-500"
            animate={{ y: [0, -4, 0] }}
            transition={{ duration: 0.7, delay: d, repeat: Infinity }}
          />
        ))}
      </div>
    </motion.div>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────

export default function SidebarChat() {
  const sessionId            = useAriaStore((s) => s.sessionId);
  const messages             = useAriaStore((s) => s.messages);
  const isBotTyping          = useAriaStore((s) => s.isBotTyping);
  const addMessage           = useAriaStore((s) => s.addMessage);
  const setIsBotTyping       = useAriaStore((s) => s.setIsBotTyping);
  const addSheet              = useAriaStore((s) => s.addSheet);

  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Auto-scroll to bottom
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, isBotTyping]);

  const submit = useCallback(async () => {
    const text = input.trim();
    if (!text || !sessionId || isBotTyping) return;
    setInput('');
    setError(null);
    addMessage({ role: 'user', text });
    setIsBotTyping(true);
    try {
      const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.text }));
      const resp = await sendChat(sessionId, text, history);
      addMessage({
        role: 'assistant',
        text: resp.message,
        sql: resp.sql,
        charts: resp.charts,
        followUps: resp.follow_up_questions,
      });
      if (resp.charts?.length) {
        addSheet({
          title: text.length > 44 ? text.slice(0, 44) + '…' : text,
          question: text,
          answer: resp.message,
          sql: resp.sql,
          charts: resp.charts,
          pinned: false,
          filters: {},
        });
      } else if (resp.sql) {
        // Safety net: ensure the dashboard updates for any data question.
        try {
          const q = await executeQuery(sessionId, resp.sql);
          const inferred = inferChartFromRows(q.rows, text);
          if (inferred) addSheet({
            title: text.length > 44 ? text.slice(0, 44) + '…' : text,
            question: text,
            answer: resp.message,
            sql: resp.sql,
            charts: [inferred],
            pinned: false,
            filters: {},
          });
        } catch {
          // ignore — chat reply already shown
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Something went wrong.';
      setError(msg);
      addMessage({ role: 'assistant', text: `⚠️ ${msg}` });
    } finally {
      setIsBotTyping(false);
    }
  }, [input, sessionId, isBotTyping, messages, addMessage, setIsBotTyping, addSheet]);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const disabled = !sessionId;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-zinc-800/60 shrink-0">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-indigo-400" />
          <span className="text-sm font-semibold text-zinc-200">ARIA Chat</span>
          {sessionId && (
            <span className="ml-auto text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded-full">
              Active
            </span>
          )}
        </div>
      </div>

      {/* Messages */}
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-3 scrollbar-thin scrollbar-thumb-zinc-800"
      >
        {disabled ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <Bot className="w-8 h-8 text-zinc-700" />
            <p className="text-xs text-zinc-600 max-w-[180px]">
              Upload a dataset to start chatting with ARIA
            </p>
          </div>
        ) : (
          <>
            <AnimatePresence initial={false}>
              {messages.map((m) => (
                <MessageBubble key={m.id} msg={m} />
              ))}
            </AnimatePresence>
            <AnimatePresence>
              {isBotTyping && <TypingIndicator />}
            </AnimatePresence>
          </>
        )}
      </div>

      {/* Error banner */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="mx-4 mb-2 flex items-center gap-2 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2"
          >
            <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <p className="text-[11px] text-rose-300">{error}</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input */}
      <div className="px-4 pb-4 shrink-0">
        <div className={`flex gap-2 items-end bg-zinc-900/60 border rounded-xl p-2 transition-colors ${
          disabled ? 'border-zinc-800/40' : 'border-zinc-700/60 focus-within:border-indigo-500/50'
        }`}>
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            disabled={disabled || isBotTyping}
            placeholder={disabled ? 'Upload data first…' : 'Ask anything about your data…'}
            className="flex-1 bg-transparent resize-none text-sm text-zinc-200 placeholder:text-zinc-600 outline-none max-h-28 leading-relaxed disabled:opacity-40"
            style={{ minHeight: '1.5rem' }}
            onInput={(e) => {
              const el = e.currentTarget;
              el.style.height = 'auto';
              el.style.height = `${el.scrollHeight}px`;
            }}
          />
          <button
            onClick={submit}
            disabled={disabled || isBotTyping || !input.trim()}
            className="shrink-0 flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white transition-colors"
          >
            {isBotTyping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
        <div className="flex items-center justify-between mt-1.5 px-0.5">
          <p className="text-[10px] text-zinc-700">
            Enter to send · Shift+Enter for new line
          </p>
          {input.length > 0 && (
            <span className={`text-[10px] tabular-nums transition-colors ${
              input.length > 400 ? 'text-rose-500' :
              input.length > 200 ? 'text-amber-500' :
              'text-zinc-700'
            }`}>
              {input.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
