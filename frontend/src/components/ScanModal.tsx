import { useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  Folder,
  FolderOpen,
  HardDrive,
  Laptop,
  Loader2,
  X,
} from 'lucide-react';
import { scanBrowserFilesAndUpload } from '../utils/browserScanner.ts';

interface ScanModalProps {
  open: boolean;
  excludeHidden: boolean;
  onClose: () => void;
  onScanComplete: (scanId: number) => void;
}

interface DirListing {
  currentPath: string;
  parentPath: string | null;
  roots: Array<{ label: string; path: string }>;
  directories: Array<{ name: string; path: string }>;
}

export function ScanModal({
  open,
  excludeHidden,
  onClose,
  onScanComplete,
}: ScanModalProps) {
  const [mode, setMode] = useState<'computer' | 'server'>('computer');
  const [dirListing, setDirListing] = useState<DirListing | null>(null);
  const [customPath, setCustomPath] = useState('');
  const [loadingDir, setLoadingDir] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ processed: 0, total: 0, currentFile: '' });
  const [error, setError] = useState<string | null>(null);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open && mode === 'server' && !dirListing) {
      void fetchServerDir();
    }
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [open, mode, dirListing]);

  if (!open) return null;

  async function fetchServerDir(pathToLoad?: string) {
    setLoadingDir(true);
    setError(null);
    try {
      const qs = pathToLoad ? `?path=${encodeURIComponent(pathToLoad)}` : '';
      const res = await fetch(`/api/fs/browse${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to open directory');
      setDirListing(data);
      setCustomPath(data.currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to browse server folders');
    } finally {
      setLoadingDir(false);
    }
  }

  async function handleComputerFolderPicked(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setScanning(true);
    setProgress({ processed: 0, total: fileList.length, currentFile: 'Initializing...' });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const scanId = await scanBrowserFilesAndUpload({
        fileList,
        excludeHidden,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      setScanning(false);
      onScanComplete(scanId);
      onClose();
    } catch (err) {
      setScanning(false);
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      abortRef.current = null;
      if (folderInputRef.current) {
        folderInputRef.current.value = '';
      }
    }
  }

  async function handleStartServerScan() {
    if (!customPath.trim()) {
      setError('Select or enter a valid directory path.');
      return;
    }
    setError(null);
    setScanning(true);
    setProgress({ processed: 0, total: 0, currentFile: 'Discovering files...' });

    try {
      const res = await fetch('/api/scan/server', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: customPath.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to start server scan');

      const scanId = data.scan.id as number;
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const stRes = await fetch(`/api/scan/${scanId}/status`);
          const stData = await stRes.json();
          const sc = stData.scan;
          if (!sc) return;

          setProgress({
            processed: sc.processed_files || 0,
            total: sc.total_files || 0,
            currentFile: sc.current_file || 'Indexing...',
          });

          if (sc.status === 'completed') {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            setScanning(false);
            onScanComplete(scanId);
            onClose();
          } else if (sc.status === 'failed') {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            setScanning(false);
            setError(sc.error_message || 'Server scan failed');
          }
        } catch {
          // Retry on next poll
        }
      }, 350);
    } catch (err) {
      setScanning(false);
      setError(err instanceof Error ? err.message : 'Failed to start scan');
    }
  }

  function handleCancelScan() {
    abortRef.current?.abort();
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
    }
    setScanning(false);
  }

  const pct =
    progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between">
          <div>
            <h2
              id="scan-modal-title"
              className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]"
            >
              Scan a Real Folder
            </h2>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5">
              Sortiify scans only directories you explicitly choose. Private files are never uploaded to external servers.
            </p>
          </div>
          {!scanning && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scan dialog"
              className="p-2 rounded-lg text-[#6B6682] hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          {/* Source Selector Tabs */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#F3F1F9] dark:bg-[#1D192D]">
            <button
              type="button"
              disabled={scanning}
              onClick={() => {
                setMode('computer');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'computer'
                  ? 'bg-white dark:bg-[#151221] text-[#6D28D9] dark:text-[#A78BFA] shadow-xs'
                  : 'text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              <Laptop className="w-4 h-4" />
              <span>This Computer (Folder Picker)</span>
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => {
                setMode('server');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'server'
                  ? 'bg-white dark:bg-[#151221] text-[#6D28D9] dark:text-[#A78BFA] shadow-xs'
                  : 'text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              <HardDrive className="w-4 h-4" />
              <span>Local Host / Workspace Folder</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {scanning ? (
            <div className="py-6 space-y-4">
              <div className="flex items-center justify-between text-xs font-medium">
                <span className="inline-flex items-center gap-2 text-[#6D28D9] dark:text-[#A78BFA]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Scanning and hashing files...
                </span>
                <span className="font-mono tabular-nums text-[#524E66] dark:text-[#A9A4BF]">
                  {progress.processed} / {progress.total || '...'} ({pct}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#EFEBF9] dark:bg-[#231E36] overflow-hidden">
                <div
                  className="h-full bg-[#6D28D9] dark:bg-[#8B5CF6] transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="font-mono text-xs text-[#6B6682] dark:text-[#8E89A6] truncate">
                {progress.currentFile || 'Preparing file stream...'}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancelScan}
                  className="px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium text-[#524E66] dark:text-[#A9A4BF] hover:text-red-600 cursor-pointer"
                >
                  Cancel Scan
                </button>
              </div>
            </div>
          ) : mode === 'computer' ? (
            <div className="p-6 rounded-xl border border-dashed border-[#C4B5FD] dark:border-[#4C1D95] bg-[#FAF8FF] dark:bg-[#191529] text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#EDE9FE] dark:bg-[#2E1065] text-[#6D28D9] dark:text-[#C4B5FD] mx-auto flex items-center justify-center">
                <FolderOpen className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-semibold text-sm text-[#111018] dark:text-[#F4F3F8]">
                  Select any folder on your computer
                </h3>
                <p className="text-xs text-[#524E66] dark:text-[#A9A4BF] max-w-md mx-auto mt-1 leading-relaxed">
                  Computes SHA-256 checksums, perceptual image hashes, and document text features locally in your browser, then stores only file metadata in SQLite.
                </p>
              </div>

              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                className="hidden"
                onChange={(e) => void handleComputerFolderPicked(e.target.files)}
              />

              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="px-5 py-2.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Choose Computer Folder
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {dirListing?.roots.map((r) => (
                  <button
                    key={r.path}
                    type="button"
                    onClick={() => void fetchServerDir(r.path)}
                    className="px-2.5 py-1 rounded-md border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium text-[#524E66] dark:text-[#A9A4BF] hover:border-[#7C3AED] cursor-pointer"
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customPath}
                  onChange={(e) => setCustomPath(e.target.value)}
                  placeholder="/path/to/folder"
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] font-mono text-xs text-[#111018] dark:text-[#F4F3F8]"
                />
                <button
                  type="button"
                  onClick={() => void fetchServerDir(customPath)}
                  className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] cursor-pointer"
                >
                  Open
                </button>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                {dirListing?.parentPath && (
                  <button
                    type="button"
                    onClick={() => void fetchServerDir(dirListing.parentPath!)}
                    className="w-full px-3 py-2 flex items-center gap-2 text-xs text-[#524E66] dark:text-[#A9A4BF] hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] cursor-pointer text-left"
                  >
                    <ChevronUp className="w-4 h-4" />
                    <span>Parent Directory</span>
                  </button>
                )}
                {loadingDir ? (
                  <div className="p-4 text-xs text-[#6B6682]">Loading directories...</div>
                ) : dirListing && dirListing.directories.length > 0 ? (
                  dirListing.directories.map((d) => (
                    <button
                      key={d.path}
                      type="button"
                      onClick={() => void fetchServerDir(d.path)}
                      className="w-full px-3 py-2 flex items-center gap-2 text-xs text-[#111018] dark:text-[#F4F3F8] hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] cursor-pointer text-left"
                    >
                      <Folder className="w-4 h-4 text-[#7C3AED] dark:text-[#A78BFA] shrink-0" />
                      <span className="truncate">{d.name}</span>
                    </button>
                  ))
                ) : (
                  <div className="p-4 text-xs text-[#6B6682]">
                    No subdirectories inside this folder. Click "Scan This Directory" to inspect its files.
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => void handleStartServerScan()}
                  className="px-5 py-2.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Scan This Directory
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
