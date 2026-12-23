import { useEffect, useState } from 'react';
import { RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import type { FileItem, OperationItem } from '../../types/sortiify.ts';
import { formatBytes, formatDateTime } from '../../utils/format.ts';

interface HistoryAndRecoveryViewProps {
  scanId: number | null;
  onRefreshAll: () => void;
}

interface QuarantinedItem extends FileItem {
  source_type: 'browser' | 'server';
  root_path: string;
}

export function HistoryAndRecoveryView({
  scanId,
  onRefreshAll,
}: HistoryAndRecoveryViewProps) {
  const [operations, setOperations] = useState<OperationItem[]>([]);
  const [quarantined, setQuarantined] = useState<QuarantinedItem[]>([]);
  const [selectedQIds, setSelectedQIds] = useState<Set<number>>(new Set());
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadAll();
  }, [scanId]);

  async function loadAll() {
    const qs = scanId ? `?scanId=${scanId}` : '';
    const [histRes, recRes] = await Promise.all([
      fetch(`/api/history${qs}`),
      fetch(`/api/recovery/items${qs}`),
    ]);
    const histData = await histRes.json();
    const recData = await recRes.json();
    setOperations(histData.operations || []);
    setQuarantined(recData.items || []);
    setSelectedQIds(new Set());
  }

  async function handleRestoreSelected() {
    if (selectedQIds.size === 0) return;
    setError(null);
    setMessage(null);
    const res = await fetch('/api/recovery/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileIds: Array.from(selectedQIds) }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Restore failed');
      return;
    }
    setMessage(`Restored ${data.restoredCount} files from Quarantine.`);
    await loadAll();
    onRefreshAll();
  }

  async function handlePurgeSelected() {
    if (selectedQIds.size === 0) return;
    setError(null);
    setMessage(null);
    const res = await fetch('/api/recovery/purge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileIds: Array.from(selectedQIds), confirmed: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Permanent deletion failed');
      return;
    }
    setConfirmPurge(false);
    setMessage(
      `Permanently deleted ${data.purgedCount} files (${formatBytes(data.bytesFreed)} freed).`
    );
    await loadAll();
    onRefreshAll();
  }

  async function handleUndo(operationId: number) {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/recovery/undo/${operationId}`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Undo failed');
      return;
    }
    setMessage(`Successfully rolled back ${data.restoredCount} file changes.`);
    await loadAll();
    onRefreshAll();
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
          {message}
        </div>
      )}

      {/* Quarantine & File Recovery */}
      <section className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Quarantine &amp; File Recovery
            </h2>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5">
              Files removed via Sortiify Quarantine can be restored here. Permanently deleted files cannot be recovered.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={selectedQIds.size === 0}
              onClick={() => void handleRestoreSelected()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore ({selectedQIds.size})</span>
            </button>
            <button
              type="button"
              disabled={selectedQIds.size === 0}
              onClick={() => setConfirmPurge(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-900/60 text-red-700 dark:text-red-300 disabled:opacity-40 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Purge Permanently</span>
            </button>
          </div>
        </div>

        {confirmPurge && (
          <div className="m-4 p-4 rounded-lg border border-red-400 bg-red-50 dark:bg-red-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="text-xs text-red-900 dark:text-red-200">
                Permanently delete {selectedQIds.size} quarantined files? Once purged, Sortiify cannot recover them.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmPurge(false)}
                className="px-3 py-1.5 rounded border border-red-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handlePurgeSelected()}
                className="px-3 py-1.5 rounded bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Purge
              </button>
            </div>
          </div>
        )}

        {quarantined.length === 0 ? (
          <div className="p-6 text-xs text-[#6B6682]">
            Quarantine is currently empty.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682]">
                  <th className="py-2.5 px-4 w-10">Pick</th>
                  <th className="py-2.5 px-4 font-medium">File</th>
                  <th className="py-2.5 px-4 font-medium">Original Path</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                {quarantined.map((q) => (
                  <tr key={q.id} className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529]">
                    <td className="py-2.5 px-4">
                      <input
                        type="checkbox"
                        checked={selectedQIds.has(q.id)}
                        onChange={(e) => {
                          const next = new Set(selectedQIds);
                          if (e.target.checked) next.add(q.id);
                          else next.delete(q.id);
                          setSelectedQIds(next);
                        }}
                      />
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#111018] dark:text-[#F4F3F8]">
                      {q.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#6B6682]">
                      {q.original_path || q.relative_path}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatBytes(q.size_bytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Full Activity History */}
      <section className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542]">
          <h2 className="font-display text-base font-semibold text-[#111018] dark:text-[#F4F3F8]">
            Operation &amp; Activity History
          </h2>
        </div>
        {operations.length === 0 ? (
          <div className="p-6 text-xs text-[#6B6682]">No recorded operations yet.</div>
        ) : (
          <div className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
            {operations.map((op) => {
              const canUndo =
                op.status === 'completed' &&
                ['organize', 'rename', 'quarantine'].includes(op.op_type);
              return (
                <div
                  key={op.id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B6682] dark:text-[#8E89A6]">
                      <span className="font-semibold capitalize text-[#6D28D9] dark:text-[#A78BFA]">
                        {op.op_type.replace(/_/g, ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{op.status}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {op.affected_count} items ({formatBytes(op.bytes_affected)})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDateTime(op.created_at)}
                      </span>
                    </div>
                    <div className="text-xs text-[#111018] dark:text-[#F4F3F8]">
                      {op.description}
                    </div>
                  </div>
                  {canUndo && (
                    <button
                      type="button"
                      onClick={() => void handleUndo(op.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium hover:border-[#6D28D9] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Undo</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
