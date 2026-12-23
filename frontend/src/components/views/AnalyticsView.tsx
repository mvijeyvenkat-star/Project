import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import type { AnalyticsPayload, DuplicatePair } from '../../types/sortiify.ts';
import { duplicateMethodLabel, formatBytes } from '../../utils/format.ts';
import { exportAnalyticsPdf } from '../../utils/pdfReport.ts';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, Title);

interface AnalyticsViewProps {
  analytics: AnalyticsPayload | null;
  isDark: boolean;
}

const CHART_PALETTE = [
  '#6D28D9',
  '#8B5CF6',
  '#A78BFA',
  '#4C1D95',
  '#C4B5FD',
  '#7C3AED',
  '#DDD6FE',
];

export function AnalyticsView({ analytics, isDark }: AnalyticsViewProps) {
  if (!analytics || analytics.empty || !analytics.summary || !analytics.scan) {
    return (
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
        Scan a folder to generate real Chart.js storage analytics and export PDF/CSV reports.
      </div>
    );
  }

  const {
    scan,
    summary,
    categoryDistribution = [],
    extensionDistribution = [],
    dupByMethod = [],
    largestFiles = [],
  } = analytics;

  const textColor = isDark ? '#D5D1E4' : '#3F3B52';
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(17,16,24,0.07)';

  const categoryChartData = {
    labels: categoryDistribution.map((c) => c.category),
    datasets: [
      {
        label: 'Files',
        data: categoryDistribution.map((c) => c.count),
        backgroundColor: categoryDistribution.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length]),
        borderWidth: 1,
        borderColor: isDark ? '#151221' : '#FFFFFF',
      },
    ],
  };

  const storageChartData = {
    labels: categoryDistribution.map((c) => c.category),
    datasets: [
      {
        label: 'Storage (MB)',
        data: categoryDistribution.map((c) => Number((c.bytes / (1024 * 1024)).toFixed(2))),
        backgroundColor: isDark ? '#8B5CF6' : '#6D28D9',
        borderRadius: 6,
      },
    ],
  };

  const extChartData = {
    labels: extensionDistribution.map((e) => e.extension),
    datasets: [
      {
        label: 'File Count',
        data: extensionDistribution.map((e) => e.count),
        backgroundColor: isDark ? '#A78BFA' : '#7C3AED',
        borderRadius: 6,
      },
    ],
  };

  async function handleExportPdf() {
    if (!analytics?.scan) return;
    const res = await fetch(`/api/duplicates?scanId=${analytics.scan.id}`);
    const dupData = await res.json();
    exportAnalyticsPdf(analytics, (dupData.items || []) as DuplicatePair[]);
  }

  function handleExportCsv() {
    if (!analytics?.scan) return;
    window.location.href = `/api/reports/csv?scanId=${analytics.scan.id}`;
  }

  return (
    <div className="space-y-6">
      {/* Header + Export Actions */}
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]">
            Storage Analytics &amp; Reporting
          </h2>
          <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-0.5 font-mono">
            {scan.root_path} · {summary.totalFiles} files · {formatBytes(summary.totalSizeBytes)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] hover:border-[#6D28D9] text-xs font-semibold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#A78BFA]" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-semibold cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export PDF Report</span>
            <Download className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6">
          <h3 className="font-display text-sm font-semibold text-[#111018] dark:text-[#F4F3F8] mb-4">
            File Count by Category
          </h3>
          <div className="h-64 flex items-center justify-center">
            <Doughnut
              data={categoryChartData}
              options={{
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'bottom',
                    labels: { color: textColor, boxWidth: 12, font: { size: 11 } },
                  },
                },
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6">
          <h3 className="font-display text-sm font-semibold text-[#111018] dark:text-[#F4F3F8] mb-4">
            Storage Consumed by Category (MB)
          </h3>
          <div className="h-64">
            <Bar
              data={storageChartData}
              options={{
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  x: { ticks: { color: textColor, font: { size: 11 } }, grid: { display: false } },
                  y: {
                    ticks: { color: textColor, font: { size: 11 } },
                    grid: { color: gridColor },
                  },
                },
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6">
          <h3 className="font-display text-sm font-semibold text-[#111018] dark:text-[#F4F3F8] mb-4">
            Top File Extensions
          </h3>
          <div className="h-60">
            <Bar
              data={extChartData}
              options={{
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  x: { ticks: { color: textColor, font: { size: 11 } }, grid: { display: false } },
                  y: {
                    ticks: { color: textColor, font: { size: 11 } },
                    grid: { color: gridColor },
                  },
                },
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 space-y-4">
          <h3 className="font-display text-sm font-semibold text-[#111018] dark:text-[#F4F3F8]">
            Duplicate Storage Breakdown
          </h3>
          {dupByMethod.length === 0 ? (
            <p className="text-xs text-[#6B6682]">No unresolved duplicates detected in this scan.</p>
          ) : (
            <div className="space-y-3">
              {dupByMethod.map((d) => (
                <div
                  key={d.method}
                  className="flex items-center justify-between text-xs border-b border-[#E4E0F0] dark:border-[#2B2542] pb-2"
                >
                  <span className="font-medium text-[#111018] dark:text-[#F4F3F8]">
                    {duplicateMethodLabel(d.method)}
                  </span>
                  <span className="font-mono tabular-nums text-[#524E66] dark:text-[#A9A4BF]">
                    {d.count} pairs · {formatBytes(d.bytes)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 space-y-2 text-xs">
            <div className="font-semibold text-[#111018] dark:text-[#F4F3F8]">
              Top Storage Consumers
            </div>
            {largestFiles.slice(0, 4).map((f) => (
              <div key={f.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-[#524E66] dark:text-[#A9A4BF]">{f.name}</span>
                <span className="font-mono tabular-nums shrink-0">{formatBytes(f.size_bytes)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
