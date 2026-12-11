import React, {useState} from 'react';
import {Download, ExternalLink, MoreVertical, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{
  compact?: boolean;
  fullWidth?: boolean;
  variant?: 'header' | 'inline';
}> = ({compact = false, fullWidth = false, variant = 'header'}) => {
  const {isInstallable, isInstalled, isIOS, isInIframe, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Install Aplikasi"
        className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 whitespace-nowrap shrink-0 cursor-pointer ${
          isInstallable
            ? 'bg-emerald-800 text-white hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600'
            : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
        } ${fullWidth ? 'w-full min-h-[42px]' : ''}`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        {variant === 'header' && !compact ? (
          <>
            <span className="sm:hidden">Install</span>
            <span className="hidden sm:inline">Install Aplikasi</span>
          </>
        ) : (
          <span>
            {compact ? 'Install' : isIOS && fullWidth ? 'Install di iPhone / iPad' : 'Install Aplikasi'}
          </span>
        )}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 dark:bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Panduan install aplikasi"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {isIOS ? 'Install di iPhone / iPad' : 'Install Aplikasi ke Layar Utama'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Agar bisa dibuka langsung dari layar HP seperti aplikasi biasa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer shrink-0"
                aria-label="Tutup panduan"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
                <li>
                  Pastikan halaman dibuka di browser{' '}
                  <strong className="text-slate-900 dark:text-slate-100">Safari</strong> (bukan
                  browser bawaan WhatsApp).
                </li>
                <li>
                  Ketuk ikon{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                    <Share className="h-3.5 w-3.5" aria-hidden="true" />
                    Bagikan (Share)
                  </span>{' '}
                  di bilah bawah/atas Safari.
                </li>
                <li>
                  Gulir ke bawah lalu pilih{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    Tambah ke Layar Utama
                  </strong>
                  .
                </li>
              </ol>
            ) : isInIframe ? (
              <div className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300">
                <p>
                  Halaman ini sedang terbuka di dalam frame pratinjau sehingga browser menonaktifkan
                  prompt install otomatis.
                </p>
                <p className="inline-flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Buka tautan aplikasi langsung di tab baru Chrome / Edge / Safari, lalu tekan
                    tombol Install Aplikasi atau menu browser.
                  </span>
                </p>
              </div>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
                <li>
                  Jika link dibuka dari WhatsApp/Telegram, pilih menu lalu{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    Buka di Chrome / Browser
                  </strong>
                  .
                </li>
                <li>
                  Ketuk ikon{' '}
                  <span className="inline-flex items-center gap-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
                    Menu (⋮)
                  </span>{' '}
                  di pojok kanan atas browser.
                </li>
                <li>
                  Pilih{' '}
                  <strong className="text-slate-900 dark:text-slate-100">Install aplikasi</strong>{' '}
                  atau{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    Tambahkan ke layar utama
                  </strong>
                  .
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-lg bg-emerald-800 dark:bg-emerald-700 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
};
