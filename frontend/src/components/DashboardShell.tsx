import { useEffect, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  CopyCheck,
  FileSearch,
  FolderKanban,
  FolderPlus,
  History,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  PencilLine,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  AnalyticsPayload,
  AppSettings,
  NavTab,
  ScanRecord,
} from '../types/sortiify.ts';
import { ScanModal } from './ScanModal.tsx';
import { AnalyticsView } from './views/AnalyticsView.tsx';
import { ClassificationView } from './views/ClassificationView.tsx';
import { CleanupView } from './views/CleanupView.tsx';
import { DuplicateFinderView } from './views/DuplicateFinderView.tsx';
import { ExplorerView } from './views/ExplorerView.tsx';
import { HistoryAndRecoveryView } from './views/HistoryAndRecoveryView.tsx';
import { OrganizerView } from './views/OrganizerView.tsx';
import { OverviewView } from './views/OverviewView.tsx';
import { RenamerView } from './views/RenamerView.tsx';
import { SemanticBookmarksView } from './views/SemanticBookmarksView.tsx';

interface DashboardShellProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onBackToLanding: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'organizer', label: 'Smart Organizer', icon: FolderKanban },
  { id: 'duplicates', label: 'Duplicate Finder', icon: CopyCheck },
  { id: 'classification', label: 'Smart Classification', icon: Layers },
  { id: 'cleanup', label: 'Smart Cleanup', icon: Sparkles },
  { id: 'renamer', label: 'Bulk Renamer', icon: PencilLine },
  { id: 'explorer', label: 'File Explorer', icon: FileSearch },
  { id: 'bookmarks', label: 'Semantic Bookmarks', icon: Bookmark },
  { id: 'analytics', label: 'Storage Analytics', icon: BarChart3 },
  { id: 'history', label: 'Activity History', icon: History },
];

export function DashboardShell({
  isDark,
  onToggleTheme,
  onBackToLanding,
}: DashboardShellProps) {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [selectedScanId, setSelectedScanId] = useState<number | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [settings, setSettings] = useState<AppSettings>({
    large_file_mb: 50,
    unused_days: 180,
    image_similarity_threshold: 85,
    text_similarity_threshold: 75,
    default_organize_scheme: 'type',
    quarantine_enabled: true,
    exclude_hidden_files: true,
  });

  useEffect(() => {
    void initialLoad();
  }, []);

  useEffect(() => {
    void fetchAnalytics(selectedScanId);
  }, [selectedScanId]);

  async function initialLoad() {
    const [scansRes, settingsRes] = await Promise.all([
      fetch('/api/scans'),
      fetch('/api/settings'),
    ]);
    const scansData = await scansRes.json();
    const settingsData = await settingsRes.json();

    if (settingsData.settings) {
      setSettings(settingsData.settings);
    }

    const scanList = (scansData.scans || []) as ScanRecord[];
    setScans(scanList);
    if (scanList.length > 0) {
      setSelectedScanId(scanList[0].id);
    } else {
      void fetchAnalytics(null);
    }
  }

  async function fetchScansList() {
    const res = await fetch('/api/scans');
    const data = await res.json();
    setScans(data.scans || []);
  }

  async function fetchAnalytics(scanId: number | null) {
    setLoadingAnalytics(true);
    try {
      const qs = scanId ? `?scanId=${scanId}` : '';
      const res = await fetch(`/api/analytics${qs}`);
      const data = await res.json();
      setAnalytics(data);
    } finally {
      setLoadingAnalytics(false);
    }
  }

  function handleRefreshAll() {
    void fetchScansList();
    void fetchAnalytics(selectedScanId);
  }

  function handleScanComplete(newScanId: number) {
    void fetchScansList();
    setSelectedScanId(newScanId);
    void fetchAnalytics(newScanId);
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen flex bg-[#FAFAFC] text-[#111018] dark:bg-[#0D0B14] dark:text-[#F4F3F8]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#120F1D] shrink-0">
        <div className="h-16 px-5 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between">
          <button
            type="button"
            onClick={onBackToLanding}
            className="font-display text-lg font-bold tracking-tight text-[#111018] dark:text-[#F4F3F8] cursor-pointer"
          >
            Sortiify
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="p-2 rounded-lg text-[#524E66] dark:text-[#A9A4BF] hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D] cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Dashboard sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#EDE9FE] text-[#5B21B6] dark:bg-[#2E1065]/70 dark:text-[#DDD6FE] font-semibold'
                    : 'text-[#524E66] dark:text-[#A9A4BF] hover:bg-[#F3F1F9] dark:hover:bg-[#1D192D]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E4E0F0] dark:border-[#2B2542]">
          <button
            type="button"
            onClick={() => setScanModalOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Scan Folder</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-white dark:bg-[#120F1D] border-r border-[#E4E0F0] dark:border-[#2B2542] flex flex-col">
            <div className="h-16 px-5 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between">
              <span className="font-display text-lg font-bold">Sortiify</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-lg"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-[#EDE9FE] text-[#5B21B6] dark:bg-[#2E1065]/70 dark:text-[#DDD6FE]'
                        : 'text-[#524E66] dark:text-[#A9A4BF]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 border-b border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#120F1D] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542]"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#6B6682] dark:text-[#8E89A6]">
                <span>Workspace</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-[#111018] dark:text-[#F4F3F8] truncate">
                  {activeNavMeta.label}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {scans.length > 0 && (
              <select
                aria-label="Active scanned folder"
                value={selectedScanId ?? ''}
                onChange={(e) => setSelectedScanId(Number(e.target.value))}
                className="max-w-[180px] sm:max-w-[260px] px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs font-mono truncate"
              >
                {scans.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.root_path} ({s.total_files})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setScanModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Scan Folder</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              analytics={analytics}
              loading={loadingAnalytics}
              onOpenScan={() => setScanModalOpen(true)}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'organizer' && (
            <OrganizerView scanId={selectedScanId} onRefreshAll={handleRefreshAll} />
          )}
          {activeTab === 'duplicates' && (
            <DuplicateFinderView scanId={selectedScanId} onRefreshAll={handleRefreshAll} />
          )}
          {activeTab === 'classification' && (
            <ClassificationView scanId={selectedScanId} onRefreshAll={handleRefreshAll} />
          )}
          {activeTab === 'cleanup' && (
            <CleanupView scanId={selectedScanId} onRefreshAll={handleRefreshAll} />
          )}
          {activeTab === 'renamer' && (
            <RenamerView scanId={selectedScanId} onRefreshAll={handleRefreshAll} />
          )}
          {activeTab === 'explorer' && <ExplorerView scanId={selectedScanId} />}
          {activeTab === 'bookmarks' && <SemanticBookmarksView scanId={selectedScanId} />}
          {activeTab === 'analytics' && (
            <AnalyticsView analytics={analytics} isDark={isDark} />
          )}
          {activeTab === 'history' && (
            <HistoryAndRecoveryView scanId={selectedScanId} onRefreshAll={handleRefreshAll} />
          )}
        </main>
      </div>

      <ScanModal
        open={scanModalOpen}
        excludeHidden={settings.exclude_hidden_files}
        onClose={() => setScanModalOpen(false)}
        onScanComplete={handleScanComplete}
      />
    </div>
  );
}
