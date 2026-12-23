/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { DashboardShell } from './components/DashboardShell.tsx';
import { LandingPage } from './components/LandingPage.tsx';

export default function App() {
  const [view, setView] = useState<'landing' | 'dashboard'>('landing');
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('sortiify-theme') === 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('sortiify-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('sortiify-theme', 'light');
    }
  }, [isDark]);

  return (
    <>
      {view === 'landing' ? (
        <LandingPage
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onGetStarted={() => setView('dashboard')}
        />
      ) : (
        <DashboardShell
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onBackToLanding={() => setView('landing')}
        />
      )}
    </>
  );
}
