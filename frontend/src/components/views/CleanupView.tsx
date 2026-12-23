import { useEffect, useState } from 'react';
import { Download, FolderMinus, ShieldAlert, Trash2 } from 'lucide-react';
import type { FileItem } from '../../types/sortiify.ts';
import { downloadTextFile, formatBytes, formatShortDate } from '../../utils/format.ts';

interface CleanupViewProps {
  scanId: number | null;
  onRefreshAll: () => void;
}

interface CleanupAnalysisResponse {
  empty: boolean;
  sourceType?: 'browser' | 'server';
  tempFiles?: FileItem[];
  largeFiles?: FileItem[];
  unusedFiles?: FileItem[];
  duplicateFiles?: Array<FileItem & { similarity_pct: number; method: string }>;
  emptyFolders?: Array<{ id: number; path: string; relative_path: string }>;
  recoverableBytes?: number;
  breakdownBytes?: {
    tempBytes: number;
    duplicateBytes: number;
    largeBytes: number;
    unusedBytes: number;
  };
}

type CleanupTab = 'temp' | 'duplicates' | 'large' | 'unused' | 'empty_folders';

export function CleanupView({ scanId, onRefreshAll }: CleanupViewProps) {
  const [data, setData] = useState<CleanupAnalysisResponse | null>(null);
  const [tab, setTab] = useState<CleanupTab>('temp');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [confirmMode, setConfirmMode] = useState<'quarantine' | 'permanent_delete' | null>(null);
  const [loading, setLoading] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [scripts, setScripts] = useState<{ sh: string; ps1: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (scanId) {
      void loadAnalysis();
    } else {
      setData(null);
    }
  }, [scanId]);

  async function loadAnalysis() {
    if (!scanId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/cleanup/analyze?scanId=${scanId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Cleanup analysis failed');
      setData(json);
      setSelectedIds(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze cleanup targets');
    } finally {
      setLoading(false);
    }
  }

  async function executeSelected(mode: 'quarantine' | 'permanent_delete' | 'remove_empty_folders') {
    if (!scanId || selectedIds.size === 0) return;
    setError(null);
    setResultMsg(null);
    try {
      const body =
        mode === 'remove_empty_folders'
          ? { scanId, emptyFolderIds: Array.from(selectedIds), mode, confirmed: true }
          : { scanId, fileIds: Array.from(selectedIds), mode, confirmed: true };

      const res = await fetch('/api/cleanup/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Cleanup execution failed');

      setConfirmMode(null);
      setResultMsg(
        mode === 'remove_empty_folders'
          ? `Processed ${json.affectedCount} empty folders.`
          : mode === 'quarantine'
          ? `Moved ${json.affectedCount} files (${formatBytes(json.bytesAffected)}) to Sortiify Quarantine.`
          : `Permanently deleted ${json.affectedCount} files (${formatBytes(json.bytesAffected)}).`
      );
      if (json.sourceType === 'browser') {
        setScripts({ sh: json.scriptSh, ps1: json.scriptPs1 });
      } else {
        setScripts(null);
      }
      await loadAnalysis();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cleanup failed');
      setConfirmMode(null);
    }
  }

  if (!scanId) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
        Scan a folder to detect temporary files, empty directories, oversized assets, and stale files.
      </div>
    );
  }

  const tempFiles = data?.tempFiles || [];
  const duplicateFiles = data?.duplicateFiles || [];
  const largeFiles = data?.largeFiles || [];
  const unusedFiles = data?.unusedFiles || [];
  const emptyFolders = data?.emptyFolders || [];

  const activeFileList: FileItem[] =
    tab === 'temp'
      ? tempFiles
      : tab === 'duplicates'
      ? duplicateFiles
      : tab === 'large'
      ? largeFiles
      : tab === 'unused'
      ? unusedFiles
      : [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Smart Cleanup Assistant
            </h2>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5 font-mono tabular-nums">
              Estimated safely recoverable space: {formatBytes(data?.recoverableBytes || 0)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'empty_folders' ? (
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => void executeSelected('remove_empty_folders')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                <FolderMinus className="w-3.5 h-3.5" />
                <span>Remove Empty Folders ({selectedIds.size})</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmMode('quarantine')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Move to Quarantine ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmMode('permanent_delete')}
                  className="px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-900/60 text-red-700 dark:text-red-300 disabled:opacity-40 text-xs font-semibold cursor-pointer"
                >
                  Permanent Delete
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'temp', label: `Temp Files (${tempFiles.length})` },
              { id: 'duplicates', label: `Duplicates (${duplicateFiles.length})` },
              { id: 'large', label: `Large Files (${largeFiles.length})` },
              { id: 'unused', label: `Old / Unused (${unusedFiles.length})` },
              { id: 'empty_folders', label: `Empty Folders (${emptyFolders.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSelectedIds(new Set());
                setConfirmMode(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === t.id
                  ? 'bg-[#6D28D9] text-white'
                  : 'bg-[#F3F1F9] dark:bg-[#1D192D] text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {resultMsg && (
          <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
            <span>{resultMsg}</span>
            {scripts && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadTextFile('sortiify-cleanup.sh', scripts.sh)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>.sh Script</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('sortiify-cleanup.ps1', scripts.ps1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>.ps1 Script</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {confirmMode && (
        <div
          className={`rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            confirmMode === 'permanent_delete'
              ? 'border-red-400 bg-red-50 dark:bg-red-950/30 dark:border-red-900'
              : 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <div>
              <div className="text-sm font-semibold text-[#111018] dark:text-[#F4F3F8]">
                {confirmMode === 'permanent_delete'
                  ? `Permanently delete ${selectedIds.size} selected files?`
                  : `Move ${selectedIds.size} selected files to Quarantine?`}
              </div>
              <p className="text-xs text-[#524E66] dark:text-[#A9A4BF] mt-0.5">
                {confirmMode === 'permanent_delete'
                  ? 'Warning: Permanently deleted files cannot be recovered by Sortiify.'
                  : 'Files in Sortiify Quarantine can be restored anytime from Activity & Recovery.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmMode(null)}
              className="px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void executeSelected(confirmMode)}
              className={`px-4 py-1.5 rounded-lg text-white text-xs font-semibold cursor-pointer ${
                confirmMode === 'permanent_delete'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#6D28D9] hover:bg-[#5B21B6]'
              }`}
            >
              Confirm
            </button>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-[#6B6682]">Analyzing cleanup opportunities...</div>
        ) : tab === 'empty_folders' ? (
          emptyFolders.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#6B6682]">
              No empty folders found in this scan.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
              {emptyFolders.map((folder) => (
                <label
                  key={folder.id}
                  className="px-4 py-3 flex items-center gap-3 hover:bg-[#FAF8FF] dark:hover:bg-[#191529] cursor-pointer text-xs"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(folder.id)}
                    onChange={(e) => {
                      const next = new Set(selectedIds);
                      if (e.target.checked) next.add(folder.id);
                      else next.delete(folder.id);
                      setSelectedIds(next);
                    }}
                  />
                  <span className="font-mono text-[#111018] dark:text-[#F4F3F8]">
                    {folder.relative_path}
                  </span>
                </label>
              ))}
            </div>
          )
        ) : activeFileList.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B6682]">
            No files flagged in this category.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682] dark:text-[#8E89A6]">
                  <th className="py-2.5 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all files in view"
                      checked={
                        activeFileList.length > 0 &&
                        selectedIds.size === activeFileList.length
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(new Set(activeFileList.map((f) => f.id)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                    />
                  </th>
                  <th className="py-2.5 px-4 font-medium">File</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                {activeFileList.map((file) => (
                  <tr key={file.id} className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529]">
                    <td className="py-2.5 px-4">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(file.id)}
                        onChange={(e) => {
                          const next = new Set(selectedIds);
                          if (e.target.checked) next.add(file.id);
                          else next.delete(file.id);
                          setSelectedIds(next);
                        }}
                      />
                    </td>
                    <td className="py-2.5 px-4 max-w-[300px]">
                      <div className="font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                        {file.name}
                      </div>
                      <div className="font-mono text-[11px] text-[#6B6682] truncate">
                        {file.relative_path}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[#524E66] dark:text-[#A9A4BF]">
                      {file.user_category || file.predicted_category}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatBytes(file.size_bytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6B6682]">
                      {formatShortDate(file.modified_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
