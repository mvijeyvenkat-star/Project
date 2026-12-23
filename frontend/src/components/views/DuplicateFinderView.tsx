import { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import type { DuplicatePair } from '../../types/sortiify.ts';
import { duplicateMethodLabel, formatBytes, formatShortDate } from '../../utils/format.ts';

interface DuplicateFinderViewProps {
  scanId: number | null;
  onRefreshAll: () => void;
}

export function DuplicateFinderView({
  scanId,
  onRefreshAll,
}: DuplicateFinderViewProps) {
  const [method, setMethod] = useState<string>('all');
  const [items, setItems] = useState<DuplicatePair[]>([]);
  const [totalWasted, setTotalWasted] = useState(0);
  const [methodCounts, setMethodCounts] = useState<Record<string, number>>({});
  const [selectedDupIds, setSelectedDupIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (scanId) {
      void loadDuplicates();
    } else {
      setItems([]);
      setTotalWasted(0);
    }
  }, [scanId, method]);

  async function loadDuplicates() {
    if (!scanId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/duplicates?scanId=${scanId}&method=${method}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load duplicates');
      setItems(data.items || []);
      setTotalWasted(data.totalWastedBytes || 0);
      setMethodCounts(data.methodCounts || {});
      setSelectedDupIds(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch duplicates');
    } finally {
      setLoading(false);
    }
  }

  async function handleRescan() {
    if (!scanId) return;
    setLoading(true);
    try {
      await fetch('/api/duplicates/rescan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId }),
      });
      await loadDuplicates();
      onRefreshAll();
    } finally {
      setLoading(false);
    }
  }

  async function handleDismiss(duplicateId: number) {
    await fetch('/api/duplicates/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ duplicateId }),
    });
    await loadDuplicates();
    onRefreshAll();
  }

  async function handleQuarantineSelected() {
    if (!scanId || selectedDupIds.size === 0) return;
    setError(null);
    try {
      const res = await fetch('/api/cleanup/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId,
          fileIds: Array.from(selectedDupIds),
          mode: 'quarantine',
          confirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Quarantine failed');
      setConfirmOpen(false);
      setStatusMsg(
        `Moved ${data.affectedCount} duplicate files (${formatBytes(data.bytesAffected)}) to Quarantine.`
      );
      await loadDuplicates();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quarantine failed');
      setConfirmOpen(false);
    }
  }

  if (!scanId) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
        Scan a folder to run SHA-256, perceptual image, text similarity, and metadata duplicate checks.
      </div>
    );
  }

  const methodFilters = [
    { id: 'all', label: 'All Methods' },
    { id: 'exact_sha256', label: `Exact SHA-256 (${methodCounts.exact_sha256 || 0})` },
    { id: 'perceptual_image', label: `Image dHash (${methodCounts.perceptual_image || 0})` },
    { id: 'text_similarity', label: `Doc Similarity (${methodCounts.text_similarity || 0})` },
    { id: 'metadata_size', label: `Metadata Match (${methodCounts.metadata_size || 0})` },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Intelligent Duplicate Finder
            </h2>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5 font-mono tabular-nums">
              {items.length} duplicate pairs · {formatBytes(totalWasted)} duplicate storage detected
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRescan()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium hover:border-[#6D28D9] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-run Engines</span>
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => {
                if (selectedDupIds.size === items.length) {
                  setSelectedDupIds(new Set());
                } else {
                  setSelectedDupIds(new Set(items.map((i) => i.duplicate_id)));
                }
              }}
              className="px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              {selectedDupIds.size === items.length && items.length > 0
                ? 'Deselect All'
                : 'Select All Duplicates'}
            </button>
            <button
              type="button"
              disabled={selectedDupIds.size === 0}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Quarantine Selected ({selectedDupIds.size})</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {methodFilters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setMethod(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                method === f.id
                  ? 'bg-[#6D28D9] text-white dark:bg-[#7C3AED]'
                  : 'bg-[#F3F1F9] dark:bg-[#1D192D] text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Confirmation Banner */}
      {confirmOpen && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                Confirm Quarantine of {selectedDupIds.size} Duplicate Files
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                Original files remain untouched. Selected duplicates will be isolated in Sortiify Quarantine and remain recoverable.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-amber-400 text-xs font-medium text-amber-900 dark:text-amber-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleQuarantineSelected()}
              className="px-4 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer"
            >
              Confirm Quarantine
            </button>
          </div>
        </div>
      )}

      {/* Results Table */}
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-[#6B6682]">Analyzing file pairs...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B6682]">
            No duplicates found under the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682] dark:text-[#8E89A6]">
                  <th className="py-2.5 px-4 w-10">Pick</th>
                  <th className="py-2.5 px-4 font-medium">Method</th>
                  <th className="py-2.5 px-4 font-medium">Original Location</th>
                  <th className="py-2.5 px-4 font-medium">Duplicate Location</th>
                  <th className="py-2.5 px-4 font-medium text-right">Similarity</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                {items.map((pair) => {
                  const checked = selectedDupIds.has(pair.duplicate_id);
                  return (
                    <tr
                      key={pair.id}
                      className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`Select duplicate ${pair.duplicate_name}`}
                          onChange={(e) => {
                            const next = new Set(selectedDupIds);
                            if (e.target.checked) next.add(pair.duplicate_id);
                            else next.delete(pair.duplicate_id);
                            setSelectedDupIds(next);
                          }}
                          className="rounded border-[#C4B5FD] text-[#6D28D9]"
                        />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium text-[#6D28D9] dark:text-[#A78BFA]">
                        {duplicateMethodLabel(pair.method)}
                      </td>
                      <td className="py-3 px-4 max-w-[230px]">
                        <div className="font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                          {pair.original_name}
                        </div>
                        <div className="font-mono text-[11px] text-[#6B6682] truncate">
                          {pair.original_path} · {formatShortDate(pair.original_modified)}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[230px]">
                        <div className="font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                          {pair.duplicate_name}
                        </div>
                        <div className="font-mono text-[11px] text-[#6B6682] truncate">
                          {pair.duplicate_path} · {formatShortDate(pair.duplicate_modified)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {pair.similarity_pct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatBytes(pair.duplicate_size)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleDismiss(pair.id)}
                          className="text-xs text-[#6B6682] hover:text-[#111018] dark:hover:text-white underline cursor-pointer"
                        >
                          Keep Both
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
