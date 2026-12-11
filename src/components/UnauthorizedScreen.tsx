import React, {useState} from 'react';
import {LogOut, RefreshCw, ShieldAlert} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {ThemeToggleButton} from './ThemeToggleButton';

export const UnauthorizedScreen: React.FC = () => {
  const {unauthorizedEmail, unauthorizedReason, signOut, refreshProfile} = useAuth();
  const [checking, setChecking] = useState(false);

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await refreshProfile();
    } finally {
      setChecking(false);
    }
  };

  const isInactive = unauthorizedReason === 'inactive';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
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
          <ThemeToggleButton compact />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>

          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            {isInactive ? 'Akun Sedang Dinonaktifkan' : 'Email Belum Terdaftar'}
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {isInactive
              ? 'Akses untuk akun ini sedang dinonaktifkan sementara oleh Admin wilayah Anda.'
              : 'Email Google ini belum dimasukkan ke daftar pengurus. Hanya email yang didaftarkan oleh Admin Daerah, Admin Desa, atau Super Admin yang dapat mengakses aplikasi.'}
          </p>

          {unauthorizedEmail && (
            <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Email Google yang digunakan
              </p>
              <p className="mt-0.5 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 break-all">
                {unauthorizedEmail}
              </p>
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Jika email Anda baru saja didaftarkan, tekan <strong>Periksa Ulang</strong>. Jika
            salah memilih akun Google, tekan <strong>Ganti Akun</strong>.
          </p>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={handleRecheck}
              disabled={checking}
              className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{checking ? 'Memeriksa...' : 'Periksa Ulang'}</span>
            </button>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Ganti Akun</span>
            </button>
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
