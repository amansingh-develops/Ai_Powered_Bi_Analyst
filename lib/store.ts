/**
 * lib/store.ts — global Zustand store for ARIA state
 *
 * Tracks: active session, file metadata, chat history,
 * analysis profile, and UI loading states.
 */

import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type {
  UploadResponse,
  DatasetProfile,
  ChatResponse,
  ColumnInfo,
} from "@/lib/api";

// ── Message types ─────────────────────────────────────────────────────────────

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  chatResponse?: ChatResponse;   // only on assistant messages
  isLoading?: boolean;
}

// ── Session state ─────────────────────────────────────────────────────────────

export interface DataSession {
  sessionId: string;
  fileName: string;
  tableName: string;
  columns: ColumnInfo[];
  rowCount: number;
  fileSizeMb: number;
  useWasm: boolean;
  preview: Record<string, unknown>[];
}

// ── Store ─────────────────────────────────────────────────────────────────────

interface ARIAStore {
  // ─ Session / data ─
  session: DataSession | null;
  analysisProfile: DatasetProfile | null;
  isUploading: boolean;
  isAnalyzing: boolean;

  // ─ Chat ─
  messages: Message[];
  isThinking: boolean;

  // ─ UI ─
  activeTab: "dashboard" | "chat" | "sql";

  // ─ Actions ─
  setSession: (upload: UploadResponse) => void;
  clearSession: () => void;
  setAnalysisProfile: (profile: DatasetProfile) => void;
  setIsUploading: (v: boolean) => void;
  setIsAnalyzing: (v: boolean) => void;
  addUserMessage: (text: string) => string;       // returns message id
  addThinkingMessage: () => string;               // returns placeholder id
  resolveAssistantMessage: (id: string, response: ChatResponse) => void;
  markMessageError: (id: string, error: string) => void;
  clearMessages: () => void;
  setActiveTab: (tab: "dashboard" | "chat" | "sql") => void;
}

// ── Implementation ────────────────────────────────────────────────────────────

let _msgCounter = 0;
const mkId = () => `msg_${++_msgCounter}_${Date.now()}`;

export const useARIA = create<ARIAStore>()(
  devtools(
    (set) => ({
      session: null,
      analysisProfile: null,
      isUploading: false,
      isAnalyzing: false,
      messages: [],
      isThinking: false,
      activeTab: "dashboard",

      setSession: (upload) =>
        set(
          {
            session: {
              sessionId: upload.session_id,
              fileName: upload.file_name,
              tableName: upload.table_name,
              columns: upload.columns,
              rowCount: upload.row_count,
              fileSizeMb: upload.file_size_mb,
              useWasm: upload.use_wasm,
              preview: upload.preview,
            },
            analysisProfile: null,
            messages: [],
          },
          false,
          "setSession"
        ),

      clearSession: () =>
        set(
          { session: null, analysisProfile: null, messages: [] },
          false,
          "clearSession"
        ),

      setAnalysisProfile: (profile) =>
        set({ analysisProfile: profile }, false, "setAnalysisProfile"),

      setIsUploading: (v) => set({ isUploading: v }, false, "setIsUploading"),
      setIsAnalyzing: (v) => set({ isAnalyzing: v }, false, "setIsAnalyzing"),

      addUserMessage: (text) => {
        const id = mkId();
        set(
          (state) => ({
            messages: [
              ...state.messages,
              {
                id,
                role: "user",
                content: text,
                timestamp: new Date(),
              },
            ],
          }),
          false,
          "addUserMessage"
        );
        return id;
      },

      addThinkingMessage: () => {
        const id = mkId();
        set(
          (state) => ({
            isThinking: true,
            messages: [
              ...state.messages,
              {
                id,
                role: "assistant",
                content: "",
                timestamp: new Date(),
                isLoading: true,
              },
            ],
          }),
          false,
          "addThinkingMessage"
        );
        return id;
      },

      resolveAssistantMessage: (id, response) =>
        set(
          (state) => ({
            isThinking: false,
            messages: state.messages.map((m) =>
              m.id === id
                ? {
                    ...m,
                    content: response.message,
                    chatResponse: response,
                    isLoading: false,
                  }
                : m
            ),
          }),
          false,
          "resolveAssistantMessage"
        ),

      markMessageError: (id, error) =>
        set(
          (state) => ({
            isThinking: false,
            messages: state.messages.map((m) =>
              m.id === id
                ? { ...m, content: error, isLoading: false }
                : m
            ),
          }),
          false,
          "markMessageError"
        ),

      clearMessages: () =>
        set({ messages: [], isThinking: false }, false, "clearMessages"),

      setActiveTab: (tab) => set({ activeTab: tab }, false, "setActiveTab"),
    }),
    { name: "ARIA" }
  )
);
