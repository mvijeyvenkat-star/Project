import { useEffect, useState } from 'react';
import { Download, FolderTree, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { downloadTextFile, formatBytes } from '../../utils/format.ts';

interface OrganizerViewProps {
  scanId: number | null;
  onRefreshAll: () => void;
}

interface CustomRule {
  id: string;
  matchType: 'extension' | 'keyword' | 'category';
  pattern: string;
  targetFolder: string;
}

interface PlanItem {
  fileId: number;
  name: string;
  sizeBytes: number;
  category: string;
  currentRelativePath: string;
  targetRelativePath: string;
  targetFolder: string;
  alreadyOrganized: boolean;
}

export function OrganizerView({ scanId, onRefreshAll }: OrganizerViewProps) {
  const [scheme, setScheme] = useState<'type' | 'date' | 'size' | 'custom'>('type');
  const [customRules, setCustomRules] = useState<CustomRule[]>([
    { id: 'r1', matchType: 'extension', pattern: '.pdf', targetFolder: 'Papers_PDF' },
    { id: 'r2', matchType: 'keyword', pattern: 'invoice', targetFolder: 'Finance_Invoices' },
  ]);
  const [previewItems, setPreviewItems] = useState<PlanItem[]>([]);
  const [folderSummary, setFolderSummary] = useState<
    Array<{ folder: string; count: number; totalBytes: number }>
  >([]);
  const [sourceType, setSourceType] = useState<'browser' | 'server'>('browser');
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    operationId: number;
    movedCount: number;
    sourceType: 'browser' | 'server';
    scriptSh: string;
    scriptPs1: string;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (scanId) {
      void loadPreview();
    } else {
      setPreviewItems([]);
      setFolderSummary([]);
    }
  }, [scanId, scheme]);

  async function loadPreview() {
    if (!scanId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/organize/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId, scheme, customRules }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Preview failed');
      setPreviewItems(data.items || []);
      setFolderSummary(data.summaryByFolder || []);
      setSourceType(data.scanSourceType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate plan');
    } finally {
      setLoading(false);
    }
  }

  async function handleExecute() {
    if (!scanId) return;
    setExecuting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/organize/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId, scheme, customRules }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Organization failed');
      setLastResult(data);
      setMessage(
        data.sourceType === 'server'
          ? `Moved ${data.movedCount} files into organized folders on disk.`
          : `Planned & recorded ${data.movedCount} file moves. Download the script below to apply directly to your local folder.`
      );
      await loadPreview();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setExecuting(false);
    }
  }

  async function handleUndoLast() {
    if (!lastResult) return;
    setError(null);
    try {
      const res = await fetch(`/api/recovery/undo/${lastResult.operationId}`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Undo failed');
      setMessage(`Restored ${data.restoredCount} files back to their original paths.`);
      setLastResult(null);
      await loadPreview();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Undo failed');
    }
  }

  if (!scanId) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
        Scan a folder first to generate a smart organization plan.
      </div>
    );
  }

  const pendingMoves = previewItems.filter((i) => !i.alreadyOrganized);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Smart File Organization Plan
            </h2>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5">
              Preview every destination folder before applying any move. All actions are recorded with undo support.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'type', label: 'By Category' },
                { id: 'date', label: 'By Date' },
                { id: 'size', label: 'By Size' },
                { id: 'custom', label: 'Custom Rules' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScheme(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  scheme === opt.id
                    ? 'bg-[#6D28D9] text-white dark:bg-[#7C3AED]'
                    : 'bg-[#F3F1F9] dark:bg-[#1D192D] text-[#524E66] dark:text-[#A9A4BF] hover:text-[#111018] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {scheme === 'custom' && (
          <div className="pt-4 border-t border-[#E4E0F0] dark:border-[#2B2542] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111018] dark:text-[#F4F3F8]">
                Custom Organization Rules
              </span>
              <button
                type="button"
                onClick={() =>
                  setCustomRules((prev) => [
                    ...prev,
                    {
                      id: String(Date.now()),
                      matchType: 'extension',
                      pattern: '.csv',
                      targetFolder: 'Datasets',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Rule</span>
              </button>
            </div>

            <div className="space-y-2">
              {customRules.map((rule) => (
                <div key={rule.id} className="flex flex-wrap items-center gap-2">
                  <select
                    value={rule.matchType}
                    onChange={(e) =>
                      setCustomRules((prev) =>
                        prev.map((r) =>
                          r.id === rule.id
                            ? { ...r, matchType: e.target.value as CustomRule['matchType'] }
                            : r
                        )
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
                  >
                    <option value="extension">Extension</option>
                    <option value="keyword">Filename Keyword</option>
                    <option value="category">Smart Category</option>
                  </select>
                  <input
                    type="text"
                    value={rule.pattern}
                    onChange={(e) =>
                      setCustomRules((prev) =>
                        prev.map((r) =>
                          r.id === rule.id ? { ...r, pattern: e.target.value } : r
                        )
                      )
                    }
                    placeholder="Pattern (e.g. .pdf or invoice)"
                    className="px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
                  />
                  <span className="text-xs text-[#6B6682]">to folder</span>
                  <input
                    type="text"
                    value={rule.targetFolder}
                    onChange={(e) =>
                      setCustomRules((prev) =>
                        prev.map((r) =>
                          r.id === rule.id ? { ...r, targetFolder: e.target.value } : r
                        )
                      )
                    }
                    placeholder="Target folder"
                    className="px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCustomRules((prev) => prev.filter((r) => r.id !== rule.id))
                    }
                    aria-label="Remove rule"
                    className="p-1.5 text-[#6B6682] hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadPreview()}
              className="px-3 py-1.5 rounded-lg border border-[#6D28D9] text-xs font-semibold text-[#6D28D9] dark:text-[#A78BFA] cursor-pointer"
            >
              Refresh Custom Preview
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {message && (
          <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
            <span>{message}</span>
            <div className="flex items-center gap-2">
              {lastResult && lastResult.sourceType === 'browser' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile('sortiify-organize.sh', lastResult.scriptSh)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>macOS/Linux (.sh)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile('sortiify-organize.ps1', lastResult.scriptPs1)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Windows (.ps1)</span>
                  </button>
                </>
              )}
              {lastResult && (
                <button
                  type="button"
                  onClick={() => void handleUndoLast()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Undo Organization</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Destination Folder Summary */}
        {folderSummary.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2">
            {folderSummary.map((fs) => (
              <div
                key={fs.folder}
                className="p-3 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111018] dark:text-[#F4F3F8] truncate">
                  <FolderTree className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#A78BFA] shrink-0" />
                  <span className="truncate">{fs.folder}</span>
                </div>
                <div className="font-mono text-[11px] text-[#6B6682] dark:text-[#8E89A6] mt-1 tabular-nums">
                  {fs.count} files · {formatBytes(fs.totalBytes)}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="text-xs text-[#524E66] dark:text-[#A9A4BF] font-mono tabular-nums">
            {pendingMoves.length} of {previewItems.length} files require relocation
            {sourceType === 'server' ? ' · Direct server disk move' : ' · Tracked + OS script export'}
          </div>
          <button
            type="button"
            disabled={executing || pendingMoves.length === 0}
            onClick={() => void handleExecute()}
            className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {executing ? 'Applying Plan...' : `Execute Plan (${pendingMoves.length} Files)`}
          </button>
        </div>
      </div>

      {/* Preview Table */}
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        <div className="px-6 py-3.5 border-b border-[#E4E0F0] dark:border-[#2B2542] text-xs font-semibold text-[#111018] dark:text-[#F4F3F8]">
          Organization Preview ({Math.min(previewItems.length, 150)} shown)
        </div>
        {loading ? (
          <div className="p-6 text-xs text-[#6B6682]">Building organization plan...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682] dark:text-[#8E89A6]">
                  <th className="py-2.5 px-4 font-medium">File</th>
                  <th className="py-2.5 px-4 font-medium">Current Path</th>
                  <th className="py-2.5 px-4 font-medium">Destination Path</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                {previewItems.slice(0, 150).map((item) => (
                  <tr key={item.fileId} className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529]">
                    <td className="py-2.5 px-4 font-medium text-[#111018] dark:text-[#F4F3F8] max-w-[180px] truncate">
                      {item.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#6B6682] dark:text-[#8E89A6] max-w-[220px] truncate">
                      {item.currentRelativePath}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] max-w-[240px] truncate">
                      {item.alreadyOrganized ? (
                        <span className="text-[#6B6682]">Already in target folder</span>
                      ) : (
                        <span className="text-[#6D28D9] dark:text-[#A78BFA]">
                          {item.targetRelativePath}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-[#524E66] dark:text-[#A9A4BF] whitespace-nowrap">
                      {item.category}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatBytes(item.sizeBytes)}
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
