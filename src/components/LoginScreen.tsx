import React, {useState} from 'react';
import {AlertCircle, ShieldCheck} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {PWAInstallButton} from './PWAInstallButton';
import {ThemeToggleButton} from './ThemeToggleButton';

export const LoginScreen: React.FC = () => {
  const {signInWithGoogle, errorMessage} = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/LOGO_PPG_bf66d937.png"
              alt="Logo PPG Karanganyar Barat"
              className="h-9 w-9 object-contain shrink-0"
            />
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              Presensi Generus
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggleButton compact />
            <PWAInstallButton variant="header" />
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <div className="flex flex-col items-center text-center">
            <img
              src="/assets/aistudio/LOGO_PPG_bf66d937.png"
              alt="Logo Penggerak Pembina Generus Karanganyar Barat"
              className="h-24 w-24 object-contain"
            />
            <p className="mt-4 text-xs font-medium text-emerald-800 dark:text-emerald-400">
              PPG Daerah Karanganyar Barat
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              Masuk ke Sistem Presensi
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Gunakan akun Google yang telah didaftarkan oleh Admin wilayah Anda.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 p-3 text-xs leading-relaxed text-red-800 dark:text-red-300"
            >
              <AlertCircle
                className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogin}
            disabled={submitting}
            className="mt-6 flex w-full min-h-[48px] items-center justify-center gap-3 rounded-xl bg-emerald-800 dark:bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 cursor-pointer"
          >
            <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            <span>{submitting ? 'Mengarahkan ke Google...' : 'Masuk dengan Google'}</span>
          </button>

          <div className="mt-6 border-t border-slate-100 dark:border-slate-800 pt-4 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck
              className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
            <span>Akses khusus pengurus terdaftar</span>
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-slate-400 dark:text-slate-500">
        Crafted by{' '}
        <a
          href="https://github.com/RainDevCraft"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline underline-offset-2"
        >
          RainDevCraft
        </a>
      </footer>
    </div>
  );
};
