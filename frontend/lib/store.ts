/**
 * lib/store.ts — global Zustand store for ARIA
 *
 * Holds upload state, chat history, dashboard charts, and active session.
 * Components subscribe to slices they need (no rerenders when unrelated state changes).
 */

'use client';

import { create } from 'zustand';
import type { ChartSpec, UploadResponse, DatasetProfile } from './api';

// ── Types ─────────────────────────────────────────────────────────────────────

export type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';

export interface DashboardSheet {
  id: string;
  title: string;
  question: string;
  answer: string;
  sql?: string;
  charts: ChartSpec[];
  pinned: boolean;
  filters: Record<string, string[]>;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sql?: string;
  charts?: ChartSpec[];
  followUps?: string[];
  timestamp: number;
}

// ── Store ─────────────────────────────────────────────────────────────────────

interface AriaStore {
  // Session
  sessionId: string | null;
  uploadMeta: UploadResponse | null;
  profile: DatasetProfile | null;
  lastRefreshedAt: number | null;

  // Upload
  uploadStatus: UploadStatus;
  uploadError: string | null;

  // Chat
  messages: ChatMessage[];
  isBotTyping: boolean;

  // Dashboard
  dashboardCharts: ChartSpec[];
  sheets: DashboardSheet[];
  activeSheetId: string | null; // null means "Overview"
  dashboardFocusNonce: number;

  // Actions
  setSession: (resp: UploadResponse) => void;
  setProfile: (profile: DatasetProfile) => void;
  setLastRefreshedAt: (ts: number) => void;
  setUploadStatus: (status: UploadStatus, error?: string) => void;
  addMessage: (msg: Omit<ChatMessage, 'id' | 'timestamp'>) => void;
  setIsBotTyping: (v: boolean) => void;
  setDashboardCharts: (charts: ChartSpec[]) => void;
  appendDashboardCharts: (charts: ChartSpec[]) => void;
  addSheet: (sheet: Omit<DashboardSheet, 'id' | 'createdAt'>) => void;
  setActiveSheet: (sheetId: string) => void;
  showOverview: () => void;
  renameSheet: (sheetId: string, title: string) => void;
  deleteSheet: (sheetId: string) => void;
  togglePinSheet: (sheetId: string) => void;
  setSheetFilters: (sheetId: string, filters: Record<string, string[]>) => void;
  reset: () => void;
}

const initial = {
  sessionId: null,
  uploadMeta: null,
  profile: null,
  lastRefreshedAt: null,
  uploadStatus: 'idle' as UploadStatus,
  uploadError: null,
  messages: [] as ChatMessage[],
  isBotTyping: false,
  dashboardCharts: [] as ChartSpec[],
  sheets: [] as DashboardSheet[],
  activeSheetId: null as string | null,
  dashboardFocusNonce: 0,
};

export const useAriaStore = create<AriaStore>()((set) => ({
  ...initial,

  setSession: (resp) =>
    set({
      sessionId: resp.session_id,
      uploadMeta: resp,
      uploadStatus: 'success',
      uploadError: null,
      dashboardCharts: [],
      sheets: [],
      activeSheetId: null,
      dashboardFocusNonce: 0,
      // Seed first message from the assistant
      messages: [
        {
          id: 'welcome',
          role: 'assistant',
          text: `I've loaded **${resp.file_name}** — ${resp.row_count.toLocaleString()} rows across ${resp.columns.length} columns. What would you like to explore?`,
          timestamp: Date.now(),
        },
      ],
    }),

  setProfile: (profile) => set({ profile }),

  setLastRefreshedAt: (ts) => set({ lastRefreshedAt: ts }),

  setUploadStatus: (status, error) =>
    set({ uploadStatus: status, uploadError: error ?? null }),

  addMessage: (msg) =>
    set((s) => ({
      messages: [
        ...s.messages,
        { ...msg, id: `${Date.now()}-${Math.random()}`, timestamp: Date.now() },
      ],
    })),

  setIsBotTyping: (v) => set({ isBotTyping: v }),

  setDashboardCharts: (charts) => set({ dashboardCharts: charts }),

  appendDashboardCharts: (charts) =>
    set((s) => ({ dashboardCharts: [...s.dashboardCharts, ...charts] })),

  addSheet: (sheet) =>
    set((s) => {
      const id = `${Date.now()}-${Math.random()}`;
      const createdAt = Date.now();
      const full: DashboardSheet = { ...sheet, id, createdAt };
      return {
        sheets: [...s.sheets, full],
        activeSheetId: id,
        dashboardCharts: full.charts,
        dashboardFocusNonce: s.dashboardFocusNonce + 1,
      };
    }),

  setActiveSheet: (sheetId) =>
    set((s) => {
      const sheet = s.sheets.find((x) => x.id === sheetId);
      if (!sheet) return { activeSheetId: sheetId };
      return { activeSheetId: sheetId, dashboardCharts: sheet.charts };
    }),

  showOverview: () => set({ activeSheetId: null }),

  renameSheet: (sheetId, title) =>
    set((s) => ({
      sheets: s.sheets.map((sh) => (sh.id === sheetId ? { ...sh, title } : sh)),
    })),

  deleteSheet: (sheetId) =>
    set((s) => {
      const sheets = s.sheets.filter((sh) => sh.id !== sheetId);
      const activeStillExists = s.activeSheetId && sheets.some((sh) => sh.id === s.activeSheetId);
      const nextActive = activeStillExists ? s.activeSheetId : (sheets.at(-1)?.id ?? null);
      const nextCharts = nextActive ? (sheets.find((sh) => sh.id === nextActive)?.charts ?? []) : s.dashboardCharts;
      return { sheets, activeSheetId: nextActive, dashboardCharts: nextCharts };
    }),

  togglePinSheet: (sheetId) =>
    set((s) => ({
      sheets: s.sheets.map((sh) => (sh.id === sheetId ? { ...sh, pinned: !sh.pinned } : sh)),
    })),

  setSheetFilters: (sheetId, filters) =>
    set((s) => ({
      sheets: s.sheets.map((sh) => (sh.id === sheetId ? { ...sh, filters } : sh)),
    })),

  reset: () => set(initial),
}));
