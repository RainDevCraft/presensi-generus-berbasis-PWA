import {
  ALL_GENERUS_CLASSES,
  CLASS_LABELS,
  type AttendanceStatus,
  type Desa,
  type EventItem,
  type GenerusClass,
  type Kelompok,
  type Profile,
  type ScopeLevel,
} from '../types/database';

export type EventViewMode = 'mine' | 'monitoring';

export interface EventViewModeConfig {
  mineLevel: ScopeLevel;
  mineLabel: string;
  monitoringLabel: string;
  monitoringLevels: ScopeLevel[];
  monitoringSubOptions: {key: 'all' | ScopeLevel; label: string}[];
  monitoringNotice: string;
}

export function getEventViewModeConfig(role?: Profile['role']): EventViewModeConfig {
  if (role === 'admin_kelompok') {
    return {
      mineLevel: 'kelompok',
      mineLabel: 'Acara Kelompok',
      monitoringLabel: 'Desa & Daerah',
      monitoringLevels: ['desa', 'daerah'],
      monitoringSubOptions: [
        {key: 'all', label: 'Semua'},
        {key: 'desa', label: 'Desa'},
        {key: 'daerah', label: 'Daerah'},
      ],
      monitoringNotice:
        'Pada acara tingkat Desa & Daerah, daftar hadir dan ekspor PDF otomatis disaring khusus anggota kelompok Anda.',
    };
  }
  if (role === 'admin_desa') {
    return {
      mineLevel: 'desa',
      mineLabel: 'Acara Desa',
      monitoringLabel: 'Pantauan Wilayah',
      monitoringLevels: ['kelompok', 'daerah'],
      monitoringSubOptions: [
        {key: 'all', label: 'Semua'},
        {key: 'kelompok', label: 'Kelompok'},
        {key: 'daerah', label: 'Daerah'},
      ],
      monitoringNotice:
        'Pantau jalannya presensi acara Kelompok binaan maupun keikutsertaan acara tingkat Daerah (baca saja).',
    };
  }
  return {
    mineLevel: 'daerah',
    mineLabel: 'Acara Daerah',
    monitoringLabel: 'Desa & Kelompok',
    monitoringLevels: ['desa', 'kelompok'],
    monitoringSubOptions: [
      {key: 'all', label: 'Semua'},
      {key: 'desa', label: 'Desa'},
      {key: 'kelompok', label: 'Kelompok'},
    ],
    monitoringNotice:
      role === 'super_admin'
        ? 'Kelola dan pantau seluruh acara pengajian di tingkat Desa maupun Kelompok.'
        : 'Pantau pelaksanaan acara pengajian di seluruh Desa dan Kelompok (baca saja).',
  };
}

export function getTierDisplayMeta(level: ScopeLevel): {
  shortLabel: string;
  textClass: string;
  barClass: string;
} {
  if (level === 'daerah') {
    return {
      shortLabel: 'Tingkat Daerah',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      barClass: 'bg-emerald-700 dark:bg-emerald-500',
    };
  }
  if (level === 'desa') {
    return {
      shortLabel: 'Tingkat Desa',
      textClass: 'text-sky-700 dark:text-sky-400',
      barClass: 'bg-sky-700 dark:bg-sky-500',
    };
  }
  return {
    shortLabel: 'Tingkat Kelompok',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-600 dark:bg-amber-400',
  };
}

export function getEventAccessTag(profile: Profile, event: EventItem): string | null {
  if (profile.role === 'admin_kelompok' && event.level !== 'kelompok') {
    return 'Khusus Kelompok Anda';
  }
  if (!isEventOwnerOrSuper(profile, event) && !canOperateOpenEvent(profile, event)) {
    return 'Pantauan';
  }
  return null;
}

export function isEventOwnerOrSuper(profile: Profile, event: EventItem): boolean {
  if (profile.role === 'super_admin') return true;
  if (profile.role === 'admin_daerah' && event.level === 'daerah') return true;
  if (
    profile.role === 'admin_desa' &&
    event.level === 'desa' &&
    event.desa_id === profile.desa_id
  ) {
    return true;
  }
  if (
    profile.role === 'admin_kelompok' &&
    event.level === 'kelompok' &&
    event.kelompok_id === profile.kelompok_id
  ) {
    return true;
  }
  return false;
}

