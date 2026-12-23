import { useEffect, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import type { FileItem } from '../../types/sortiify.ts';
import { downloadTextFile } from '../../utils/format.ts';

interface RenamerViewProps {
  scanId: number | null;
  onRefreshAll: () => void;
}

interface RenamePreviewItem {
  fileId: number;
  originalName: string;
  newName: string;
  relativePath: string;
  newRelativePath: string;
  hasConflict: boolean;
  unchanged: boolean;
}

export function RenamerView({ scanId, onRefreshAll }: RenamerViewProps) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [caseMode, setCaseMode] = useState<'none' | 'lower' | 'upper' | 'title' | 'kebab' | 'snake'>('none');
  const [pattern, setPattern] = useState('{prefix}{name}{suffix}_{num}{ext}');
  const [numberingStart, setNumberingStart] = useState(1);
  const [numberingPad, setNumberingPad] = useState(3);
  const [preview, setPreview] = useState<RenamePreviewItem[]>([]);
  const [lastOp, setLastOp] = useState<{
    operationId: number;
    renamedCount: number;
    sourceType: 'browser' | 'server';
    scriptSh: string;
    scriptPs1: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (scanId) {
      void loadFiles();
    } else {
      setFiles([]);
      setSelectedIds(new Set());
    }
  }, [scanId]);

  useEffect(() => {
    if (scanId && selectedIds.size > 0) {
      void loadPreview();
    } else {
      setPreview([]);
    }
  }, [
    scanId,
    selectedIds,
    prefix,
    suffix,
    findText,
    replaceText,
    useRegex,
    caseMode,
    pattern,
    numberingStart,
    numberingPad,
  ]);

  async function loadFiles() {
    if (!scanId) return;
    const res = await fetch(`/api/files?scanId=${scanId}&limit=200&sortBy=name&sortDir=asc`);
    const data = await res.json();
    const list = (data.files || []) as FileItem[];
    setFiles(list);
    setSelectedIds(new Set(list.slice(0, 10).map((f) => f.id)));
  }

  async function loadPreview() {
    if (!scanId || selectedIds.size === 0) return;
    const res = await fetch('/api/rename/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scanId,
        fileIds: Array.from(selectedIds),
        prefix,
        suffix,
        findText,
        replaceText,
        useRegex,
        caseMode,
        pattern,
        numberingStart,
        numberingPad,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setPreview(data.items || []);
    }
  }

  async function handleExecute() {
    if (!scanId || selectedIds.size === 0) return;
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/rename/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId,
          fileIds: Array.from(selectedIds),
          prefix,
          suffix,
          findText,
          replaceText,
          useRegex,
          caseMode,
          pattern,
          numberingStart,
          numberingPad,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rename failed');
      setLastOp(data);
      setMessage(`Renamed ${data.renamedCount} files successfully.`);
      await loadFiles();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  async function handleUndo() {
    if (!lastOp) return;
    const res = await fetch(`/api/recovery/undo/${lastOp.operationId}`, {
      method: 'POST',
    });
    const data = await res.json();
    if (res.ok) {
      setMessage(`Reverted ${data.restoredCount} filenames back to original names.`);
      setLastOp(null);
      await loadFiles();
      onRefreshAll();
    }
  }

  if (!scanId) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
        Scan a folder to select files for bulk renaming.
      </div>
    );
  }

  const hasConflicts = preview.some((p) => p.hasConflict);
  const changedCount = preview.filter((p) => !p.unchanged).length;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Bulk File Renamer
            </h2>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5">
              Tokens: <span className="font-mono">{'{prefix} {name} {suffix} {date} {num} {ext}'}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={changedCount === 0 || hasConflicts}
            onClick={() => void handleExecute()}
            className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Apply Rename ({changedCount} Files)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
              Prefix
            </label>
            <input
              type="text"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="e.g. proj_"
              className="w-full px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
              Suffix
            </label>
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              placeholder="e.g. _v2"
              className="w-full px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
              Find Text
            </label>
            <input
              type="text"
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              placeholder="Text or regex"
              className="w-full px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
              Replace With
            </label>
            <input
              type="text"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="Replacement"
              className="w-full px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
              Custom Naming Pattern
            </label>
            <input
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
              Case Style
            </label>
            <select
              value={caseMode}
              onChange={(e) => setCaseMode(e.target.value as typeof caseMode)}
              className="w-full px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
            >
              <option value="none">Keep Original</option>
              <option value="lower">lowercase</option>
              <option value="upper">UPPERCASE</option>
              <option value="title">Title Case</option>
              <option value="kebab">kebab-case</option>
              <option value="snake">snake_case</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
                Start #
              </label>
              <input
                type="number"
                min={0}
                value={numberingStart}
                onChange={(e) => setNumberingStart(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#6B6682] mb-1">
                Pad Digits
              </label>
              <input
                type="number"
                min={1}
                max={6}
                value={numberingPad}
                onChange={(e) => setNumberingPad(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-[#524E66] dark:text-[#A9A4BF] cursor-pointer">
          <input
            type="checkbox"
            checked={useRegex}
            onChange={(e) => setUseRegex(e.target.checked)}
          />
          <span>Interpret Find Text as Regular Expression</span>
        </label>

        {error && (
          <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
            <span>{message}</span>
            <div className="flex items-center gap-2">
              {lastOp?.sourceType === 'browser' && (
                <>
                  <button
                    type="button"
                    onClick={() => downloadTextFile('sortiify-rename.sh', lastOp.scriptSh)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>.sh Script</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile('sortiify-rename.ps1', lastOp.scriptPs1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-xs cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>.ps1 Script</span>
                  </button>
                </>
              )}
              {lastOp && (
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-700 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Undo Rename</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between text-xs font-semibold">
            <span>Select Files ({selectedIds.size} selected)</span>
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size === files.length) setSelectedIds(new Set());
                else setSelectedIds(new Set(files.map((f) => f.id)));
              }}
              className="text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
            >
              {selectedIds.size === files.length ? 'Clear' : 'Select All'}
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
            {files.map((f) => (
              <label
                key={f.id}
                className="px-4 py-2.5 flex items-center gap-3 hover:bg-[#FAF8FF] dark:hover:bg-[#191529] cursor-pointer text-xs"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(f.id)}
                  onChange={(e) => {
                    const next = new Set(selectedIds);
                    if (e.target.checked) next.add(f.id);
                    else next.delete(f.id);
                    setSelectedIds(next);
                  }}
                />
                <div className="min-w-0">
                  <div className="font-medium truncate text-[#111018] dark:text-[#F4F3F8]">
                    {f.name}
                  </div>
                  <div className="font-mono text-[11px] text-[#6B6682] truncate">
                    {f.relative_path}
                  </div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E0F0] dark:border-[#2B2542] text-xs font-semibold">
            Live Rename Preview
          </div>
          {preview.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6B6682]">
              Select one or more files on the left to preview renamed outputs.
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
              {preview.map((item) => (
                <div key={item.fileId} className="px-4 py-2.5 text-xs space-y-0.5">
                  <div className="font-mono text-[11px] text-[#6B6682] truncate">
                    {item.originalName}
                  </div>
                  <div
                    className={`font-mono font-medium truncate ${
                      item.hasConflict
                        ? 'text-red-600 dark:text-red-400'
                        : item.unchanged
                        ? 'text-[#6B6682]'
                        : 'text-[#6D28D9] dark:text-[#A78BFA]'
                    }`}
                  >
                    → {item.newName} {item.hasConflict ? '(Collision!)' : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
