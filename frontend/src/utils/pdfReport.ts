import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AnalyticsPayload, DuplicatePair } from '../types/sortiify.ts';
import { duplicateMethodLabel, formatBytes, formatDateTime } from './format.ts';

export function exportAnalyticsPdf(
  analytics: AnalyticsPayload,
  duplicates: DuplicatePair[]
): void {
  if (!analytics.scan || !analytics.summary) return;

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const { scan, summary } = analytics;

  doc.setFillColor(91, 33, 182);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.text('Sortiify Storage & Organization Report', 40, 36);
  doc.setFontSize(10);
  doc.text(
    `Directory: ${scan.root_path} (${scan.source_type === 'browser' ? 'Computer Folder' : 'Server Path'})`,
    40,
    54
  );

  doc.setTextColor(24, 24, 27);
  doc.setFontSize(10);
  doc.text(`Generated: ${formatDateTime(new Date().toISOString())}`, 40, 94);

  autoTable(doc, {
    startY: 110,
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: [
      [
        'Total Scanned Files',
        String(summary.totalFiles),
        'Total Folders',
        String(summary.totalFolders),
      ],
      [
        'Total Storage Consumed',
        formatBytes(summary.totalSizeBytes),
        'Duplicates Detected',
        `${summary.duplicateCount} (${formatBytes(summary.duplicateBytes)})`,
      ],
      [
        'Files Organized',
        String(summary.filesOrganized),
        'Recoverable Space',
        formatBytes(summary.recoverableBytes),
      ],
      [
        'Avg Rule Match',
        `${summary.avgConfidence}%`,
        'Quarantined Files',
        `${summary.quarantinedCount} (${formatBytes(summary.quarantinedBytes)})`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [109, 40, 217] },
    styles: { fontSize: 9 },
  });

  let nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 230;

  if (analytics.categoryDistribution && analytics.categoryDistribution.length > 0) {
    doc.setFontSize(12);
    doc.text('File Category Distribution', 40, nextY + 24);
    autoTable(doc, {
      startY: nextY + 32,
      head: [['Category', 'File Count', 'Storage Consumed']],
      body: analytics.categoryDistribution.map((c) => [
        c.category,
        String(c.count),
        formatBytes(c.bytes),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [124, 58, 237] },
      styles: { fontSize: 9 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 120;
  }

  if (duplicates.length > 0) {
    doc.setFontSize(12);
    doc.text('Duplicate Detection Findings (Top 25)', 40, nextY + 24);
    autoTable(doc, {
      startY: nextY + 32,
      head: [['Method', 'Original File', 'Duplicate File', 'Similarity', 'Wasted']],
      body: duplicates.slice(0, 25).map((d) => [
        duplicateMethodLabel(d.method),
        d.original_path,
        d.duplicate_path,
        `${d.similarity_pct}%`,
        formatBytes(d.wasted_bytes),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [109, 40, 217] },
      styles: { fontSize: 8 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 120;
  }

  if (analytics.recommendations && analytics.recommendations.length > 0) {
    if (nextY > 680) {
      doc.addPage();
      nextY = 30;
    }
    doc.setFontSize(12);
    doc.text('Cleanup & Optimization Recommendations', 40, nextY + 24);
    autoTable(doc, {
      startY: nextY + 32,
      head: [['Priority', 'Recommendation', 'Affected', 'Potential Savings']],
      body: analytics.recommendations.map((r) => [
        r.priority.toUpperCase(),
        `${r.title} — ${r.description}`,
        String(r.affectedCount),
        r.potentialSavingsBytes > 0 ? formatBytes(r.potentialSavingsBytes) : 'Organization',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [91, 33, 182] },
      styles: { fontSize: 8.5 },
    });
  }

  doc.save(`sortiify-report-scan-${scan.id}.pdf`);
}
