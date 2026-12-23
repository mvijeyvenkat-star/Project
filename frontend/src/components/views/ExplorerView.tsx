import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  Search,
  X,
} from 'lucide-react';
import type { FileItem } from '../../types/sortiify.ts';
import { formatBytes, formatShortDate } from '../../utils/format.ts';

interface ExplorerViewProps {
  scanId: number | null;
}

interface ScannedFolder {
  id: number;
  relative_path: string;
  file_count: number;
  is_empty: number;
}

const CATEGORIES = [
  'all',
  'Documents',
  'Images',
  'Videos',
  'Audio',
  'Archives',
  'Code & Data',
  'Installers & Temp',
];

export function ExplorerView({ scanId }: ExplorerViewProps) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [folders, setFolders] = useState<ScannedFolder[]>([]);
  const [currentFolder, setCurrentFolder] = useState('');
  const [folderMode, setFolderMode] = useState(true);
  const [rootPath, setRootPath] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [ext, setExt] = useState('');
  const [category, setCategory] = useState('all');
  const [minSizeMb, setMinSizeMb] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'size_bytes' | 'name' | 'modified_at' | 'confidence'>('size_bytes');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(false);

  // Safe inline file preview modal (no window.open)
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    setCurrentFolder('');
    if (scanId) {
      void loadFolders();
    } else {
      setFolders([]);
      setRootPath(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  useEffect(() => {
    setPage(1);
  }, [scanId, currentFolder, folderMode, search, ext, category, minSizeMb, dateFrom, duplicatesOnly, sortBy, sortDir]);

  useEffect(() => {
    if (scanId) {
      void loadFiles();
    } else {
      setFiles([]);
      setTotal(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId, currentFolder, folderMode, page, search, ext, category, minSizeMb, dateFrom, duplicatesOnly, sortBy, sortDir]);

  async function loadFolders() {
    if (!scanId) return;
    try {
      const res = await fetch(`/api/folders?scanId=${scanId}`);
      const data = await res.json();
      setFolders((data.folders || []) as ScannedFolder[]);
      setRootPath(data.rootPath || null);
    } catch {
      setFolders([]);
    }
  }

  async function loadFiles() {
    if (!scanId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        scanId: String(scanId),
        page: String(page),
        limit: '50',
        sortBy,
        sortDir,
      });
      if (search.trim()) qs.set('search', search.trim());
      if (ext.trim()) qs.set('ext', ext.trim());
      if (category !== 'all') qs.set('category', category);
      if (minSizeMb.trim() && Number.isFinite(Number(minSizeMb))) {
        qs.set('minSize', String(Number(minSizeMb) * 1024 * 1024));
      }
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (duplicatesOnly) qs.set('duplicatesOnly', 'true');

      const hasActiveFilters = Boolean(search.trim() || ext.trim() || category !== 'all' || minSizeMb.trim() || dateFrom || duplicatesOnly);
      if (folderMode && !hasActiveFilters) {
        if (currentFolder) {
          qs.set('folder', currentFolder);
        } else {
          qs.set('rootOnly', 'true');
        }
      }

      const res = await fetch(`/api/files?${qs.toString()}`);
      const data = await res.json();
      setFiles(data.files || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } finally {
      setLoading(false);
    }
  }

  const childFolders = useMemo(() => {
    const prefix = currentFolder ? `${currentFolder}/` : '';
    const seen = new Set<string>();
    const list: Array<{ fullPath: string; name: string; fileCount: number }> = [];

    for (const f of folders) {
      const rel = f.relative_path.replace(/^\/+|\/+$/g, '');
      if (!rel) continue;
      if (prefix && !rel.startsWith(prefix)) continue;
      const rest = prefix ? rel.slice(prefix.length) : rel;
      if (!rest) continue;
      const firstSeg = rest.split('/')[0];
      const fullPath = prefix ? `${prefix}${firstSeg}` : firstSeg;
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);

      const exact = folders.find((item) => item.relative_path.replace(/^\/+|\/+$/g, '') === fullPath);
      list.push({
        fullPath,
        name: firstSeg,
        fileCount: exact?.file_count ?? 0,
      });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [folders, currentFolder]);

  const breadcrumbs = useMemo(() => {
    if (!currentFolder) return [];
    const parts = currentFolder.split('/').filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [currentFolder]);

  async function handleOpenFile(file: FileItem) {
    setPreviewFile(file);
    setPreviewText(null);
    setPreviewError(null);
    if (file.source_type === 'browser') {
      setPreviewError(
        'This file was scanned from your browser folder picker. Open it directly from your computer file manager or scan the folder via Local Host mode.'
      );
      return;
    }

    const extLower = (file.extension || '').toLowerCase();
    const isText = ['.txt', '.md', '.csv', '.json', '.py', '.js', '.ts', '.tsx', '.html', '.css', '.log', '.sql', '.xml', '.yaml', '.yml'].includes(extLower);
    if (!isText) return;

    setPreviewLoading(true);
    try {
      const res = await fetch(`/api/files/${file.id}/open`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Unable to open file.' }));
        setPreviewError(err.error || 'Unable to open file.');
        return;
      }
      const txt = await res.text();
      setPreviewText(txt.slice(0, 12000));
    } catch {
      setPreviewError('Could not load file contents.');
    } finally {
      setPreviewLoading(false);
    }
  }

  if (!scanId) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
        Scan a folder to browse directories, open real files, and filter indexed metadata.
      </div>
    );
  }

  const isFiltering = Boolean(search.trim() || ext.trim() || category !== 'all' || minSizeMb.trim() || dateFrom || duplicatesOnly);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-[#6B6682] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename or path..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
            />
          </div>
          <input
            type="text"
            value={ext}
            onChange={(e) => setExt(e.target.value)}
            placeholder="Extension (.pdf)"
            className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'all' ? 'All Categories' : c}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            value={minSizeMb}
            onChange={(e) => setMinSizeMb(e.target.value)}
            placeholder="Min MB"
            className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
          />
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Modified after date"
            className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-[#524E66] dark:text-[#A9A4BF] cursor-pointer">
              <input
                type="checkbox"
                checked={duplicatesOnly}
                onChange={(e) => setDuplicatesOnly(e.target.checked)}
              />
              <span>Show duplicate files only</span>
            </label>
            <label className="inline-flex items-center gap-2 text-[#524E66] dark:text-[#A9A4BF] cursor-pointer">
              <input
                type="checkbox"
                checked={folderMode}
                onChange={(e) => setFolderMode(e.target.checked)}
              />
              <span>Browse by folder</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[#6B6682]">Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="px-2.5 py-1 rounded-md border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
            >
              <option value="size_bytes">Size</option>
              <option value="name">Name</option>
              <option value="modified_at">Modified Date</option>
              <option value="confidence">Rule Match</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              className="px-2.5 py-1 rounded-md border border-[#E4E0F0] dark:border-[#2B2542] font-mono cursor-pointer"
            >
              {sortDir.toUpperCase()}
            </button>
          </div>
        </div>

        {/* Folder Breadcrumbs */}
        {folderMode && !isFiltering && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E4E0F0] dark:border-[#2B2542] text-xs">
            <FolderOpen className="w-4 h-4 text-[#6D28D9] dark:text-[#A78BFA] shrink-0" />
            <button
              type="button"
              onClick={() => setCurrentFolder('')}
              className={`px-2 py-0.5 rounded hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] font-mono cursor-pointer ${
                !currentFolder ? 'font-semibold text-[#6D28D9] dark:text-[#A78BFA]' : 'text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              {rootPath ? rootPath.split(/[\\/]/).filter(Boolean).pop() || rootPath : 'Root'}
            </button>
            {breadcrumbs.map((crumb) => (
              <div key={crumb.path} className="inline-flex items-center gap-1">
                <span className="text-[#8E89A6]">/</span>
                <button
                  type="button"
                  onClick={() => setCurrentFolder(crumb.path)}
                  className={`px-2 py-0.5 rounded hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] font-mono cursor-pointer ${
                    crumb.path === currentFolder
                      ? 'font-semibold text-[#6D28D9] dark:text-[#A78BFA]'
                      : 'text-[#524E66] dark:text-[#A9A4BF]'
                  }`}
                >
                  {crumb.name}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Subfolders Grid */}
      {folderMode && !isFiltering && childFolders.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {childFolders.map((sub) => (
            <button
              key={sub.fullPath}
              type="button"
              onClick={() => setCurrentFolder(sub.fullPath)}
              className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] hover:border-[#6D28D9] dark:hover:border-[#A78BFA] text-left transition-colors cursor-pointer"
            >
              <Folder className="w-4 h-4 text-[#6D28D9] dark:text-[#A78BFA] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                  {sub.name}
                </div>
                <div className="text-[11px] font-mono text-[#6B6682]">
                  {sub.fileCount} file{sub.fileCount === 1 ? '' : 's'}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-[#6B6682]">Loading file index...</div>
        ) : files.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B6682]">
            {folderMode && !isFiltering && childFolders.length > 0
              ? 'No loose files directly in this folder. Open a subfolder above to inspect its files.'
              : 'No files matched your search filters.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682] dark:text-[#8E89A6]">
                  <th className="py-2.5 px-4 font-medium">Name &amp; Path</th>
                  <th className="py-2.5 px-4 font-medium">Ext</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Modified</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                {files.map((f) => (
                  <tr key={f.id} className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529]">
                    <td className="py-2.5 px-4 max-w-[280px]">
                      <div className="font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                        {f.name}
                      </div>
                      <div className="font-mono text-[11px] text-[#6B6682] truncate">
                        {f.relative_path}
                        {f.is_duplicate ? ' · Duplicate' : ''}
                        {f.is_temp ? ' · Temp' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#524E66] dark:text-[#A9A4BF]">
                      {f.extension || '—'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {f.user_category || f.predicted_category}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatBytes(f.size_bytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6B6682] whitespace-nowrap">
                      {formatShortDate(f.modified_at)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleOpenFile(f)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#E4E0F0] dark:border-[#2B2542] hover:border-[#6D28D9] dark:hover:border-[#A78BFA] text-[#6D28D9] dark:text-[#A78BFA] text-[11px] font-medium cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-3 border-t border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between text-xs text-[#6B6682]">
          <span className="font-mono tabular-nums">
            Showing page {page} of {totalPages} ({total.toLocaleString()} total files)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded border border-[#E4E0F0] dark:border-[#2B2542] disabled:opacity-40 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded border border-[#E4E0F0] dark:border-[#2B2542] disabled:opacity-40 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-2xl rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#111018] dark:text-[#F4F3F8] truncate">
                  {previewFile.name}
                </h3>
                <p className="font-mono text-[11px] text-[#6B6682] truncate">
                  {previewFile.relative_path} · {formatBytes(previewFile.size_bytes)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewFile.source_type !== 'browser' && (
                  <a
                    href={`/api/files/${previewFile.id}/open?download=true`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="p-1.5 rounded-lg hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 max-h-[65vh] overflow-y-auto text-xs space-y-3">
              {previewError ? (
                <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
                  {previewError}
                </div>
              ) : previewLoading ? (
                <div className="text-[#6B6682]">Loading file content...</div>
              ) : ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes((previewFile.extension || '').toLowerCase()) ? (
                <img
                  src={`/api/files/${previewFile.id}/open`}
                  alt={previewFile.name}
                  className="max-h-[55vh] mx-auto rounded-lg border border-[#E4E0F0] dark:border-[#2B2542]"
                />
              ) : (previewFile.extension || '').toLowerCase() === '.pdf' ? (
                <iframe
                  title={previewFile.name}
                  src={`/api/files/${previewFile.id}/open`}
                  className="w-full h-[55vh] rounded-lg border border-[#E4E0F0] dark:border-[#2B2542]"
                />
              ) : previewText !== null ? (
                <pre className="p-3 rounded-lg bg-[#FAFAFC] dark:bg-[#0D0B14] border border-[#E4E0F0] dark:border-[#2B2542] font-mono text-[11px] whitespace-pre-wrap break-words">
                  {previewText || '(Empty text file)'}
                </pre>
              ) : (
                <div className="text-[#524E66] dark:text-[#A9A4BF] space-y-1">
                  <p>Inline preview is not available for <span className="font-mono">{previewFile.extension || 'this'}</span> files.</p>
                  <p>Use the Download button above to open it on your computer.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
