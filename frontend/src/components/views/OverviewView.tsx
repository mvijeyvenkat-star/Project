import { ArrowRight, FolderPlus, Sparkles } from 'lucide-react';
import type { AnalyticsPayload, NavTab } from '../../types/sortiify.ts';
import { formatBytes, formatDateTime, formatShortDate } from '../../utils/format.ts';

interface OverviewViewProps {
  analytics: AnalyticsPayload | null;
  loading: boolean;
  onOpenScan: () => void;
  onNavigate: (tab: NavTab) => void;
}

export function OverviewView({
  analytics,
  loading,
  onOpenScan,
  onNavigate,
}: OverviewViewProps) {
  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221]"
            />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221]" />
      </div>
    );
  }

  if (!analytics || analytics.empty || !analytics.summary || !analytics.scan) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-12 text-center max-w-2xl mx-auto my-8">
        <div className="w-12 h-12 rounded-xl bg-[#EDE9FE] dark:bg-[#2E1065] text-[#6D28D9] dark:text-[#C4B5FD] mx-auto flex items-center justify-center mb-4">
          <FolderPlus className="w-6 h-6" />
        </div>
        <h2 className="font-display text-xl font-bold text-[#111018] dark:text-[#F4F3F8]">
          No folder scanned yet
        </h2>
        <p className="text-sm text-[#524E66] dark:text-[#A9A4BF] mt-2 max-w-md mx-auto leading-relaxed">
          Select a real folder on your computer or local workspace to inspect file categories, detect duplicates across four engines, and calculate recoverable storage.
        </p>
        <button
          type="button"
          onClick={onOpenScan}
          className="mt-6 px-5 py-2.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          Scan a Folder
        </button>
      </div>
    );
  }

  const { summary, scan, recommendations = [], largestFiles = [], recentActivities = [] } = analytics;

  const kpis = [
    { label: 'Total Files', value: summary.totalFiles.toLocaleString() },
    { label: 'Total Folders', value: summary.totalFolders.toLocaleString() },
    { label: 'Storage Consumed', value: formatBytes(summary.totalSizeBytes) },
    {
      label: 'Duplicates Found',
      value: `${summary.duplicateCount} (${formatBytes(summary.duplicateBytes)})`,
    },
    { label: 'Files Organized', value: summary.filesOrganized.toLocaleString() },
    { label: 'Recoverable Space', value: formatBytes(summary.recoverableBytes) },
  ];

  return (
    <div className="space-y-8">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="p-4 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221]"
          >
            <div className="text-xs font-medium text-[#6B6682] dark:text-[#8E89A6]">
              {kpi.label}
            </div>
            <div className="font-mono text-lg font-semibold text-[#111018] dark:text-[#F4F3F8] mt-1.5 tabular-nums truncate">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Smart Recommendations */}
      <section className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#6D28D9] dark:text-[#A78BFA]" />
            <h2 className="font-display text-base font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Smart Recommendations
            </h2>
          </div>
          <span className="text-xs text-[#6B6682] dark:text-[#8E89A6] font-mono tabular-nums">
            {recommendations.length} action{recommendations.length === 1 ? '' : 's'}
          </span>
        </div>

        {recommendations.length === 0 ? (
          <div className="p-6 text-sm text-[#524E66] dark:text-[#A9A4BF]">
            No cleanup or organization issues detected in <span className="font-mono">{scan.root_path}</span>.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAF8FF] dark:hover:bg-[#191529] transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#6B6682] dark:text-[#8E89A6]">
                    <span
                      className={`font-semibold ${
                        rec.priority === 'high'
                          ? 'text-amber-700 dark:text-amber-400'
                          : rec.priority === 'medium'
                          ? 'text-[#6D28D9] dark:text-[#A78BFA]'
                          : 'text-[#524E66] dark:text-[#A9A4BF]'
                      }`}
                    >
                      {rec.priority === 'high'
                        ? 'High Priority'
                        : rec.priority === 'medium'
                        ? 'Medium Priority'
                        : 'Suggested'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{rec.affectedCount} items</span>
                    {rec.potentialSavingsBytes > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatBytes(rec.potentialSavingsBytes)} reclaimable
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-[#111018] dark:text-[#F4F3F8]">
                    {rec.title}
                  </div>
                  <p className="text-xs text-[#524E66] dark:text-[#A9A4BF]">
                    {rec.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(rec.targetTab)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] hover:border-[#6D28D9] dark:hover:border-[#A78BFA] text-xs font-semibold text-[#6D28D9] dark:text-[#A78BFA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Review</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Largest Files & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Largest Files
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('explorer')}
              className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
            >
              View Explorer
            </button>
          </div>
          {largestFiles.length === 0 ? (
            <div className="p-6 text-sm text-[#6B6682]">No active files in this scan.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682] dark:text-[#8E89A6]">
                    <th className="py-2.5 px-4 font-medium">File</th>
                    <th className="py-2.5 px-4 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium text-right">Size</th>
                    <th className="py-2.5 px-4 font-medium text-right">Modified</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                  {largestFiles.slice(0, 7).map((f) => (
                    <tr
                      key={f.id}
                      className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529] transition-colors"
                    >
                      <td className="py-2.5 px-4 max-w-[240px]">
                        <div className="font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                          {f.name}
                        </div>
                        <div className="font-mono text-[11px] text-[#6B6682] dark:text-[#8E89A6] truncate">
                          {f.relative_path}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-[#524E66] dark:text-[#A9A4BF] whitespace-nowrap">
                        {f.category}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#111018] dark:text-[#F4F3F8] whitespace-nowrap">
                        {formatBytes(f.size_bytes)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6B6682] dark:text-[#8E89A6] whitespace-nowrap">
                        {formatShortDate(f.modified_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E0F0] dark:border-[#2B2542] flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Recent Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
            >
              Full History
            </button>
          </div>
          {recentActivities.length === 0 ? (
            <div className="p-6 text-sm text-[#6B6682]">No operations logged yet.</div>
          ) : (
            <div className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
              {recentActivities.slice(0, 7).map((op) => (
                <div key={op.id} className="px-5 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B6682] dark:text-[#8E89A6]">
                    <span className="font-medium capitalize">
                      {op.op_type.replace(/_/g, ' ')} · {op.status}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatDateTime(op.created_at)}
                    </span>
                  </div>
                  <div className="text-xs text-[#111018] dark:text-[#F4F3F8] line-clamp-2">
                    {op.description}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
