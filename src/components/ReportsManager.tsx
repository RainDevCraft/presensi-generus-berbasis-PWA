import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Download,
  FileText,
  Info,
  Search,
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {fetchAllRows, supabase} from '../lib/supabase';
import {
  CLASS_LABELS,
  ROLE_LABELS,
  type AttendanceLog,
  type AttendanceStatus,
  type Desa,
  type EventItem,
  type Kelompok,
  type ScopeLevel,
} from '../types/database';
import {
  ATTENDANCE_STATUS_LABELS,
  formatEventDateID,
  formatMonthYearLabel,
  formatTargetClassesLabel,
  getEventAccessTag,
  getEventScopeLabel,
  getEventViewModeConfig,
  getRegionLookup,
  getTierDisplayMeta,
  isEventOwnerOrSuper,
  type EventViewMode,
} from '../utils/attendancePermissions';
import {
  buildHierarchicalReportData,
  exportEventPDF,
  type AttendanceReportRow,
  type AttendanceSummaryStats,
  type ClassBreakdownRow,
  type KelompokReportGroup,
} from '../utils/pdfReport';
import {SelectField} from './SelectField';

const SummaryAndClassBlock: React.FC<{
  summary: AttendanceSummaryStats;
  classBreakdown: ClassBreakdownRow[];
}> = ({summary, classBreakdown}) => {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Target</p>
          <p className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {summary.total}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Hadir</p>
          <p className="mt-0.5 text-lg font-bold text-emerald-800 dark:text-emerald-400 tabular-nums">
            {summary.hadir}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Izin</p>
          <p className="mt-0.5 text-lg font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {summary.izin}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Alfa</p>
          <p className="mt-0.5 text-lg font-bold text-red-700 dark:text-red-400 tabular-nums">
            {summary.alfa}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">% Hadir</p>
          <p className="mt-0.5 text-lg font-bold text-emerald-900 dark:text-emerald-300 tabular-nums">
            {summary.pctHadir}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">% Izin</p>
          <p className="mt-0.5 text-lg font-bold text-amber-800 dark:text-amber-300 tabular-nums">
            {summary.pctIzin}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">% Alfa</p>
          <p className="mt-0.5 text-lg font-bold text-red-800 dark:text-red-300 tabular-nums">
            {summary.pctAlfa}%
          </p>
        </div>
      </div>

      {summary.belumHadir > 0 && (
        <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-2">
          Catatan: Masih terdapat <strong className="tabular-nums">{summary.belumHadir}</strong>{' '}
          peserta berstatus Belum Hadir karena acara belum ditutup.
        </p>
      )}

      {/* 1-Table 3-Class Breakdown */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-600 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Kelas</th>
              <th className="px-3 py-2.5 text-center">Target</th>
              <th className="px-3 py-2.5 text-center">Hadir</th>
              <th className="px-3 py-2.5 text-center">Izin</th>
              <th className="px-3 py-2.5 text-center">Alfa</th>
              <th className="px-3 py-2.5 text-center">% Hadir</th>
              <th className="px-3 py-2.5 text-center">% Izin</th>
              <th className="px-4 py-2.5 text-center">% Alfa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
            {classBreakdown.map((c) => (
              <tr
                key={c.classLevel}
                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                  {c.classLabel}
                </td>
                <td className="px-3 py-2.5 text-center text-slate-700 dark:text-slate-300">
                  {c.total}
                </td>
                <td className="px-3 py-2.5 text-center font-semibold text-emerald-800 dark:text-emerald-400">
                  {c.hadir}
                </td>
                <td className="px-3 py-2.5 text-center text-amber-700 dark:text-amber-400">
                  {c.izin}
                </td>
                <td className="px-3 py-2.5 text-center text-red-700 dark:text-red-400">
                  {c.alfa}
                </td>
                <td className="px-3 py-2.5 text-center font-bold text-emerald-900 dark:text-emerald-300">
                  {c.pctHadir}%
                </td>
                <td className="px-3 py-2.5 text-center text-amber-800 dark:text-amber-300">
                  {c.pctIzin}%
                </td>
                <td className="px-4 py-2.5 text-center text-red-800 dark:text-red-300">
                  {c.pctAlfa}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const AttendeeListBlock: React.FC<{rows: AttendanceReportRow[]}> = ({rows}) => {
  return (
    <>
      <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
        {rows.map((row, index) => (
          <div key={row.id} className="p-4 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                <span className="mr-1.5 text-xs font-normal text-slate-400 dark:text-slate-500 tabular-nums">
                  #{index + 1}
                </span>
                {row.generus?.full_name ?? 'Generus'}
              </p>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  row.status === 'hadir'
                    ? 'text-emerald-800 dark:text-emerald-400'
                    : row.status === 'izin'
                      ? 'text-amber-700 dark:text-amber-400'
                      : row.status === 'alfa'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {ATTENDANCE_STATUS_LABELS[row.status]}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {row.generus?.gender ?? '-'}
              </span>{' '}
              · {row.generus?.class_level ? CLASS_LABELS[row.generus.class_level] : '-'}
            </p>
            {row.updated_by_name && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pencatat: {row.updated_by_name} ({row.updated_by_role ?? '-'})
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-600 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3 w-12 text-center">No</th>
              <th className="px-5 py-3">Nama Generus</th>
              <th className="px-4 py-3 text-center">L/P</th>
              <th className="px-4 py-3">Kelas</th>
              <th className="px-5 py-3">Status Akhir</th>
              <th className="px-5 py-3">Pencatat Terakhir</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((row, index) => (
              <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3 text-center text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {index + 1}
                </td>
                <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                  {row.generus?.full_name ?? 'Generus'}
                </td>
                <td className="px-4 py-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                  {row.generus?.gender ?? '-'}
                </td>
                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                  {row.generus?.class_level ? CLASS_LABELS[row.generus.class_level] : '-'}
                </td>
                <td className="px-5 py-3 text-xs font-semibold">
                  <span
                    className={
                      row.status === 'hadir'
                        ? 'text-emerald-800 dark:text-emerald-400'
                        : row.status === 'izin'
                          ? 'text-amber-700 dark:text-amber-400'
                          : row.status === 'alfa'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-400'
                    }
                  >
                    {ATTENDANCE_STATUS_LABELS[row.status]}
                  </span>
                </td>
                <td className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400">
                  {row.updated_by_name
                    ? `${row.updated_by_name} (${row.updated_by_role ?? '-'})`
                    : '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

const KelompokRecapSection: React.FC<{kel: KelompokReportGroup}> = ({kel}) => {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-5 py-3.5">
        <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-400">
          Kelompok {kel.kelompokName} · Desa {kel.desaName}
        </h4>
      </div>
      <div className="border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <SummaryAndClassBlock summary={kel.summary} classBreakdown={kel.classBreakdown} />
      </div>
      <AttendeeListBlock rows={kel.rows} />
    </section>
  );
};

export const ReportsManager: React.FC = () => {
  const {profile} = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [desas, setDesas] = useState<Desa[]>([]);
  const [kelompoks, setKelompoks] = useState<Kelompok[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Opsi A: 2 primary modes
  const [viewMode, setViewMode] = useState<EventViewMode>('mine');
  const [monitoringSubLevel, setMonitoringSubLevel] = useState<'all' | ScopeLevel>('all');
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [filterDesaId, setFilterDesaId] = useState<string>('all');
  const [filterKelompokId, setFilterKelompokId] = useState<string>('all');
  const [visibleLimit, setVisibleLimit] = useState(15);
  const [pageBreakPerKelompok, setPageBreakPerKelompok] = useState(false);

  // Opsi B: Lightweight batched attendance counts per visible event
  const [eventAttStats, setEventAttStats] = useState<
    Record<string, {total: number; hadir: number}>
  >({});

  // Selected event recap state
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [attendances, setAttendances] = useState<AttendanceReportRow[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const viewConfig = useMemo(() => getEventViewModeConfig(profile?.role), [profile?.role]);

  useEffect(() => {
    setViewMode('mine');
    setMonitoringSubLevel('all');
    setFilterDesaId('all');
    setFilterKelompokId('all');
    setVisibleLimit(15);
  }, [profile?.role]);

  const loadEvents = useCallback(async () => {
    if (!supabase || !profile) return;
    setLoading(true);
    setError(null);

    const client = supabase;
    const [evRes, desaRes, kelRes] = await Promise.all([
      fetchAllRows<EventItem>((from, to) =>
        client
          .from('events')
          .select('*')
          .order('event_date', {ascending: false})
          .order('created_at', {ascending: false})
          .order('id', {ascending: true})
          .range(from, to),
      ),
      client.from('desas').select('*').order('name'),
      client.from('kelompoks').select('*').order('name'),
    ]);

    if (evRes.error || desaRes.error || kelRes.error) {
      setError(
        evRes.error?.message ??
          desaRes.error?.message ??
          kelRes.error?.message ??
          'Gagal memuat daftar laporan acara.',
      );
      setLoading(false);
      return;
    }

    setEvents((evRes.data ?? []) as EventItem[]);
    setDesas((desaRes.data ?? []) as Desa[]);
    setKelompoks((kelRes.data ?? []) as Kelompok[]);
    setLoading(false);
  }, [profile]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const {desaMap, kelompokMap} = useMemo(
    () => getRegionLookup(desas, kelompoks),
    [desas, kelompoks],
  );

  const fetchEventReportPayload = async (ev: EventItem) => {
    if (!supabase) return null;
    const client = supabase;
    const [attRes, logRes] = await Promise.all([
      fetchAllRows<AttendanceReportRow>((from, to) =>
        client
          .from('attendances')
          .select('*, generus:generus_id(id, full_name, gender, class_level, qr_token)')
          .eq('event_id', ev.id)
          .order('id', {ascending: true})
          .range(from, to),
      ),
      fetchAllRows<AttendanceLog>((from, to) =>
        client
          .from('attendance_logs')
          .select('*')
          .eq('event_id', ev.id)
          .order('created_at', {ascending: false})
          .order('id', {ascending: true})
          .range(from, to),
      ),
    ]);

    if (attRes.error || logRes.error) {
      throw new Error(attRes.error?.message ?? logRes.error?.message ?? 'Gagal memuat data rekap.');
    }

    const sortedAtt = ((attRes.data ?? []) as AttendanceReportRow[]).sort((a, b) =>
      (a.generus?.full_name ?? '').localeCompare(b.generus?.full_name ?? '', 'id'),
    );
    return {
      attendances: sortedAtt,
      logs: (logRes.data ?? []) as AttendanceLog[],
    };
  };

  const handleOpenEventRecap = async (ev: EventItem) => {
    setSelectedEvent(ev);
    setLoadingDetail(true);
    setError(null);
    try {
      const payload = await fetchEventReportPayload(ev);
      if (payload) {
        setAttendances(payload.attendances);
        setLogs(payload.logs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat rincian rekap.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleQuickExportPDF = async (ev: EventItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!profile || exportingId) return;
    setExportingId(ev.id);
    setError(null);

    try {
      const payload =
        selectedEvent?.id === ev.id && !loadingDetail
          ? {attendances, logs}
          : await fetchEventReportPayload(ev);

      if (!payload) return;

      await exportEventPDF({
        event: ev,
        attendances: payload.attendances,
        logs: payload.logs,
        desas,
        kelompoks,
        viewerLabel: `${profile.full_name} (${ROLE_LABELS[profile.role]})`,
        pageBreakPerKelompok,
        restrictToKelompokId:
          profile.role === 'admin_kelompok' ? profile.kelompok_id : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor PDF.');
    } finally {
      setExportingId(null);
    }
  };

  const isTopAdmin = profile?.role === 'super_admin' || profile?.role === 'admin_daerah';
  const isDesaAdmin = profile?.role === 'admin_desa';
  const isKelompokRestricted =
    profile?.role === 'admin_kelompok' && Boolean(profile.kelompok_id);

  const modeCounts = useMemo(() => {
    let mine = 0;
    let monitoring = 0;
    for (const ev of events) {
      if (ev.level === viewConfig.mineLevel) mine += 1;
      else if (viewConfig.monitoringLevels.includes(ev.level)) monitoring += 1;
    }
    return {mine, monitoring};
  }, [events, viewConfig]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    for (const ev of events) {
      if (ev.event_date && ev.event_date.length >= 7) {
        set.add(ev.event_date.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [events]);

  const kelompokFilterOptions = useMemo(() => {
    if (isDesaAdmin && profile?.desa_id) {
      return kelompoks.filter((k) => k.desa_id === profile.desa_id);
    }
    if (filterDesaId !== 'all') {
      return kelompoks.filter((k) => k.desa_id === filterDesaId);
    }
    return kelompoks;
  }, [kelompoks, isDesaAdmin, profile?.desa_id, filterDesaId]);

  useEffect(() => {
    if (
      filterKelompokId !== 'all' &&
      !kelompokFilterOptions.some((k) => k.id === filterKelompokId)
    ) {
      setFilterKelompokId('all');
    }
  }, [kelompokFilterOptions, filterKelompokId]);

  const activeLevelFilter = useMemo<'all' | ScopeLevel>(() => {
    if (viewMode === 'mine') return viewConfig.mineLevel;
    return monitoringSubLevel;
  }, [viewMode, viewConfig.mineLevel, monitoringSubLevel]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (viewMode === 'mine') {
        if (ev.level !== viewConfig.mineLevel) return false;
      } else {
        if (!viewConfig.monitoringLevels.includes(ev.level)) return false;
        if (monitoringSubLevel !== 'all' && ev.level !== monitoringSubLevel) return false;
      }
      if (monthFilter !== 'all' && !ev.event_date.startsWith(monthFilter)) return false;
      if (
        isTopAdmin &&
        activeLevelFilter !== 'daerah' &&
        filterDesaId !== 'all' &&
        ev.desa_id !== filterDesaId
      ) {
        return false;
      }
      if (
        (isTopAdmin || isDesaAdmin) &&
        activeLevelFilter === 'kelompok' &&
        filterKelompokId !== 'all' &&
        ev.kelompok_id !== filterKelompokId
      ) {
        return false;
      }
      if (!q) return true;
      const scopeName = getEventScopeLabel(ev, desaMap, kelompokMap).toLowerCase();
      return ev.title.toLowerCase().includes(q) || scopeName.includes(q);
    });
  }, [
    events,
    viewMode,
    viewConfig,
    monitoringSubLevel,
    activeLevelFilter,
    monthFilter,
    isTopAdmin,
    isDesaAdmin,
    filterDesaId,
    filterKelompokId,
    search,
    desaMap,
    kelompokMap,
  ]);

  const visibleEvents = useMemo(
    () => filteredEvents.slice(0, visibleLimit),
    [filteredEvents, visibleLimit],
  );

  const visibleEventIdsKey = useMemo(
    () => visibleEvents.map((e) => e.id).join(','),
    [visibleEvents],
  );

  useEffect(() => {
    if (!supabase || !visibleEventIdsKey) return;
    let active = true;
    const client = supabase;
    const ids = visibleEventIdsKey.split(',').filter(Boolean);

    async function fetchBatchSummaries() {
      const {data, error: attErr} = await fetchAllRows<{
        event_id: string;
        status: AttendanceStatus;
      }>((from, to) =>
        client
          .from('attendances')
          .select('event_id, status')
          .in('event_id', ids)
          .order('id', {ascending: true})
          .range(from, to),
      );
      if (!active || attErr) return;

      const map: Record<string, {total: number; hadir: number}> = {};
      for (const id of ids) {
        map[id] = {total: 0, hadir: 0};
      }
      for (const row of data) {
        if (!map[row.event_id]) map[row.event_id] = {total: 0, hadir: 0};
        map[row.event_id].total += 1;
        if (row.status === 'hadir') {
          map[row.event_id].hadir += 1;
        }
      }
      setEventAttStats((prev) => ({...prev, ...map}));
    }

    void fetchBatchSummaries();
    return () => {
      active = false;
    };
  }, [visibleEventIdsKey]);

  const groupedByMonth = useMemo(() => {
    const groups: {monthKey: string; label: string; items: EventItem[]}[] = [];
    const indexMap = new Map<string, number>();
    for (const ev of visibleEvents) {
      const monthKey = ev.event_date?.slice(0, 7) || 'lainnya';
      const existingIdx = indexMap.get(monthKey);
      if (existingIdx === undefined) {
        indexMap.set(monthKey, groups.length);
        groups.push({
          monthKey,
          label: monthKey === 'lainnya' ? 'Lainnya' : formatMonthYearLabel(monthKey),
          items: [ev],
        });
      } else {
        groups[existingIdx].items.push(ev);
      }
    }
    return groups;
  }, [visibleEvents]);

  const scopedAttendances = useMemo(() => {
    if (!isKelompokRestricted || !profile?.kelompok_id) return attendances;
    return attendances.filter((a) => a.kelompok_id === profile.kelompok_id);
  }, [attendances, isKelompokRestricted, profile?.kelompok_id]);

  const hierarchicalData = useMemo(() => {
    if (!selectedEvent) return null;
    return buildHierarchicalReportData(
      scopedAttendances,
      desas,
      kelompoks,
      selectedEvent.target_classes,
    );
  }, [selectedEvent, scopedAttendances, desas, kelompoks]);

  if (!profile || profile.role === 'pamong') return null;

  if (selectedEvent && hierarchicalData) {
    const isReadOnlyRecap = !isEventOwnerOrSuper(profile, selectedEvent);
    const tier = getTierDisplayMeta(selectedEvent.level);
    const {overallSummary, overallClassBreakdown, desaGroups} = hierarchicalData;
    const sortedAll = [...scopedAttendances].sort((a, b) =>
      (a.generus?.full_name ?? '').localeCompare(b.generus?.full_name ?? '', 'id'),
    );
    const myKelompokName = profile.kelompok_id
      ? kelompokMap.get(profile.kelompok_id) ?? 'Kelompok'
      : 'Kelompok';

    return (
      <div className="space-y-5">
        {/* Header & Overall Summary */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Kembali ke Daftar Rekap</span>
              </button>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                <span className={`font-semibold ${tier.textClass}`}>{tier.shortLabel}</span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  /
                </span>
                <span
                  className={`font-semibold ${
                    selectedEvent.status === 'open'
                      ? 'text-emerald-800 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {selectedEvent.status === 'open' ? 'Berlangsung' : 'Ditutup'}
                </span>
                {isReadOnlyRecap && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      /
                    </span>
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Pantauan
                    </span>
                  </>
                )}
              </div>
              <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
                {selectedEvent.title}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                <span className="tabular-nums font-medium text-slate-800 dark:text-slate-200">
                  {formatEventDateID(selectedEvent.event_date)}
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  /
                </span>
                <span>{getEventScopeLabel(selectedEvent, desaMap, kelompokMap)}</span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  /
                </span>
                <span>{formatTargetClassesLabel(selectedEvent.target_classes)}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:items-end">
              <button
                type="button"
                onClick={() => void handleQuickExportPDF(selectedEvent)}
                disabled={loadingDetail || exportingId === selectedEvent.id}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-800 dark:bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {exportingId === selectedEvent.id
                    ? 'Membuat PDF...'
                    : isKelompokRestricted && selectedEvent.level !== 'kelompok'
                      ? `Unduh PDF (${myKelompokName})`
                      : 'Unduh PDF Acara Ini'}
                </span>
              </button>

              {selectedEvent.level !== 'kelompok' && !isKelompokRestricted && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pageBreakPerKelompok}
                    onChange={(e) => setPageBreakPerKelompok(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-800 focus:ring-emerald-700"
                  />
                  <span>Pisah halaman baru tiap kelompok di PDF</span>
                </label>
              )}
            </div>
          </div>

          {isKelompokRestricted && selectedEvent.level !== 'kelompok' && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2.5 text-xs text-emerald-950 dark:text-emerald-200">
              <Info
                className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Mode Pantauan Kelompok — Ringkasan, daftar hadir, dan ekspor PDF otomatis disaring
                khusus anggota <strong>Kelompok {myKelompokName}</strong>.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
            >
              <AlertCircle
                className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          {!loadingDetail && (
            <div className="mt-5 border-t border-slate-100 dark:border-slate-800 pt-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {isKelompokRestricted
                  ? `Ringkasan Kehadiran ${myKelompokName}`
                  : selectedEvent.level === 'daerah'
                    ? 'Ringkasan Keseluruhan Daerah'
                    : selectedEvent.level === 'desa'
                      ? `Ringkasan Keseluruhan Desa ${desaMap.get(selectedEvent.desa_id ?? '') ?? ''}`
                      : `Ringkasan Kehadiran ${kelompokMap.get(selectedEvent.kelompok_id ?? '') ?? 'Kelompok'}`}
              </h3>
              <SummaryAndClassBlock
                summary={overallSummary}
                classBreakdown={overallClassBreakdown}
              />
            </div>
          )}
        </section>

        {loadingDetail ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500 dark:text-slate-400">
            Menyusun rekap kehadiran acara...
          </div>
        ) : scopedAttendances.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500 dark:text-slate-400">
            Tidak ada peserta dalam cakupan wilayah Anda pada acara ini.
          </div>
        ) : isKelompokRestricted || selectedEvent.level === 'kelompok' ? (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Daftar Kehadiran Generus{isKelompokRestricted ? ` — ${myKelompokName}` : ''} (
                {sortedAll.length})
              </h3>
            </div>
            <AttendeeListBlock rows={sortedAll} />
          </section>
        ) : selectedEvent.level === 'desa' ? (
          <div className="space-y-5">
            {desaGroups
              .flatMap((d) => d.kelompokGroups)
              .map((kel) => (
                <KelompokRecapSection key={kel.kelompokId} kel={kel} />
              ))}
          </div>
        ) : (
          <div className="space-y-6">
            {desaGroups.length > 1 && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Perbandingan Kehadiran per Desa
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="px-5 py-3">Desa</th>
                        <th className="px-3 py-3 text-center">Target</th>
                        <th className="px-3 py-3 text-center">Hadir</th>
                        <th className="px-3 py-3 text-center">Izin</th>
                        <th className="px-3 py-3 text-center">Alfa</th>
                        <th className="px-3 py-3 text-center">% Hadir</th>
                        <th className="px-3 py-3 text-center">% Izin</th>
                        <th className="px-5 py-3 text-center">% Alfa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {desaGroups.map((d) => (
                        <tr
                          key={d.desaId}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                            Desa {d.desaName}
                          </td>
                          <td className="px-3 py-3 text-center text-slate-700 dark:text-slate-300">
                            {d.summary.total}
                          </td>
                          <td className="px-3 py-3 text-center font-semibold text-emerald-800 dark:text-emerald-400">
                            {d.summary.hadir}
                          </td>
                          <td className="px-3 py-3 text-center text-amber-700 dark:text-amber-400">
                            {d.summary.izin}
                          </td>
                          <td className="px-3 py-3 text-center text-red-700 dark:text-red-400">
                            {d.summary.alfa}
                          </td>
                          <td className="px-3 py-3 text-center font-bold text-emerald-900 dark:text-emerald-300">
                            {d.summary.pctHadir}%
                          </td>
                          <td className="px-3 py-3 text-center text-amber-800 dark:text-amber-300">
                            {d.summary.pctIzin}%
                          </td>
                          <td className="px-5 py-3 text-center text-red-800 dark:text-red-300">
                            {d.summary.pctAlfa}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {desaGroups.map((desaGroup) => (
              <div key={desaGroup.desaId} className="space-y-4">
                <section className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="bg-emerald-900 dark:bg-emerald-950 px-5 py-3.5 text-white">
                    <h3 className="text-sm font-bold tracking-wide">
                      Rincian Desa {desaGroup.desaName}
                    </h3>
                  </div>
                  <div className="p-4 sm:p-5">
                    <SummaryAndClassBlock
                      summary={desaGroup.summary}
                      classBreakdown={desaGroup.classBreakdown}
                    />
                  </div>
                </section>

                <div className="space-y-4">
                  {desaGroup.kelompokGroups.map((kel) => (
                    <KelompokRecapSection key={kel.kelompokId} kel={kel} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <FileText
              className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Rekap &amp; Ekspor PDF per Acara
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Menampilkan {filteredEvents.length} acara
                {isKelompokRestricted ? ' — PDF Daerah/Desa otomatis khusus kelompok Anda' : ''}
              </p>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setViewMode('mine');
                setMonitoringSubLevel('all');
                setFilterDesaId('all');
                setFilterKelompokId('all');
                setVisibleLimit(15);
              }}
              className={`min-h-[38px] rounded-md px-3 py-1 text-center text-xs font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                viewMode === 'mine'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {viewConfig.mineLabel} ({modeCounts.mine})
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('monitoring');
                setVisibleLimit(15);
              }}
              className={`min-h-[38px] rounded-md px-3 py-1 text-center text-xs font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                viewMode === 'monitoring'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {viewConfig.monitoringLabel} ({modeCounts.monitoring})
            </button>
          </div>
        </div>

        {viewMode === 'monitoring' && (
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
            <p className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
              <Info
                className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5"
                aria-hidden="true"
              />
              <span>{viewConfig.monitoringNotice}</span>
            </p>

            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 shrink-0">
              {viewConfig.monitoringSubOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setMonitoringSubLevel(opt.key);
                    setVisibleLimit(15);
                  }}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-center text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    monitoringSubLevel === opt.key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Search, Period & Region Filters */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 min-w-[180px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(15);
              }}
              placeholder="Cari acara atau wilayah..."
              className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {monthOptions.length > 0 && (
            <SelectField
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setVisibleLimit(15);
              }}
              aria-label="Filter bulan rekap"
              className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Bulan</option>
              {monthOptions.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthYearLabel(ym)}
                </option>
              ))}
            </SelectField>
          )}

          {isTopAdmin && activeLevelFilter !== 'daerah' && desas.length > 0 && (
            <SelectField
              value={filterDesaId}
              onChange={(e) => {
                setFilterDesaId(e.target.value);
                setVisibleLimit(15);
              }}
              aria-label="Filter desa rekap"
              className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Desa</option>
              {desas.map((d) => (
                <option key={d.id} value={d.id}>
                  Desa {d.name}
                </option>
              ))}
            </SelectField>
          )}

          {(isTopAdmin || isDesaAdmin) &&
            activeLevelFilter === 'kelompok' &&
            kelompokFilterOptions.length > 0 && (
              <SelectField
                value={filterKelompokId}
                onChange={(e) => {
                  setFilterKelompokId(e.target.value);
                  setVisibleLimit(15);
                }}
                aria-label="Filter kelompok rekap"
                className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Semua Kelompok ({kelompokFilterOptions.length})</option>
                {kelompokFilterOptions.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </SelectField>
            )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
          >
            <AlertCircle
              className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            Memuat daftar acara...
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada acara yang cocok dengan filter ini.
          </div>
        ) : (
          <div>
            {groupedByMonth.map((group) => (
              <div key={group.monthKey}>
                <div className="border-y border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 px-5 py-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {group.label}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {group.items.length} acara
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {group.items.map((ev) => {
                    const tier = getTierDisplayMeta(ev.level);
                    const accessTag = getEventAccessTag(profile, ev);
                    const att = eventAttStats[ev.id];
                    const pct =
                      att && att.total > 0 ? Math.round((att.hadir / att.total) * 100) : 0;

                    return (
                      <div
                        key={ev.id}
                        onClick={() => void handleOpenEventRecap(ev)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleOpenEventRecap(ev);
                          }
                        }}
                        className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 sm:flex-row sm:items-center sm:justify-between cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className={`font-semibold ${tier.textClass}`}>
                              {tier.shortLabel}
                            </span>
                            <span
                              className="text-slate-300 dark:text-slate-700"
                              aria-hidden="true"
                            >
                              /
                            </span>
                            <span
                              className={`font-semibold ${
                                ev.status === 'open'
                                  ? 'text-emerald-800 dark:text-emerald-400'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {ev.status === 'open' ? 'Berlangsung' : 'Ditutup'}
                            </span>
                            {accessTag && (
                              <>
                                <span
                                  className="text-slate-300 dark:text-slate-700"
                                  aria-hidden="true"
                                >
                                  /
                                </span>
                                <span className="font-medium text-slate-500 dark:text-slate-400">
                                  {accessTag}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="mt-1 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                            {ev.title}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                              {formatEventDateID(ev.event_date)}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              /
                            </span>
                            <span>{getEventScopeLabel(ev, desaMap, kelompokMap)}</span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              /
                            </span>
                            <span>{formatTargetClassesLabel(ev.target_classes)}</span>
                          </div>
                          {att && att.total > 0 && (
                            <div className="mt-2 flex items-center gap-2.5 max-w-xs">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${tier.barClass}`}
                                  style={{width: `${pct}%`}}
                                />
                              </div>
                              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                {att.hadir}/{att.total} Hadir ({pct}%)
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => void handleQuickExportPDF(ev, e)}
                            disabled={exportingId === ev.id}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 px-3.5 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{exportingId === ev.id ? 'Menyiapkan...' : 'Ekspor PDF'}</span>
                          </button>
                          <ChevronRight
                            className="h-5 w-5 text-slate-400 dark:text-slate-500"
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {filteredEvents.length > visibleEvents.length && (
              <div className="border-t border-slate-200 dark:border-slate-800 p-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 15)}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer tabular-nums"
                >
                  Tampilkan lebih banyak ({filteredEvents.length - visibleEvents.length} acara
                  tersisa)
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
