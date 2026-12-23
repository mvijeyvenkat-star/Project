import { useEffect, useState } from 'react';
import { CheckCircle2, Layers } from 'lucide-react';
import { formatBytes } from '../../utils/format.ts';

interface ClassificationViewProps {
  scanId: number | null;
  onRefreshAll: () => void;
}

interface ClassifiedFile {
  id: number;
  name: string;
  relative_path: string;
  extension: string;
  size_bytes: number;
  mime_type: string | null;
  predicted_category: string;
  confidence: number;
  user_category: string | null;
  is_corrected: number;
  text_keywords: string | null;
  matched_rules?: string[];
}

export function ClassificationView({
  scanId,
  onRefreshAll,
}: ClassificationViewProps) {
  const [files, setFiles] = useState<ClassifiedFile[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [ruleCount, setRuleCount] = useState(7);
  const [overrideCount, setOverrideCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<string>('all');

  useEffect(() => {
    void loadClassification();
  }, [scanId]);

  async function loadClassification() {
    setLoading(true);
    try {
      const qs = scanId ? `?scanId=${scanId}` : '';
      const res = await fetch(`/api/classification/stats${qs}`);
      const data = await res.json();
      setFiles(data.files || []);
      setCategories(data.categories || []);
      setRuleCount(Number(data.ruleCount || 7));
      setOverrideCount(Number(data.overrideCount || 0));
    } finally {
      setLoading(false);
    }
  }

  async function handleOverrideCategory(fileId: number, category: string) {
    const res = await fetch('/api/classification/correct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId, category }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedbackBanner(
        `Rule updated to "${category}" and applied to ${data.reevaluatedCount} matching file${
          data.reevaluatedCount === 1 ? '' : 's'
        } in this scan.`
      );
      await loadClassification();
      onRefreshAll();
    }
  }

  const visibleFiles =
    filterCat === 'all'
      ? files
      : files.filter((f) => (f.user_category || f.predicted_category) === filterCat);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#6D28D9] dark:text-[#A78BFA]" />
              <h2 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8]">
                Smart Classification
              </h2>
            </div>
            <p className="text-xs text-[#6B6682] dark:text-[#8E89A6] mt-1">
              Rule-based classification using file extensions, filenames, MIME metadata, file size, and available file content—runs locally with zero external APIs.
            </p>
          </div>

          <div className="font-mono text-xs text-[#524E66] dark:text-[#A9A4BF] tabular-nums">
            {ruleCount} category rule sets · {overrideCount} manual override{overrideCount === 1 ? '' : 's'}
          </div>
        </div>

        {feedbackBanner && (
          <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackBanner}</span>
          </div>
        )}

        {categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFilterCat('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                filterCat === 'all'
                  ? 'bg-[#6D28D9] text-white'
                  : 'bg-[#F3F1F9] dark:bg-[#1D192D] text-[#524E66] dark:text-[#A9A4BF]'
              }`}
            >
              All ({files.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                  filterCat === cat
                    ? 'bg-[#6D28D9] text-white'
                    : 'bg-[#F3F1F9] dark:bg-[#1D192D] text-[#524E66] dark:text-[#A9A4BF]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {!scanId ? (
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] p-10 text-center text-sm text-[#6B6682]">
          Scan a folder to inspect rule-based file classifications and customize category assignments.
        </div>
      ) : (
        <div className="rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] overflow-hidden">
          {loading ? (
            <div className="p-6 text-xs text-[#6B6682]">Loading classification rules...</div>
          ) : visibleFiles.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6B6682]">
              No files match the selected category filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E4E0F0] dark:border-[#2B2542] text-[#6B6682] dark:text-[#8E89A6]">
                    <th className="py-2.5 px-4 font-medium">File &amp; Matched Rules</th>
                    <th className="py-2.5 px-4 font-medium">Assigned Category</th>
                    <th className="py-2.5 px-4 font-medium text-right">Rule Match</th>
                    <th className="py-2.5 px-4 font-medium">Override Category</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E0F0] dark:divide-[#2B2542]">
                  {visibleFiles.map((f) => {
                    const effective = f.user_category || f.predicted_category;
                    return (
                      <tr
                        key={f.id}
                        className="hover:bg-[#FAF8FF] dark:hover:bg-[#191529] transition-colors"
                      >
                        <td className="py-3 px-4 max-w-[340px]">
                          <div className="font-medium text-[#111018] dark:text-[#F4F3F8] truncate">
                            {f.name}
                          </div>
                          <div className="font-mono text-[11px] text-[#6B6682] truncate">
                            {f.relative_path} · {formatBytes(f.size_bytes)}
                          </div>
                          {f.matched_rules && f.matched_rules.length > 0 && (
                            <div className="text-[11px] text-[#6D28D9] dark:text-[#A78BFA] truncate mt-0.5">
                              Rules: {f.matched_rules.join(' · ')}
                            </div>
                          )}
                          {f.text_keywords && (
                            <div className="text-[11px] text-[#6B6682] dark:text-[#8E89A6] truncate mt-0.5">
                              Content keywords: {f.text_keywords.split(',').slice(0, 5).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-[#111018] dark:text-[#F4F3F8]">
                            {effective}
                          </div>
                          <div className="text-[11px] text-[#6B6682]">
                            {f.is_corrected ? 'Manual rule override' : 'Rule-based match'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span
                            className={`font-semibold ${
                              f.confidence >= 85
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : f.confidence >= 65
                                ? 'text-[#6D28D9] dark:text-[#A78BFA]'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {f.confidence.toFixed(1)}%
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`Assign category for ${f.name}`}
                            value={effective}
                            onChange={(e) => void handleOverrideCategory(f.id, e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#0D0B14] text-xs text-[#111018] dark:text-[#F4F3F8]"
                          >
                            {categories.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
