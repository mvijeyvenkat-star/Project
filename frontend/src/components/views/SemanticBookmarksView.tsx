import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkPlus,
  Clock,
  Download,
  ExternalLink,
  FolderPlus,
  Pencil,
  Search,
  Star,
  StickyNote,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { FileItem } from '../../types/sortiify.ts';
import { formatBytes, formatDateTime, formatShortDate } from '../../utils/format.ts';

interface SemanticBookmarksViewProps {
  scanId: number | null;
}

interface BookmarkCategoryRecord {
  id: number;
  name: string;
  is_custom: boolean;
  bookmark_count: number;
  created_at: string;
}

type BookmarkFileStatus = 'available' | 'missing' | 'moved' | 'local_browser';

interface BookmarkItem {
  id: number;
  file_id: number | null;
  scan_id: number | null;
  source_type: 'browser' | 'server';
  root_path: string | null;
  relative_path: string | null;
  file_name: string;
  file_path: string;
  file_size: number;
  file_hash: string | null;
  extension: string;
  title: string;
  description: string;
  tags: string[];
  category: string;
  notes: string;
  is_favorite: boolean;
  content_excerpt: string;
  file_status: BookmarkFileStatus;
  moved_to_path: string | null;
  can_open_directly: boolean;
  relevance_score: number | null;
  match_reasons: string[];
  created_at: string;
  updated_at: string;
  last_accessed_at: string | null;
}

interface BookmarkStats {
  total: number;
  favorites: number;
  missingOrMoved: number;
  categoriesCount: number;
}