export function canOperateOpenEvent(profile: Profile, event: EventItem): boolean {
  if (event.status !== 'open') return false;
  if (isEventOwnerOrSuper(profile, event)) return true;
  if (profile.role === 'pamong') {
    if (profile.scope_level === 'daerah' && event.level === 'daerah') return true;
    if (
      profile.scope_level === 'desa' &&
      event.level === 'desa' &&
      event.desa_id === profile.desa_id
    ) {
      return true;
    }
  }
  return false;
}

export function canScanEventQR(profile: Profile, event: EventItem): boolean {
  if (!canOperateOpenEvent(profile, event)) return false;
  if (profile.role === 'admin_kelompok') return false;
  return event.level === 'daerah' || event.level === 'desa';
}

export function canCreateEvent(profile: Profile): boolean {
  return profile.role !== 'pamong';
}

export function getAllowedCreateLevels(profile: Profile): ScopeLevel[] {
  switch (profile.role) {
    case 'super_admin':
      return ['daerah', 'desa', 'kelompok'];
    case 'admin_daerah':
      return ['daerah'];
    case 'admin_desa':
      return ['desa'];
    case 'admin_kelompok':
      return ['kelompok'];
    default:
      return [];
  }
}

export function getEventScopeLabel(
  event: EventItem,
  desaMap: Map<string, string>,
  kelompokMap: Map<string, string>,
): string {
  if (event.level === 'daerah') return 'Karanganyar Barat';
  if (event.level === 'desa') {
    return `Desa ${desaMap.get(event.desa_id ?? '') ?? '-'}`;
  }
  const kelName = kelompokMap.get(event.kelompok_id ?? '') ?? '-';
  const desaName = desaMap.get(event.desa_id ?? '') ?? '-';
  return `${kelName} (Desa ${desaName})`;
}

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  belum_hadir: 'Belum Hadir',
  hadir: 'Hadir',
  izin: 'Izin',
  alfa: 'Alfa',
};

export const ACTION_TYPE_LABELS: Record<string, string> = {
  qr_scan: 'Scan QR',
  manual_hadir: 'Klik Hadir',
  manual_izin: 'Klik Izin',
  auto_alfa_close: 'Tutup Acara (Otomatis Alfa)',
  correction: 'Koreksi / Pembatalan',
};

export function playFeedbackTone(kind: 'success' | 'duplicate' | 'error'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'success') {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    } else if (kind === 'duplicate') {
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    }

    if ('vibrate' in navigator) {
      navigator.vibrate(kind === 'error' ? [120, 60, 120] : 70);
    }
  } catch {
    // Ignore audio errors on restricted devices
  }
}

export function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function getRegionLookup(desas: Desa[], kelompoks: Kelompok[]) {
  return {
    desaMap: new Map(desas.map((d) => [d.id, d.name])),
    kelompokMap: new Map(kelompoks.map((k) => [k.id, k.name])),
  };
}

export function formatTargetClassesLabel(targetClasses?: GenerusClass[] | null): string {
  if (!targetClasses || targetClasses.length === 0) return 'Semua Kelas';
  const unique = ALL_GENERUS_CLASSES.filter((c) => targetClasses.includes(c));
  if (unique.length === 0 || unique.length === ALL_GENERUS_CLASSES.length) {
    return 'Semua Kelas';
  }
  return unique.map((c) => CLASS_LABELS[c]).join(', ');
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatEventDateID(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (Number.isNaN(monthIdx) || monthIdx < 0 || monthIdx > 11 || Number.isNaN(day)) {
    return dateStr;
  }
  return `${day} ${MONTH_SHORT_ID[monthIdx]} ${year}`;
}

export function formatMonthYearLabel(yearMonth: string): string {
  const parts = yearMonth.split('-');
  if (parts.length !== 2) return yearMonth;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  if (Number.isNaN(monthIdx) || monthIdx < 0 || monthIdx > 11) return yearMonth;
  return `${MONTH_NAMES_ID[monthIdx]} ${year}`;
}

export function getDefaultEventLevelFilter(role?: Profile['role']): 'all' | ScopeLevel {
  if (role === 'admin_kelompok') return 'kelompok';
  if (role === 'admin_desa') return 'desa';
  if (role === 'admin_daerah' || role === 'super_admin') return 'daerah';
  return 'all';
}
