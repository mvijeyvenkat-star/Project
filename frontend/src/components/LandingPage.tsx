import { useState } from 'react';
import { ArrowRight, Moon, ShieldCheck, Sun } from 'lucide-react';
import emblemImage from '../assets/images/sortiify_brand_emblem_1797235738701.jpg';

interface LandingPageProps {
  onGetStarted: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const CAPABILITIES = [
  {
    num: '01.',
    title: 'Smart File Organization',
    desc: 'Sort local directories by category, modification date, file size, or custom rules with a full dry-run preview and one-click undo.',
  },
  {
    num: '02.',
    title: 'Rule-Based Smart Classification',
    desc: 'Classifies files locally using extensions, filenames, MIME metadata, file size, and available content—with instant manual rule overrides.',
  },
  {
    num: '03.',
    title: 'Four-Method Duplicate Finder',
    desc: 'Combines exact SHA-256 hashing, 64-bit perceptual image dHash, extracted document text similarity, and metadata size matching.',
  },
  {
    num: '04.',
    title: 'Smart Cleanup & Quarantine',
    desc: 'Isolates temporary artifacts, empty directories, oversized assets, and stale files into a recoverable quarantine before permanent deletion.',
  },
  {
    num: '05.',
    title: 'Collision-Safe Bulk Renamer',
    desc: 'Apply prefixes, suffixes, regex replacements, dates, and sequential numbering across hundreds of files with conflict checks and rollback.',
  },
  {
    num: '06.',
    title: 'Storage Analytics & Reporting',
    desc: 'Inspect real storage distribution with interactive Chart.js visualizations and export audit-ready CSV and PDF reports.',
  },
];

const TECH_STACK = [
  { label: 'Frontend', detail: 'React 19, TypeScript, Tailwind CSS v4, Chart.js, jsPDF' },
  { label: 'Backend & API', detail: 'Node.js, Express REST API, Modular Service Architecture' },
  { label: 'Database', detail: 'SQLite with WAL mode, indexed metadata, and operation logs' },
  { label: 'Core Engines', detail: 'Rule-Based Classifier, WebCrypto SHA-256, dHash, PDF.js, JSZip' },
];

export function LandingPage({ onGetStarted, isDark, onToggleTheme }: LandingPageProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [emblemFailed, setEmblemFailed] = useState(false);

  return (
    <div className="min-h-screen bg-[#FAFAFC] text-[#111018] dark:bg-[#0D0B14] dark:text-[#F4F3F8] transition-colors duration-200">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC]/90 dark:bg-[#0D0B14]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-xl font-display font-bold tracking-tight text-[#111018] dark:text-[#F4F3F8] whitespace-nowrap shrink-0"
          >
            Sortiify
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#524E66] dark:text-[#A9A4BF]">
            <a
              href="#capabilities"
              className="hover:text-[#6D28D9] dark:hover:text-[#A78BFA] transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#architecture"
              className="hover:text-[#6D28D9] dark:hover:text-[#A78BFA] transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#safety"
              className="hover:text-[#6D28D9] dark:hover:text-[#A78BFA] transition-colors whitespace-nowrap shrink-0"
            >
              Safety
            </a>
            <a
              href="#technology"
              className="hover:text-[#6D28D9] dark:hover:text-[#A78BFA] transition-colors whitespace-nowrap shrink-0"
            >
              Technology
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onGetStarted}
              className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Get Started
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-[#6D28D9] dark:text-[#A78BFA] mb-3">
                Intelligent File Organization · Multi-Method Duplicate Detection
              </p>
              <h1
                className="font-display font-bold tracking-tight text-[#111018] dark:text-[#F4F3F8] leading-[1.08] mb-5"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                Organize real directories and reclaim wasted storage with zero guesswork.
              </h1>
              <p className="text-base leading-relaxed text-[#524E66] dark:text-[#B5B0C9] max-w-xl mb-8">
                Sortiify scans folders you explicitly select, classifies documents and media using deterministic local rules, flags exact and near-duplicate files across four engines, and protects every file action with previews, quarantine, and undo history.
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] dark:bg-[#7C3AED] dark:hover:bg-[#6D28D9] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Open Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#capabilities"
                  className="px-4 py-3 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221] hover:border-[#C4B5FD] dark:hover:border-[#5B21B6] text-sm font-medium text-[#111018] dark:text-[#F4F3F8] transition-colors whitespace-nowrap shrink-0"
                >
                  Inspect Modules
                </a>
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <div className="w-full rounded-xl overflow-hidden border border-[#E4E0F0] dark:border-[#2B2542] bg-[#F3F1F9] dark:bg-[#151221] min-h-[280px] lg:min-h-[380px] flex items-center justify-center">
                {!heroImgFailed ? (
                  <img
                    src={`${import.meta.env.BASE_URL}src/assets/images/hero_sortiify_workspace_1797235738695.jpg`}
                    alt="Architectural translucent filing dividers representing structured file organization"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-10 text-center">
                    <p className="font-display font-semibold text-lg text-[#6D28D9] dark:text-[#A78BFA]">
                      Sortiify File Engine
                    </p>
                    <p className="text-sm text-[#524E66] dark:text-[#A9A4BF] mt-1">
                      Structured Indexing &amp; Deduplication Workspace
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4-column Architectural Guarantees Strip directly below Hero */}
          <div className="mt-14 pt-10 border-t border-[#E4E0F0] dark:border-[#2B2542] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <div className="font-mono text-2xl font-semibold text-[#111018] dark:text-[#F4F3F8] tabular-nums">
                4 Engines
              </div>
              <div className="text-sm text-[#524E66] dark:text-[#A9A4BF] mt-1">
                SHA-256, Perceptual dHash, Text Similarity, and Metadata matching
              </div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-[#111018] dark:text-[#F4F3F8] tabular-nums">
                7 Categories
              </div>
              <div className="text-sm text-[#524E66] dark:text-[#A9A4BF] mt-1">
                Rule-based Smart Classification with manual overrides
              </div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-[#111018] dark:text-[#F4F3F8] tabular-nums">
                100% Reversible
              </div>
              <div className="text-sm text-[#524E66] dark:text-[#A9A4BF] mt-1">
                Quarantine isolation, preview plans, and operation rollback
              </div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-[#111018] dark:text-[#F4F3F8] tabular-nums">
                Zero Fake Data
              </div>
              <div className="text-sm text-[#524E66] dark:text-[#A9A4BF] mt-1">
                Operates strictly on real user-selected computer or host folders
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section
          id="capabilities"
          className="border-t border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#120F1D] py-16 lg:py-20"
        >
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111018] dark:text-[#F4F3F8]">
                Ten integrated modules built for real file stewardship
              </h2>
              <p className="text-sm sm:text-base text-[#524E66] dark:text-[#A9A4BF] mt-3">
                Every workflow pairs deterministic filesystem safety with local rule-based classification, semantic bookmarking, and detailed audit logs.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {CAPABILITIES.map((cap) => (
                <div
                  key={cap.num}
                  className="p-6 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-[#FAFAFC] dark:bg-[#151221]"
                >
                  <div className="font-mono text-xs font-semibold text-[#6D28D9] dark:text-[#A78BFA] mb-2">
                    {cap.num}
                  </div>
                  <h3 className="font-display text-lg font-semibold text-[#111018] dark:text-[#F4F3F8] mb-2">
                    {cap.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#524E66] dark:text-[#A9A4BF]">
                    {cap.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Architecture & Safety */}
        <section id="architecture" className="max-w-7xl mx-auto px-6 py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5" id="safety">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] mb-3">
                <ShieldCheck className="w-4 h-4" />
                <span>Security &amp; File Safety Contract</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111018] dark:text-[#F4F3F8] mb-4">
                Built to inspect carefully and never delete without confirmation
              </h2>
              <p className="text-sm leading-relaxed text-[#524E66] dark:text-[#A9A4BF]">
                Sortiify restricts scanning strictly to directories you pick, enforces path-traversal checks on every move or rename, blocks protected OS paths, and records full operation history in SQLite without storing copies of your private files.
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6" id="technology">
              {TECH_STACK.map((item) => (
                <div
                  key={item.label}
                  className="p-5 rounded-xl border border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#151221]"
                >
                  <div className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] mb-1">
                    {item.label}
                  </div>
                  <div className="text-sm font-medium text-[#111018] dark:text-[#F4F3F8] leading-relaxed">
                    {item.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E4E0F0] dark:border-[#2B2542] bg-white dark:bg-[#120F1D]">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {!emblemFailed && (
              <img
                src={emblemImage}
                alt="Sortiify geometric emblem"
                referrerPolicy="no-referrer"
                onError={() => setEmblemFailed(true)}
                className="w-8 h-8 rounded-md object-cover border border-[#E4E0F0] dark:border-[#2B2542]"
              />
            )}
            <span className="font-display font-semibold text-sm text-[#111018] dark:text-[#F4F3F8]">
              Sortiify
            </span>
            <span className="text-xs text-[#6B6682] dark:text-[#8E89A6]">
              · Smart File Organization &amp; Duplicate Finder
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E0F0] dark:border-[#2B2542] text-xs font-medium text-[#524E66] dark:text-[#A9A4BF] hover:text-[#111018] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
            <button
              type="button"
              onClick={onGetStarted}
              className="text-xs font-semibold text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Launch Workspace
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