export function SemanticBookmarksView({ scanId }: SemanticBookmarksViewProps) {
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [favorites, setFavorites] = useState<BookmarkItem[]>([]);
  const [recent, setRecent] = useState<BookmarkItem[]>([]);
  const [categories, setCategories] = useState<BookmarkCategoryRecord[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [stats, setStats] = useState<BookmarkStats>({
    total: 0,
    favorites: 0,
    missingOrMoved: 0,
    categoriesCount: 7,
  });

  // Search & Filters
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [activeTag, setActiveTag] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'relevance' | 'date' | 'name' | 'category' | 'accessed'>('date');

  // UI state
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BookmarkItem | null>(null);
  const [sourceMode, setSourceMode] = useState<'scanned' | 'path'>('scanned');
  const [scannedFiles, setScannedFiles] = useState<FileItem[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string>('');
  const [manualFilePath, setManualFilePath] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState('Important Files');
  const [formDescription, setFormDescription] = useState('');
  const [formTags, setFormTags] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formFavorite, setFormFavorite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Remove confirmation banner
  const [removeTarget, setRemoveTarget] = useState<BookmarkItem | null>(null);

  // Safe inline file preview modal
  const [previewItem, setPreviewItem] = useState<BookmarkItem | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    void loadBookmarks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory, activeTag, favoritesOnly, sortBy]);

  // Debounced semantic search while typing
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBookmarks(query);
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  async function loadBookmarks(overrideQuery?: string) {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      const q = (overrideQuery ?? query).trim();
      if (q) qs.set('q', q);
      if (activeCategory !== 'all') qs.set('category', activeCategory);
      if (activeTag !== 'all') qs.set('tag', activeTag);
      if (favoritesOnly) qs.set('favoritesOnly', 'true');
      qs.set('sortBy', q && sortBy === 'date' ? 'relevance' : sortBy);

      const res = await fetch(`/api/bookmarks?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to load semantic bookmarks.');
        return;
      }
      setBookmarks((data.bookmarks || []) as BookmarkItem[]);
      setFavorites((data.favorites || []) as BookmarkItem[]);
      setRecent((data.recent || []) as BookmarkItem[]);
      setCategories((data.categories || []) as BookmarkCategoryRecord[]);
      setAllTags((data.allTags || []) as string[]);
      if (data.stats) setStats(data.stats as BookmarkStats);
    } catch {
      setError('Could not reach the Sortiify server to load bookmarks.');
    } finally {
      setLoading(false);
    }
  }

  async function loadScannedFilesForPicker() {
    if (!scanId) {
      setScannedFiles([]);
      setSourceMode('path');
      return;
    }
    try {
      const res = await fetch(`/api/files?scanId=${scanId}&limit=100&sortBy=modified_at&sortDir=desc`);
      const data = await res.json();
      const list = (data.files || []) as FileItem[];
      setScannedFiles(list);
      setSourceMode(list.length > 0 ? 'scanned' : 'path');
    } catch {
      setScannedFiles([]);
      setSourceMode('path');
    }
  }

  function openAddModal() {
    setEditing(null);
    setModalError(null);
    setSelectedFileId('');
    setManualFilePath('');
    setFormTitle('');
    setFormCategory(activeCategory !== 'all' ? activeCategory : 'Important Files');
    setFormDescription('');
    setFormTags('');
    setFormNotes('');
    setFormFavorite(false);
    setModalOpen(true);
    void loadScannedFilesForPicker();
  }

  function openEditModal(item: BookmarkItem) {
    setEditing(item);
    setModalError(null);
    setFormTitle(item.title);
    setFormCategory(item.category);
    setFormDescription(item.description);
    setFormTags(item.tags.join(', '));
    setFormNotes(item.notes);
    setFormFavorite(item.is_favorite);
    setModalOpen(true);
  }

  async function handleSaveBookmark(e: React.FormEvent) {
    e.preventDefault();
    setModalError(null);
    setError(null);
    setNotice(null);

    if (!editing) {
      if (sourceMode === 'scanned' && !selectedFileId) {
        setModalError('Select a scanned file to bookmark, or switch to Authorized File or Folder Path.');
        return;
      }
      if (sourceMode === 'path' && !manualFilePath.trim()) {
        setModalError('Enter a valid file or folder path inside an authorized workspace directory.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload = editing
        ? {
            title: formTitle.trim(),
            category: formCategory,
            description: formDescription.trim(),
            tags: formTags,
            notes: formNotes.trim(),
            isFavorite: formFavorite,
          }
        : {
            fileId: sourceMode === 'scanned' ? Number(selectedFileId) : null,
            filePath: sourceMode === 'path' ? manualFilePath.trim() : undefined,
            title: formTitle.trim() || undefined,
            category: formCategory,
            description: formDescription.trim(),
            tags: formTags,
            notes: formNotes.trim(),
            isFavorite: formFavorite,
          };

      const res = await fetch(editing ? `/api/bookmarks/${editing.id}` : '/api/bookmarks', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || 'Could not save bookmark.');
        return;
      }
      setModalOpen(false);
      setNotice(
        editing
          ? `Updated bookmark "${data.bookmark?.title || formTitle}".`
          : `Saved semantic bookmark "${data.bookmark?.title || formTitle}".`
      );
      await loadBookmarks();
    } catch {
      setModalError('Could not save bookmark. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleFavorite(item: BookmarkItem) {
    setError(null);
    try {
      const res = await fetch(`/api/bookmarks/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isFavorite: !item.is_favorite }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Could not update favourite status.');
        return;
      }
      await loadBookmarks();
    } catch {
      setError('Failed to update favourite status.');
    }
  }

  async function handleConfirmRemove() {
    if (!removeTarget) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/bookmarks/${removeTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not remove bookmark.');
        return;
      }
      const title = removeTarget.title;
      setRemoveTarget(null);
      setNotice(`Removed bookmark "${title}". Your original file on disk was kept safe.`);
      await loadBookmarks();
    } catch {
      setError('Could not remove bookmark.');
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const name = newCategoryName.trim();
    if (!name) return;
    try {
      const res = await fetch('/api/bookmarks/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create category.');
        return;
      }
      setNewCategoryName('');
      setShowNewCategory(false);
      setNotice(`Created custom category "${data.category.name}".`);
      await loadBookmarks();
    } catch {
      setError('Failed to create category.');
    }
  }

  async function handleDeleteCategory(cat: BookmarkCategoryRecord) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/bookmarks/categories/${cat.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not remove category.');
        return;
      }
      if (activeCategory === cat.name) setActiveCategory('all');
      setNotice(`Removed custom category "${cat.name}".`);
      await loadBookmarks();
    } catch {
      setError('Could not remove category.');
    }
  }

  async function handleOpenBookmark(item: BookmarkItem) {
    setError(null);
    setNotice(null);

    if (item.file_status === 'local_browser') {
      await fetch(`/api/bookmarks/${item.id}/access`, { method: 'POST' }).catch(() => {});
      setNotice(
        `"${item.file_name}" is from a browser folder scan. Open it in your file manager at "${item.file_path}" (recent access updated).`
      );
      void loadBookmarks();
      return;
    }

    if (item.file_status === 'missing') {
      setError(
        `"${item.file_name}" could not be found at "${item.file_path}". It may have been moved or removed outside Sortiify.`
      );
      return;
    }

    setPreviewItem(item);
    setPreviewText(null);
    const ext = item.extension.toLowerCase();
    const isTextLike = [
      '.txt', '.md', '.csv', '.json', '.py', '.js', '.ts', '.tsx', '.html', '.css', '.log',
    ].includes(ext);

    if (isTextLike) {
      setPreviewLoading(true);
      try {
        const res = await fetch(`/api/bookmarks/${item.id}/open`);
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setPreviewText(data.error || 'Unable to load preview.');
        } else {
          setPreviewText((await res.text()).slice(0, 12000));
        }
      } catch {
        setPreviewText('Could not load file preview.');
      } finally {
        setPreviewLoading(false);
      }
    } else {
      await fetch(`/api/bookmarks/${item.id}/access`, { method: 'POST' }).catch(() => {});
    }
    void loadBookmarks();
  }

  async function handleDownloadBookmark(item: BookmarkItem) {
    if (!item.can_open_directly) {
      setNotice(`"${item.file_name}" cannot be downloaded directly from the server.`);
      return;
    }
    try {
      const res = await fetch(`/api/bookmarks/${item.id}/open?download=true`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Unable to download bookmarked file.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.file_name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      void loadBookmarks();
    } catch {
      setError('Download failed.');
    }
  }

  function statusBadge(item: BookmarkItem) {
    switch (item.file_status) {
      case 'available':
        return (
          <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
            Available
          </span>
        );
      case 'moved':
        return (
          <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
            Moved
          </span>
        );
      case 'missing':
        return (
          <span className="px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] font-medium">
            Missing
          </span>
        );
      case 'local_browser':
      default:
        return (
          <span className="px-2 py-0.5 rounded bg-[#F3F1F9] dark:bg-[#1F1A31] text-[#524E66] dark:text-[#C4B5FD] text-[11px] font-medium">
            Local Folder
          </span>
        );
    }
  }

  const showQuickSections = useMemo(
    () => !query.trim() && activeCategory === 'all' && activeTag === 'all' && !favoritesOnly,
    [query, activeCategory, activeTag, favoritesOnly]
  );

  const isPreviewImage = previewItem
    ? ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(previewItem.extension.toLowerCase())
    : false;
  const isPreviewPdf = previewItem ? previewItem.extension.toLowerCase() === '.pdf' : false;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold text-[#111018] dark:text-[#F4F3F8] flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-[#6D28D9] dark:text-[#A78BFA]" />
            <span>Semantic Bookmarks</span>
          </h1>
          <p className="text-xs text-[#6B6682] dark:text-[#A9A4BF] mt-0.5">
            Save important files and folders with titles, notes, tags, and categories — then search locally using indexed filenames, metadata, descriptions, and content.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowNewCategory((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] hover:border-[#7C3AED] text-xs font-medium cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>New Category</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-xs font-semibold cursor-pointer"
          >
            <BookmarkPlus className="w-4 h-4" />
            <span>Add Bookmark</span>
          </button>
        </div>
      </div>

      {/* Overview KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4">
          <div className="text-[11px] font-medium text-[#6B6682] dark:text-[#A9A4BF]">
            Total Bookmarks
          </div>
          <div className="text-xl font-bold font-mono mt-1">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4">
          <div className="text-[11px] font-medium text-[#6B6682] dark:text-[#A9A4BF]">
            Favourites
          </div>
          <div className="text-xl font-bold font-mono mt-1">{stats.favorites}</div>
        </div>
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4">
          <div className="text-[11px] font-medium text-[#6B6682] dark:text-[#A9A4BF]">
            Categories
          </div>
          <div className="text-xl font-bold font-mono mt-1">{stats.categoriesCount}</div>
        </div>
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4">
          <div className="text-[11px] font-medium text-[#6B6682] dark:text-[#A9A4BF]">
            Moved / Missing
          </div>
          <div
            className={`text-xl font-bold font-mono mt-1 ${
              stats.missingOrMoved > 0 ? 'text-amber-600 dark:text-amber-400' : ''
            }`}
          >
            {stats.missingOrMoved}
          </div>
        </div>
      </div>

      {/* Add Custom Category Inline Form */}
      {showNewCategory && (
        <form
          onSubmit={(e) => void handleAddCategory(e)}
          className="rounded-xl border border-[#DDD6FE] dark:border-[#3B2E63] bg-[#FAF8FF] dark:bg-[#1B162C] p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="Custom category name (e.g. Research Papers, Tax 2026)"
            className="flex-1 px-3.5 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#0D0B14] text-xs"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#6D28D9] text-white text-xs font-semibold cursor-pointer"
            >
              Save Category
            </button>
            <button
              type="button"
              onClick={() => setShowNewCategory(false)}
              className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Feedback Banners */}
      {notice && (
        <div className="rounded-lg border border-[#DDD6FE] dark:border-[#3B2E63] bg-[#F5F3FF] dark:bg-[#1B162C] px-4 py-2.5 text-xs text-[#4C1D95] dark:text-[#DDD6FE] flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Remove Confirmation Banner */}
      {removeTarget && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Remove bookmark <strong>{removeTarget.title}</strong>? Your original file at{' '}
              <span className="font-mono">{removeTarget.file_path}</span> will <strong>not</strong> be deleted.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRemoveTarget(null)}
              className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmRemove()}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Remove Bookmark
            </button>
          </div>
        </div>
      )}

      {/* Semantic Search Bar & Filters */}
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#6B6682] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search by meaning, description, notes, or content (e.g. "university thesis notes", "tax receipts")...'
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs sm:text-sm focus:outline-none focus:border-[#7C3AED]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                favoritesOnly
                  ? 'border-[#7C3AED] bg-[#EDE9FE] dark:bg-[#2E1065]/70 text-[#5B21B6] dark:text-[#DDD6FE]'
                  : 'border-[#E4E0F0] dark:border-[#2B2542] text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
              <span>Favourites</span>
            </button>

            <select
              aria-label="Filter by tag"
              value={activeTag}
              onChange={(e) => setActiveTag(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
            >
              <option value="all">All Tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort bookmarks"
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as 'relevance' | 'date' | 'name' | 'category' | 'accessed'
                )
              }
              className="px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs"
            >
              <option value="date">Sort: Date Added</option>
              <option value="relevance">Sort: Relevance</option>
              <option value="name">Sort: Name</option>
              <option value="category">Sort: Category</option>
              <option value="accessed">Sort: Recently Accessed</option>
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E4E0F0] dark:border-[#2B2542]">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`px-3 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
              activeCategory === 'all'
                ? 'bg-[#6D28D9] text-white'
                : 'bg-[#F3F1F9] dark:bg-[#1F1A31] text-[#524E66] dark:text-[#C4B5FD] hover:bg-[#EDE9FE] dark:hover:bg-[#2B2542]'
            }`}
          >
            All ({stats.total})
          </button>
          {categories.map((cat) => (
            <div key={cat.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => setActiveCategory(cat.name)}
                className={`px-3 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  activeCategory === cat.name
                    ? 'bg-[#6D28D9] text-white'
                    : 'bg-[#F3F1F9] dark:bg-[#1F1A31] text-[#524E66] dark:text-[#C4B5FD] hover:bg-[#EDE9FE] dark:hover:bg-[#2B2542]'
                }`}
              >
                {cat.name} ({cat.bookmark_count})
              </button>
              {cat.is_custom && cat.bookmark_count === 0 && (
                <button
                  type="button"
                  onClick={() => void handleDeleteCategory(cat)}
                  className="ml-0.5 p-1 text-[#8E89A6] hover:text-red-500 cursor-pointer"
                  aria-label={`Delete custom category ${cat.name}`}
                  title="Remove unused custom category"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Favourites & Recently Accessed Quick Access */}
      {showQuickSections && (favorites.length > 0 || recent.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {favorites.length > 0 && (
            <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[#524E66] dark:text-[#A9A4BF] flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#A78BFA] fill-current" />
                <span>Favourites</span>
              </h2>
              <div className="space-y-2">
                {favorites.slice(0, 4).map((item) => (
                  <div
                    key={`fav-${item.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FAF8FF] dark:bg-[#1B162C] border border-[#E4E0F0] dark:border-[#2B2542]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{item.title}</div>
                      <div className="text-[11px] text-[#6B6682] dark:text-[#8E89A6] truncate">
                        {item.category} · {item.file_name}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOpenBookmark(item)}
                      className="px-2.5 py-1 rounded bg-[#6D28D9] text-white text-[11px] font-medium shrink-0 cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recent.length > 0 && (
            <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-4 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[#524E66] dark:text-[#A9A4BF] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#A78BFA]" />
                <span>Recently Accessed</span>
              </h2>
              <div className="space-y-2">
                {recent.slice(0, 4).map((item) => (
                  <div
                    key={`rec-${item.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FAF8FF] dark:bg-[#1B162C] border border-[#E4E0F0] dark:border-[#2B2542]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{item.title}</div>
                      <div className="text-[11px] text-[#6B6682] dark:text-[#8E89A6] truncate">
                        Opened {formatDateTime(item.last_accessed_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOpenBookmark(item)}
                      className="px-2.5 py-1 rounded border border-[#E4E0F0] dark:border-[#2B2542] hover:border-[#7C3AED] text-[11px] font-medium shrink-0 cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bookmark Cards Grid */}
      {loading ? (
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-xs text-[#6B6682]">
          Loading semantic bookmarks...
        </div>
      ) : bookmarks.length === 0 ? (
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center space-y-2.5">
          <Bookmark className="w-8 h-8 mx-auto text-[#7C3AED] opacity-75" />
          <p className="text-sm font-semibold text-[#111018] dark:text-[#F4F3F8]">
            {query.trim() ? 'No matching bookmarks found' : 'No semantic bookmarks yet'}
          </p>
          <p className="text-xs text-[#6B6682] dark:text-[#A9A4BF] max-w-md mx-auto">
            {query.trim()
              ? `No saved bookmarks semantically matched "${query.trim()}". Try broader keywords or clear active filters.`
              : 'Click "Add Bookmark" to save any real scanned file with a custom title, description, tags, category, and personal notes.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bookmarks.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-5 flex flex-col justify-between gap-4 hover:border-[#C4B5FD] dark:hover:border-[#4C1D95] transition-colors"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[#111018] dark:text-[#F4F3F8] truncate">
                        {item.title}
                      </h3>
                      {item.relevance_score !== null && (
                        <span className="px-2 py-0.5 rounded bg-[#EDE9FE] dark:bg-[#2E1065]/70 text-[#5B21B6] dark:text-[#DDD6FE] text-[11px] font-mono">
                          Match {item.relevance_score}%
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-[#F3F1F9] dark:bg-[#1F1A31] text-[11px] font-medium text-[#524E66] dark:text-[#C4B5FD]">
                        {item.category}
                      </span>
                      {statusBadge(item)}
                      <span className="text-[11px] font-mono text-[#6B6682] dark:text-[#8E89A6]">
                        {formatBytes(item.file_size)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleFavorite(item)}
                    aria-label={item.is_favorite ? 'Remove from favourites' : 'Mark as favourite'}
                    title={item.is_favorite ? 'Remove from favourites' : 'Mark as favourite'}
                    className={`p-1.5 rounded-lg cursor-pointer shrink-0 ${
                      item.is_favorite
                        ? 'text-[#6D28D9] dark:text-[#A78BFA] bg-[#EDE9FE] dark:bg-[#2E1065]/60'
                        : 'text-[#8E89A6] hover:bg-[#F3F1F9] dark:hover:bg-[#1F1A31]'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${item.is_favorite ? 'fill-current' : ''}`} />
                  </button>
                </div>

                <div className="text-[11px] font-mono text-[#6B6682] dark:text-[#8E89A6] truncate" title={item.file_path}>
                  {item.file_name} — {item.file_path}
                </div>

                {item.file_status === 'moved' && item.moved_to_path && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                    Moved file detected at <span className="font-mono">{item.moved_to_path}</span>
                  </div>
                )}

                {item.description && (
                  <p className="text-xs text-[#3D3952] dark:text-[#DED9F0] leading-relaxed">
                    {item.description}
                  </p>
                )}

                {item.notes && (
                  <div className="rounded-lg bg-[#FAF8FF] dark:bg-[#1B162C] border border-[#E4E0F0] dark:border-[#2B2542] px-3 py-2 text-[11px] text-[#524E66] dark:text-[#C4B5FD] flex items-start gap-2">
                    <StickyNote className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#6D28D9] dark:text-[#A78BFA]" />
                    <span className="whitespace-pre-line">{item.notes}</span>
                  </div>
                )}

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Tag className="w-3 h-3 text-[#8E89A6]" />
                    {item.tags.map((tag) => (
                      <button
                        key={`${item.id}-${tag}`}
                        type="button"
                        onClick={() => setActiveTag(tag)}
                        className="px-2 py-0.5 rounded bg-[#F3F1F9] dark:bg-[#1F1A31] hover:bg-[#EDE9FE] dark:hover:bg-[#2E1065]/60 text-[11px] text-[#524E66] dark:text-[#C4B5FD] cursor-pointer"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                {item.match_reasons.length > 0 && (
                  <div className="text-[11px] text-[#6D28D9] dark:text-[#A78BFA]">
                    {item.match_reasons.join(' · ')}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[#E4E0F0] dark:border-[#2B2542] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#8E89A6]">
                  Saved {formatShortDate(item.created_at)}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenBookmark(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-[11px] font-medium cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] hover:border-[#7C3AED] text-[11px] font-medium cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoveTarget(item)}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] cursor-pointer"
                    aria-label={`Remove bookmark ${item.title}`}
                    title="Remove bookmark (keeps original file)"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Bookmark Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">
                {editing ? 'Edit Semantic Bookmark' : 'Add Semantic Bookmark'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[#F3F1F9] dark:hover:bg-[#1F1A31] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveBookmark(e)}
              className="flex-1 overflow-y-auto p-5 space-y-4 text-xs"
            >
              {modalError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-red-700 dark:text-red-300">
                  {modalError}
                </div>
              )}

              {!editing && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSourceMode('scanned')}
                      className={`flex-1 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        sourceMode === 'scanned'
                          ? 'border-[#6D28D9] bg-[#EDE9FE] dark:bg-[#2E1065]/70 text-[#5B21B6] dark:text-[#DDD6FE]'
                          : 'border-[#E4E0F0] dark:border-[#2B2542]'
                      }`}
                    >
                      From Scanned Files
                    </button>
                    <button
                      type="button"
                      onClick={() => setSourceMode('path')}
                      className={`flex-1 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        sourceMode === 'path'
                          ? 'border-[#6D28D9] bg-[#EDE9FE] dark:bg-[#2E1065]/70 text-[#5B21B6] dark:text-[#DDD6FE]'
                          : 'border-[#E4E0F0] dark:border-[#2B2542]'
                      }`}
                    >
                      Authorized File or Folder Path
                    </button>
                  </div>

                  {sourceMode === 'scanned' ? (
                    <select
                      value={selectedFileId}
                      onChange={(e) => {
                        setSelectedFileId(e.target.value);
                        const found = scannedFiles.find((f) => String(f.id) === e.target.value);
                        if (found && !formTitle) setFormTitle(found.name);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
                    >
                      <option value="">
                        {scannedFiles.length > 0
                          ? 'Select a real scanned file...'
                          : 'No scanned files yet — scan a folder first'}
                      </option>
                      {scannedFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.relative_path})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={manualFilePath}
                      onChange={(e) => setManualFilePath(e.target.value)}
                      placeholder="/path/to/your/file.pdf"
                      className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] font-mono"
                    />
                  )}
                </div>
              )}

              <label className="block space-y-1 font-medium">
                <span>Bookmark Title</span>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Custom friendly title"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
                />
              </label>

              <label className="block space-y-1 font-medium">
                <span>Category</span>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 font-medium">
                <span>Description (used for local semantic search)</span>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Describe what this file is about in your own words..."
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
                />
              </label>

              <label className="block space-y-1 font-medium">
                <span>Tags (comma separated)</span>
                <input
                  type="text"
                  value={formTags}
                  onChange={(e) => setFormTags(e.target.value)}
                  placeholder="e.g. final-year, thesis, exam, python"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
                />
              </label>

              <label className="block space-y-1 font-medium">
                <span>Personal Notes</span>
                <textarea
                  rows={3}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Add personal reminders, key takeaways, or page numbers..."
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14]"
                />
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formFavorite}
                  onChange={(e) => setFormFavorite(e.target.checked)}
                  className="accent-[#6D28D9]"
                />
                <span>Mark as favourite for quick access</span>
              </label>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#E4E0F0] dark:border-[#2B2542]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save Bookmark'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe In-App Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{previewItem.title}</div>
                <div className="text-[11px] font-mono text-[#6B6682] truncate">
                  {previewItem.file_name} · {formatBytes(previewItem.file_size)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownloadBookmark(previewItem)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D28D9] text-white text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1.5 rounded-lg hover:bg-[#F3F1F9] dark:hover:bg-[#1F1A31] cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-5 bg-[#FAFAFC] dark:bg-[#0D0B14]">
              {isPreviewImage ? (
                <img
                  src={`/api/bookmarks/${previewItem.id}/open`}
                  alt={previewItem.title}
                  className="max-h-[65vh] mx-auto rounded-lg border border-[#E4E0F0] dark:border-[#2B2542]"
                />
              ) : isPreviewPdf ? (
                <iframe
                  title={previewItem.title}
                  src={`/api/bookmarks/${previewItem.id}/open`}
                  className="w-full h-[65vh] rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-white"
                />
              ) : previewLoading ? (
                <p className="text-xs text-[#6B6682]">Loading file preview...</p>
              ) : previewText !== null ? (
                <pre className="text-xs font-mono whitespace-pre-wrap break-words leading-relaxed">
                  {previewText}
                </pre>
              ) : (
                <div className="text-center py-10 space-y-2 text-xs text-[#6B6682]">
                  <p>Inline preview is not available for {previewItem.extension || 'this'} files.</p>
                  <p>Click <strong>Download</strong> above to save and open it on your computer.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
