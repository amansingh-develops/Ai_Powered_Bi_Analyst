'use client';

import { useCallback, useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UploadCloud, FileText, CheckCircle2, AlertCircle, Loader2,
} from 'lucide-react';
import { uploadFile, profileDataset } from '@/lib/api';
import { useAriaStore } from '@/lib/store';

const ACCEPTED = '.csv,.tsv,.json,.parquet,.xlsx';
const MAX_MB   = 500;

function humanSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export default function FileUpload() {
  const uploadStatus    = useAriaStore((s) => s.uploadStatus);
  const uploadError     = useAriaStore((s) => s.uploadError);
  const uploadMeta      = useAriaStore((s) => s.uploadMeta);
  const setSession      = useAriaStore((s) => s.setSession);
  const setProfile      = useAriaStore((s) => s.setProfile);
  const setUploadStatus = useAriaStore((s) => s.setUploadStatus);


  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    async (file: File) => {
      if (file.size > MAX_MB * 1024 * 1024) {
        setUploadStatus('error', `File exceeds ${MAX_MB} MB limit.`);
        return;
      }
      setUploadStatus('uploading');
      try {
        const uploadResp = await uploadFile(file);
        setSession(uploadResp);
        // Kick off profiling in the background
        profileDataset(uploadResp.session_id)
          .then(setProfile)
          .catch(() => { /* non-fatal – dashboard still works */ });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Upload failed.';
        setUploadStatus('error', msg);
      }
    },
    [setSession, setProfile, setUploadStatus],
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile],
  );

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';          // allow re-uploading same file
  };

  const isUploading = uploadStatus === 'uploading';
  const isSuccess   = uploadStatus === 'success';
  const isError     = uploadStatus === 'error';

  return (
    <div className="flex flex-col items-center justify-center h-full p-8">
      {/* Card */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-2xl"
      >
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 mb-4">
            <UploadCloud className="w-7 h-7 text-indigo-400" />
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 mb-2">Upload Your Dataset</h1>
          <p className="text-zinc-500 text-sm max-w-md mx-auto">
            Drop a CSV, TSV, JSON, Parquet, or Excel file to start your AI-powered analysis.
            Processed locally via DuckDB — data never leaves your machine.
          </p>
        </div>

        {/* Drop Zone */}
        <AnimatePresence mode="wait">
          {isSuccess && uploadMeta ? (
            /* ── Success State ── */
            <motion.div
              key="success"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-emerald-500/5 border border-emerald-500/20 rounded-2xl p-6"
            >
              <div className="flex items-start gap-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-emerald-300 mb-1">
                    Dataset loaded successfully
                  </p>
                  <p className="text-sm text-zinc-400 truncate">{uploadMeta.file_name}</p>
                  <div className="flex gap-4 mt-3">
                    <Chip label={`${uploadMeta.row_count.toLocaleString()} rows`} />
                    <Chip label={`${uploadMeta.columns.length} columns`} />
                    <Chip label={`${uploadMeta.file_size_mb.toFixed(1)} MB`} />
                  </div>
                </div>
                <button
                  onClick={() => inputRef.current?.click()}
                  className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors underline underline-offset-2 shrink-0"
                >
                  Replace
                </button>
              </div>
            </motion.div>
          ) : (
            /* ── Drop Target ── */
            <motion.div
              key="dropzone"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              onClick={() => !isUploading && inputRef.current?.click()}
              className={`relative rounded-2xl border-2 border-dashed p-12 flex flex-col items-center justify-center gap-4 transition-all cursor-pointer ${
                isDragging
                  ? 'border-indigo-500 bg-indigo-500/5'
                  : isError
                  ? 'border-rose-500/50 bg-rose-500/5'
                  : 'border-zinc-700/50 bg-zinc-900/30 hover:border-zinc-600 hover:bg-zinc-900/50'
              }`}
            >
              {isUploading ? (
                <>
                  {/* Pulse rings */}
                  <div className="relative flex items-center justify-center">
                    <span className="absolute w-14 h-14 rounded-full bg-indigo-500/20 animate-upload-pulse" />
                    <span className="absolute w-14 h-14 rounded-full bg-indigo-500/15 animate-upload-pulse-delay" />
                    <Loader2 className="relative w-8 h-8 text-indigo-400 animate-spin z-10" />
                  </div>
                  <p className="text-sm text-zinc-400 animate-pulse">Processing dataset…</p>
                </>
              ) : isError ? (
                <>
                  <AlertCircle className="w-8 h-8 text-rose-400" />
                  <div className="text-center">
                    <p className="text-sm text-rose-300 font-medium mb-1">Upload failed</p>
                    <p className="text-xs text-zinc-500">{uploadError}</p>
                    <p className="text-xs text-zinc-600 mt-2">Click to try again</p>
                  </div>
                </>
              ) : (
                <>
                  <FileText className="w-8 h-8 text-zinc-600" />
                  <div className="text-center">
                    <p className="text-sm text-zinc-300 font-medium">
                      {isDragging ? 'Drop to upload' : 'Drop file here or click to browse'}
                    </p>
                    <p className="text-xs text-zinc-600 mt-1">
                      CSV · TSV · JSON · Parquet · Excel — up to {MAX_MB} MB
                    </p>
                  </div>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED}
          className="hidden"
          onChange={onInputChange}
        />

        {/* Example files hint */}
        {uploadStatus === 'idle' && (
          <p className="text-center text-xs text-zinc-600 mt-4">
            No file yet? The sidebar chat will activate once a dataset is loaded.
          </p>
        )}
      </motion.div>
    </div>
  );
}

function Chip({ label }: { label: string }) {
  return (
    <span className="bg-zinc-800 text-zinc-400 text-[11px] px-2 py-0.5 rounded-full">
      {label}
    </span>
  );
}
