import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  History,
  Keyboard,
  Maximize2,
  QrCode,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type {Html5Qrcode} from 'html5-qrcode';

export interface ScanFeedback {
  kind: 'success' | 'duplicate' | 'error';
  title: string;
  detail: string;
  timestamp: string;
  attendanceId?: string;
  undone?: boolean;
}

interface QRScannerPanelProps {
  onScanToken: (token: string) => Promise<ScanFeedback>;
  onUndoScan?: (attendanceId: string) => Promise<boolean>;
  recentScans: ScanFeedback[];
  eventTitle?: string;
  hadirCount?: number;
  totalCount?: number;
}

export const QRScannerPanel: React.FC<QRScannerPanelProps> = ({
  onScanToken,
  onUndoScan,
  recentScans,
  eventTitle,
  hadirCount,
  totalCount,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{token: string; time: number}>({token: '', time: 0});
  const processingRef = useRef(false);
  const onScanTokenRef = useRef(onScanToken);
  onScanTokenRef.current = onScanToken;

  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [manualToken, setManualToken] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<ScanFeedback | null>(null);
  const [undoingAttendanceId, setUndoingAttendanceId] = useState<string | null>(null);
  const [showManualDrawer, setShowManualDrawer] = useState(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);

  const stopCamera = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore cleanup errors
      }
    }
    setCameraActive(false);
    setCameraBusy(false);
  };

  const handleDecodedToken = async (rawText: string) => {
    const token = rawText.trim();
    if (!token) return;

    const now = Date.now();
    if (lastScanRef.current.token === token && now - lastScanRef.current.time < 2500) {
      return;
    }
    if (processingRef.current) return;

    processingRef.current = true;
    lastScanRef.current = {token, time: now};

    try {
      const result = await onScanTokenRef.current(token);
      setLastFeedback(result);
    } finally {
      processingRef.current = false;
    }
  };

  useEffect(() => {
    if (!fullscreenOpen) return;

    let cancelled = false;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    async function initCamera() {
      setCameraBusy(true);
      setCameraError(null);
      setCameraActive(false);

      try {
        const {Html5Qrcode: Html5QrcodeClass} = await import('html5-qrcode');
        if (cancelled) return;

        // Wait a frame so #qr-reader-fullscreen-viewport has final layout dimensions
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
        if (cancelled) return;

        const viewportEl = document.getElementById('qr-reader-fullscreen-viewport');
        if (!viewportEl) return;

        const instance = new Html5QrcodeClass('qr-reader-fullscreen-viewport');
        scannerRef.current = instance;

        await instance.start(
          {facingMode: 'environment'},
          {
            fps: 10,
            qrbox: (viewfinderWidth, viewfinderHeight) => {
              const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
              const size = Math.max(190, Math.min(300, Math.floor(minEdge * 0.68)));
              return {width: size, height: size};
            },
          },
          (decodedText) => {
            void handleDecodedToken(decodedText);
          },
          () => {
            // Ignore frame-by-frame no-QR decode noise
          },
        );

        if (cancelled) {
          await stopCamera();
          return;
        }

        setCameraActive(true);
      } catch (err) {
        if (!cancelled) {
          await stopCamera();
          const message =
            err instanceof Error
              ? err.message
              : 'Kamera tidak dapat diakses. Pastikan izin kamera aktif dan dibuka lewat HTTPS.';
          setCameraError(message);
        }
      } finally {
        if (!cancelled) {
          setCameraBusy(false);
        }
      }
    }

    void initCamera();

    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
      void stopCamera();
    };
  }, [fullscreenOpen, cameraRetryKey]);

  const handleCloseFullscreen = async () => {
    await stopCamera();
    setFullscreenOpen(false);
    setShowManualDrawer(false);
    setShowHistoryDrawer(false);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = manualToken.trim();
    if (!token || submittingManual) return;

    setSubmittingManual(true);
    try {
      const result = await onScanTokenRef.current(token);
      setLastFeedback(result);
      if (result.kind !== 'error') {
        setManualToken('');
      }
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleUndo = async (attendanceId: string) => {
    if (!onUndoScan || undoingAttendanceId) return;
    setUndoingAttendanceId(attendanceId);
    try {
      const ok = await onUndoScan(attendanceId);
      if (ok) {
        setLastFeedback((prev) =>
          prev && prev.attendanceId === attendanceId
            ? {
                ...prev,
                undone: true,
                title: prev.title.replace(' · Hadir Tercatat', ' · Dibatalkan'),
                detail: 'Status dikembalikan ke Belum Hadir.',
              }
            : prev,
        );
      }
    } finally {
      setUndoingAttendanceId(null);
    }
  };

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Scanner Launcher + Manual Fallback */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Mode Scanner Kamera (HP 1)
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Kamera terbuka layar penuh agar proses scan kartu QR generus lebih cepat, fokus, dan nyaman di genggaman.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 px-6 py-10 text-center text-slate-300">
            <QrCode className="h-11 w-11 text-emerald-400" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-white">
              Siap Scan Kartu QR Generus
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Tekan tombol di bawah untuk membuka kamera dalam mode layar penuh. Hasil scan langsung tersinkron ke perangkat pemantau.
            </p>
            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              className="mt-5 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-600 active:scale-[0.99] transition-all cursor-pointer"
            >
              <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Mulai Scan Layar Penuh</span>
            </button>
          </div>

          {/* Last Scan Result Banner */}
          {lastFeedback && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-4 flex items-start gap-3 rounded-xl border p-4 ${
                lastFeedback.kind === 'success'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-950 dark:text-emerald-200'
                  : lastFeedback.kind === 'duplicate'
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200'
                    : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/60 text-red-950 dark:text-red-200'
              }`}
            >
              {lastFeedback.kind === 'error' ? (
                <AlertCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400 mt-0.5" aria-hidden="true" />
              ) : (
                <CheckCircle2
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    lastFeedback.kind === 'success'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{lastFeedback.title}</p>
                <p className="mt-0.5 text-xs opacity-90">{lastFeedback.detail}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {onUndoScan &&
                  lastFeedback.kind === 'success' &&
                  lastFeedback.attendanceId &&
                  !lastFeedback.undone && (
                    <button
                      type="button"
                      disabled={undoingAttendanceId === lastFeedback.attendanceId}
                      onClick={() => void handleUndo(lastFeedback.attendanceId!)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      title="Kembalikan status ke Belum Hadir"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Batalkan</span>
                    </button>
                  )}
                <span className="font-mono text-[11px] opacity-75 tabular-nums">
                  {lastFeedback.timestamp}
                </span>
              </div>
            </div>
          )}

          {/* Manual Fallback Input */}
          <form onSubmit={handleManualSubmit} className="mt-5 border-t border-slate-100 dark:border-slate-800 pt-4">
            <label
              htmlFor="manual-qr-token"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Input Manual ID QR (jika kamera terkendala pencahayaan)</span>
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="manual-qr-token"
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Tempel atau ketik ID token QR..."
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingManual || !manualToken.trim()}
                className="inline-flex min-h-[42px] items-center rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {submittingManual ? 'Memproses...' : 'Catat Hadir'}
              </button>
            </div>
          </form>
        </section>

        {/* Recent Scans Feed */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Riwayat Scan Sesi Ini
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Menampilkan hasil scan terbaru pada perangkat ini untuk memastikan data masuk.
          </p>

          {recentScans.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada kartu QR yang di-scan pada sesi ini.
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {recentScans.map((scan, idx) => (
                <li
                  key={`${scan.timestamp}-${idx}`}
                  className="py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-semibold truncate ${
                        scan.undone
                          ? 'text-slate-600 dark:text-slate-400'
                          : scan.kind === 'success'
                            ? 'text-emerald-900 dark:text-emerald-400'
                            : scan.kind === 'duplicate'
                              ? 'text-amber-900 dark:text-amber-400'
                              : 'text-red-800 dark:text-red-400'
                      }`}
                    >
                      {scan.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{scan.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {onUndoScan &&
                      scan.kind === 'success' &&
                      scan.attendanceId &&
                      !scan.undone && (
                        <button
                          type="button"
                          disabled={undoingAttendanceId === scan.attendanceId}
                          onClick={() => void handleUndo(scan.attendanceId!)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          title="Kembalikan ke Belum Hadir"
                        >
                          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Batalkan</span>
                        </button>
                      )}
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {scan.timestamp}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Fullscreen Camera Overlay */}
      {fullscreenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mode Scan QR Layar Penuh"
          className="fixed inset-0 z-50 flex h-dvh flex-col bg-slate-950 text-white"
        >
          {/* Floating Top Header */}
          <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950/90 px-4 py-3 backdrop-blur-md">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {eventTitle ?? 'Scan QR Presensi'}
              </p>
              {typeof hadirCount === 'number' && typeof totalCount === 'number' && (
                <p className="text-xs font-medium text-emerald-300 tabular-nums">
                  Hadir {hadirCount} / {totalCount} peserta
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleCloseFullscreen()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>

          {/* Full-Bleed Camera Viewport */}
          <div className="relative flex-1 overflow-hidden bg-black flex items-center justify-center">
            <div
              id="qr-reader-fullscreen-viewport"
              className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
            />

            {cameraBusy && !cameraActive && !cameraError && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 px-6 text-center">
                <Camera className="h-9 w-9 text-emerald-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-white">
                  Menyalakan kamera belakang...
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Izinkan akses kamera jika browser meminta konfirmasi.
                </p>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 px-6 text-center">
                <AlertCircle className="h-10 w-10 text-red-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-white">
                  Kamera Tidak Dapat Dibuka
                </p>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-300">
                  {cameraError}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCameraRetryKey((k) => k + 1)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-600 cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Coba Buka Kamera Lagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowManualDrawer(true);
                      setShowHistoryDrawer(false);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
                  >
                    <Keyboard className="h-4 w-4" aria-hidden="true" />
                    <span>Input Manual ID</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Thumb Zone: Feedback, Optional Drawers, Action Controls */}
          <div className="border-t border-white/10 bg-slate-950/95 px-4 pt-3 pb-4 backdrop-blur-md space-y-3">
            {lastFeedback && (
              <div
                role="status"
                aria-live="polite"
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 ${
                  lastFeedback.kind === 'success'
                    ? 'border-emerald-400/50 bg-emerald-950/90 text-emerald-100'
                    : lastFeedback.kind === 'duplicate'
                      ? 'border-amber-400/50 bg-amber-950/90 text-amber-100'
                      : 'border-red-400/50 bg-red-950/90 text-red-100'
                }`}
              >
                {lastFeedback.kind === 'error' ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-300 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      lastFeedback.kind === 'success' ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold sm:text-sm">{lastFeedback.title}</p>
                  <p className="truncate text-[11px] opacity-90 sm:text-xs">{lastFeedback.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {onUndoScan &&
                    lastFeedback.kind === 'success' &&
                    lastFeedback.attendanceId &&
                    !lastFeedback.undone && (
                      <button
                        type="button"
                        disabled={undoingAttendanceId === lastFeedback.attendanceId}
                        onClick={() => void handleUndo(lastFeedback.attendanceId!)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Batalkan</span>
                      </button>
                    )}
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">
                    {lastFeedback.timestamp}
                  </span>
                </div>
              </div>
            )}

            {showManualDrawer && (
              <form
                onSubmit={handleManualSubmit}
                className="flex gap-2 rounded-xl border border-white/15 bg-white/5 p-2.5"
              >
                <input
                  type="text"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  placeholder="Ketik / tempel ID token QR..."
                  className="flex-1 min-h-[42px] rounded-lg border border-white/20 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingManual || !manualToken.trim()}
                  className="inline-flex min-h-[42px] items-center rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {submittingManual ? '...' : 'Catat'}
                </button>
              </form>
            )}

            {showHistoryDrawer && (
              <div className="max-h-40 overflow-y-auto rounded-xl border border-white/15 bg-white/5 p-3">
                {recentScans.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-2">
                    Belum ada kartu QR yang di-scan pada sesi ini.
                  </p>
                ) : (
                  <ul className="divide-y divide-white/10">
                    {recentScans.slice(0, 8).map((scan, idx) => (
                      <li
                        key={`fs-${scan.timestamp}-${idx}`}
                        className="py-2 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs font-semibold truncate ${
                              scan.undone
                                ? 'text-slate-400'
                                : scan.kind === 'success'
                                  ? 'text-emerald-300'
                                  : scan.kind === 'duplicate'
                                    ? 'text-amber-300'
                                    : 'text-red-300'
                            }`}
                          >
                            {scan.title}
                          </p>
                          <p className="text-[11px] text-slate-300 truncate">{scan.detail}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {onUndoScan &&
                            scan.kind === 'success' &&
                            scan.attendanceId &&
                            !scan.undone && (
                              <button
                                type="button"
                                disabled={undoingAttendanceId === scan.attendanceId}
                                onClick={() => void handleUndo(scan.attendanceId!)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-white/20 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>Batalkan</span>
                              </button>
                            )}
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {scan.timestamp}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowManualDrawer((v) => !v);
                  setShowHistoryDrawer(false);
                }}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  showManualDrawer
                    ? 'border-emerald-400 bg-emerald-900/60 text-white'
                    : 'border-white/20 bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                <Keyboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Manual</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowHistoryDrawer((v) => !v);
                  setShowManualDrawer(false);
                }}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors tabular-nums cursor-pointer ${
                  showHistoryDrawer
                    ? 'border-emerald-400 bg-emerald-900/60 text-white'
                    : 'border-white/20 bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                <History className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Riwayat ({recentScans.length})</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCloseFullscreen()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-red-600/90 px-2 py-2 text-xs font-semibold text-white hover:bg-red-600 cursor-pointer"
              >
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Selesai</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
