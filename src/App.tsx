/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {AppShell} from './components/AppShell';
import {LoginScreen} from './components/LoginScreen';
import {OfflineIndicator} from './components/OfflineIndicator';
import {SetupGuide} from './components/SetupGuide';
import {UnauthorizedScreen} from './components/UnauthorizedScreen';
import {AuthProvider, useAuth} from './context/AuthContext';
import {ThemeProvider} from './context/ThemeContext';
import {ToastProvider} from './context/ToastContext';

const RootRouter: React.FC = () => {
  const {status} = useAuth();

  if (status === 'unconfigured') {
    return <SetupGuide />;
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-between px-4 py-8">
        <div aria-hidden="true" />
        <div className="flex flex-col items-center gap-3 text-center">
          <img
            src="/assets/aistudio/LOGO_PPG_bf66d937.png"
            alt="Logo PPG Karanganyar Barat"
            className="h-16 w-16 object-contain"
          />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Memverifikasi sesi dan hak akses...
          </p>
        </div>
        <p className="text-xs text-slate-400 dark:text-slate-500">
          Crafted by{' '}
          <a
            href="https://github.com/RainDevCraft"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline underline-offset-2"
          >
            RainDevCraft
          </a>
        </p>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <LoginScreen />;
  }

  if (status === 'unauthorized') {
    return <UnauthorizedScreen />;
  }

  return <AppShell />;
};

class AppErrorBoundary extends React.Component<
  {children: React.ReactNode},
  {error: Error | null}
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {error: null};
  }

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  handleClearCacheAndReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Ignore cleanup errors and force reload
    }
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Terjadi Gangguan Tampilan
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Aplikasi gagal memuat tampilan karena error sementara atau cache lama di browser.
              </p>
            </div>
            <p className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2 font-mono text-[11px] text-red-800 dark:text-red-300 break-words">
              {this.state.error.message || 'Unknown error'}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex flex-1 min-h-[40px] items-center justify-center rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 cursor-pointer"
              >
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => void this.handleClearCacheAndReload()}
                className="inline-flex flex-1 min-h-[40px] items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Bersihkan Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <RootRouter />
            <OfflineIndicator />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
