import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarPlus,
  Check,
  ChevronRight,
  Info,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {usePageActionContext, useRegisterPageAction} from '../context/PageActionContext';
import {useToast} from '../context/ToastContext';
import {fetchAllRows, insertInChunks, supabase} from '../lib/supabase';
import {
  ALL_GENERUS_CLASSES,
  CLASS_LABELS,
  type AttendanceStatus,
  type Desa,
  type EventItem,
  type GenerusClass,
  type Kelompok,
  type ScopeLevel,
} from '../types/database';
import {
  canCreateEvent,
  formatEventDateID,
  formatMonthYearLabel,
  formatTargetClassesLabel,
  getAllowedCreateLevels,
  getEventAccessTag,
  getEventScopeLabel,
  getEventViewModeConfig,
  getRegionLookup,
  getTierDisplayMeta,
  isEventOwnerOrSuper,
  type EventViewMode,
} from '../utils/attendancePermissions';
import {EventDetailView} from './EventDetailView';
import {SelectField} from './SelectField';

interface EventsManagerProps {
  selectedEventId?: string | null;
  onSelectEvent?: (eventId: string | null, options?: {replace?: boolean}) => void;
}

export const EventsManager: React.FC<EventsManagerProps> = ({
  selectedEventId: controlledEventId,
  onSelectEvent,
}) => {
  const {profile} = useAuth();
  const {showToast} = useToast();
  const pageActionCtx = usePageActionContext();
  const [createTriggerEl, setCreateTriggerEl] = useState<HTMLButtonElement | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [desas, setDesas] = useState<Desa[]>([]);
  const [kelompoks, setKelompoks] = useState<Kelompok[]>([]);
  const [internalEventId, setInternalEventId] = useState<string | null>(null);

  const selectedEventId = controlledEventId !== undefined ? controlledEventId : internalEventId;
  const setSelectedEventId = useCallback(
    (eventId: string | null, options?: {replace?: boolean}) => {
      if (onSelectEvent) {
        onSelectEvent(eventId, options);
      } else {
        setInternalEventId(eventId);
      }
    },
    [onSelectEvent],
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Opsi A: 2 primary view modes ("Acara Saya" vs "Pantauan Wilayah") + optional sub-level filter
  const [viewMode, setViewMode] = useState<EventViewMode>('mine');
  const [monitoringSubLevel, setMonitoringSubLevel] = useState<'all' | ScopeLevel>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [filterDesaId, setFilterDesaId] = useState<string>('all');
  const [filterKelompokId, setFilterKelompokId] = useState<string>('all');
  const [visibleLimit, setVisibleLimit] = useState(15);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Opsi B: Lightweight batched attendance counts per visible event
  const [eventAttStats, setEventAttStats] = useState<
    Record<string, {total: number; hadir: number}>
  >({});

  // Create Event Form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [createLevel, setCreateLevel] = useState<ScopeLevel>('kelompok');
  const [createDesaId, setCreateDesaId] = useState('');
  const [createKelompokId, setCreateKelompokId] = useState('');
  const [targetClasses, setTargetClasses] = useState<GenerusClass[]>([...ALL_GENERUS_CLASSES]);
  const [creating, setCreating] = useState(false);

  const allowedLevels = useMemo(
    () => (profile ? getAllowedCreateLevels(profile) : []),
    [profile],
  );

  const viewConfig = useMemo(() => getEventViewModeConfig(profile?.role), [profile?.role]);

  useEffect(() => {
    setViewMode('mine');
    setMonitoringSubLevel('all');
    setFilterDesaId('all');
    setFilterKelompokId('all');
    setVisibleLimit(15);
  }, [profile?.role]);

  useEffect(() => {
    if (!loading && selectedEventId && !events.some((e) => e.id === selectedEventId)) {
      setSelectedEventId(null, {replace: true});
    }
  }, [loading, selectedEventId, events, setSelectedEventId]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!supabase || !profile) return;
      if (!silent) {
        setLoading(true);
      }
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
            'Gagal memuat daftar acara.',
        );
        setLoading(false);
        return;
      }

      const loadedDesas = (desaRes.data ?? []) as Desa[];
      const loadedKelompoks = (kelRes.data ?? []) as Kelompok[];
      setEvents(
        ((evRes.data ?? []) as EventItem[]).map((ev) => ({
          ...ev,
          target_classes:
            ev.target_classes && ev.target_classes.length > 0
              ? ev.target_classes
              : [...ALL_GENERUS_CLASSES],
        })),
      );
      setDesas(loadedDesas);
      setKelompoks(loadedKelompoks);

      if (allowedLevels.length > 0) {
        setCreateLevel((prev) => (allowedLevels.includes(prev) ? prev : allowedLevels[0]));
      }
      if (profile.desa_id) {
        setCreateDesaId(profile.desa_id);
      } else if (loadedDesas.length > 0) {
        setCreateDesaId((prev) => prev || loadedDesas[0].id);
      }
      if (profile.kelompok_id) {
        setCreateKelompokId(profile.kelompok_id);
      }

      setLoading(false);
    },
    [profile, allowedLevels],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const formKelompokOptions = useMemo(() => {
    return kelompoks.filter((k) => k.desa_id === createDesaId);
  }, [kelompoks, createDesaId]);

  useEffect(() => {
    if (createLevel === 'kelompok' && profile?.role === 'super_admin') {
      const stillValid = formKelompokOptions.some((k) => k.id === createKelompokId);
      if (!stillValid) {
        setCreateKelompokId(formKelompokOptions[0]?.id ?? '');
      }
    }
  }, [createLevel, profile?.role, formKelompokOptions, createKelompokId]);

  const {desaMap, kelompokMap} = useMemo(
    () => getRegionLookup(desas, kelompoks),
    [desas, kelompoks],
  );

  const isTopAdmin = profile?.role === 'super_admin' || profile?.role === 'admin_daerah';
  const isDesaAdmin = profile?.role === 'admin_desa';
  const isPamong = profile?.role === 'pamong';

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
    if (isPamong) return 'all';
    if (viewMode === 'mine') return viewConfig.mineLevel;
    return monitoringSubLevel;
  }, [isPamong, viewMode, viewConfig.mineLevel, monitoringSubLevel]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (!isPamong) {
        if (viewMode === 'mine') {
          if (ev.level !== viewConfig.mineLevel) return false;
        } else {
          if (!viewConfig.monitoringLevels.includes(ev.level)) return false;
          if (monitoringSubLevel !== 'all' && ev.level !== monitoringSubLevel) return false;
        }
      }
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (monthFilter !== 'all' && !ev.event_date.startsWith(monthFilter)) return false;
      if (isTopAdmin && activeLevelFilter !== 'daerah' && filterDesaId !== 'all' && ev.desa_id !== filterDesaId) {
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
    isPamong,
    viewMode,
    viewConfig,
    monitoringSubLevel,
    activeLevelFilter,
    statusFilter,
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

  // Batch fetch attendance summary (hadir / total) for currently visible events
  const visibleEventIdsKey = useMemo(
    () => visibleEvents.map((e) => e.id).join(','),
    [visibleEvents],
  );

  useEffect(() => {
    if (!supabase || !visibleEventIdsKey) {
      return;
    }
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

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId],
  );

  const toggleTargetClass = (cls: GenerusClass) => {
    setTargetClasses((prev) => {
      if (prev.includes(cls)) {
        return prev.length > 1 ? prev.filter((c) => c !== cls) : prev;
      }
      return ALL_GENERUS_CLASSES.filter((c) => c === cls || prev.includes(c));
    });
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !profile || !canCreateEvent(profile)) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      setError('Nama acara minimal 3 karakter.');
      return;
    }
    if (targetClasses.length === 0) {
      setError('Pilih minimal 1 target kelas generus.');
      return;
    }

    const level = allowedLevels.includes(createLevel) ? createLevel : allowedLevels[0];
    const targetDesaId =
      level === 'daerah'
        ? null
        : profile.role === 'admin_desa' || profile.role === 'admin_kelompok'
          ? profile.desa_id
          : createDesaId || null;

    const targetKelompokId =
      level === 'kelompok'
        ? profile.role === 'admin_kelompok'
          ? profile.kelompok_id
          : createKelompokId || null
        : null;

    if ((level === 'desa' || level === 'kelompok') && !targetDesaId) {
      setError('Silakan pilih Desa penyelenggara.');
      return;
    }
    if (level === 'kelompok' && !targetKelompokId) {
      setError('Silakan pilih Kelompok penyelenggara.');
      return;
    }

    setCreating(true);
    setError(null);

    try {
      const client = supabase;
      const {data: targetGenerus, error: gErr} = await fetchAllRows<{
        id: string;
        desa_id: string;
        kelompok_id: string;
      }>((from, to) => {
        let gQuery = client
          .from('generus')
          .select('id, desa_id, kelompok_id')
          .eq('is_active', true)
          .in('class_level', targetClasses)
          .order('id', {ascending: true});

        if (level === 'desa' && targetDesaId) {
          gQuery = gQuery.eq('desa_id', targetDesaId);
        } else if (level === 'kelompok' && targetKelompokId) {
          gQuery = gQuery.eq('kelompok_id', targetKelompokId);
        }
        return gQuery.range(from, to);
      });
      if (gErr) throw new Error(gErr.message);

      const {data: createdEvent, error: evErr} = await client
        .from('events')
        .insert({
          title: cleanTitle,
          level,
          desa_id: targetDesaId,
          kelompok_id: targetKelompokId,
          target_classes: targetClasses,
          event_date: eventDate,
          status: 'open',
          created_by: profile.id,
          created_by_name: profile.full_name,
        })
        .select('*')
        .single();

      if (evErr || !createdEvent) {
        throw new Error(evErr?.message ?? 'Gagal membuat acara.');
      }

      const attendees = targetGenerus ?? [];
      if (attendees.length > 0) {
        const rows = attendees.map((g) => ({
          event_id: createdEvent.id,
          generus_id: g.id,
          desa_id: g.desa_id,
          kelompok_id: g.kelompok_id,
          status: 'belum_hadir',
          method: 'initial',
        }));

        const {error: attErr} = await insertInChunks('attendances', rows);
        if (attErr) throw new Error(attErr.message);
      }

      setTitle('');
      setTargetClasses([...ALL_GENERUS_CLASSES]);
      setShowCreateForm(false);
      if (level === viewConfig.mineLevel) {
        setViewMode('mine');
      } else {
        setViewMode('monitoring');
        setMonitoringSubLevel(level);
      }
      showToast(
        `Acara "${cleanTitle}" dibuat dengan ${attendees.length} peserta target (${formatTargetClassesLabel(targetClasses)}).`,
      );
      await loadData(true);
      setSelectedEventId(createdEvent.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat acara.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteEvent = async (ev: EventItem) => {
    if (!supabase || !profile || !isEventOwnerOrSuper(profile, ev)) return;
    setDeletingId(ev.id);
    setError(null);

    const {error: delErr} = await supabase.from('events').delete().eq('id', ev.id);
    setDeletingId(null);
    setConfirmDeleteId(null);

    if (delErr) {
      setError(delErr.message);
      return;
    }

    if (selectedEventId === ev.id) {
      setSelectedEventId(null);
    }
    showToast(`Acara "${ev.title}" beserta data presensinya berhasil dihapus.`);
    await loadData(true);
  };

  const handleBackToList = useCallback(() => {
    setSelectedEventId(null);
    void loadData(true);
  }, [loadData]);

  const handleEventUpdated = useCallback((updated: EventItem) => {
    setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  }, []);

  const handleEventDeletedFromDetail = useCallback(
    (deletedTitle: string) => {
      setSelectedEventId(null);
      showToast(`Acara "${deletedTitle}" beserta data presensinya berhasil dihapus.`);
      void loadData(true);
    },
    [loadData, setSelectedEventId, showToast],
  );

  useRegisterPageAction(
    !selectedEvent && !showCreateForm && profile && canCreateEvent(profile)
      ? {
          label: 'Buat Acara Baru',
          shortLabel: 'Acara',
          onClick: () => {
            setShowCreateForm(true);
            setError(null);
            pageActionCtx?.scrollToTop();
          },
        }
      : null,
    createTriggerEl,
  );

  if (!profile) return null;

  if (selectedEventId && loading && !selectedEvent) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500 dark:text-slate-400">
        Memuat detail acara...
      </div>
    );
  }

  if (selectedEvent) {
    return (
      <EventDetailView
        event={selectedEvent}
        desas={desas}
        kelompoks={kelompoks}
        onBack={handleBackToList}
        onEventUpdated={handleEventUpdated}
        onEventDeleted={handleEventDeletedFromDetail}
      />
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Calendar
              className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isPamong ? 'Acara Pengajian Aktif' : 'Acara Pengajian & Presensi'}
              </h2>
              {isPamong && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Pilih acara berlangsung untuk mulai Scan Kamera atau Monitor.
                </p>
              )}
            </div>
          </div>

          {canCreateEvent(profile) && (
            <button
              ref={setCreateTriggerEl}
              type="button"
              onClick={() => {
                setShowCreateForm((prev) => !prev);
                setError(null);
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 whitespace-nowrap cursor-pointer"
            >
              <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Buat Acara Baru</span>
            </button>
          )}
        </div>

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

        {showCreateForm && canCreateEvent(profile) && (
          <form
            onSubmit={handleCreateEvent}
            className="mt-5 border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="sm:col-span-2 lg:col-span-4">
                <label
                  htmlFor="ev-title"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Nama Acara Pengajian
                </label>
                <input
                  id="ev-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Pengajian Muda-Mudi November"
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  required
                  minLength={3}
                />
              </div>

              <div className="lg:col-span-2">
                <label
                  htmlFor="ev-date"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Tanggal
                </label>
                <input
                  id="ev-date"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  required
                />
              </div>

              {allowedLevels.length > 1 && (
                <div className="lg:col-span-2">
                  <label
                    htmlFor="ev-level"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Tingkat
                  </label>
                  <SelectField
                    id="ev-level"
                    value={createLevel}
                    onChange={(e) => setCreateLevel(e.target.value as ScopeLevel)}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="daerah">Daerah</option>
                    <option value="desa">Desa</option>
                    <option value="kelompok">Kelompok</option>
                  </SelectField>
                </div>
              )}

              {profile.role === 'super_admin' &&
                (createLevel === 'desa' || createLevel === 'kelompok') && (
                  <div className="lg:col-span-2">
                    <label
                      htmlFor="ev-desa"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Desa
                    </label>
                    <SelectField
                      id="ev-desa"
                      value={createDesaId}
                      onChange={(e) => setCreateDesaId(e.target.value)}
                      wrapperClassName="mt-1"
                      className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                      required
                    >
                      {desas.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                )}

              {profile.role === 'super_admin' && createLevel === 'kelompok' && (
                <div className="lg:col-span-2">
                  <label
                    htmlFor="ev-kelompok"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Kelompok
                  </label>
                  <SelectField
                    id="ev-kelompok"
                    value={createKelompokId}
                    onChange={(e) => setCreateKelompokId(e.target.value)}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                    required
                  >
                    {formKelompokOptions.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}
            </div>

            {/* Target Class Multi-Select Checkboxes */}
            <div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Target Kelas Peserta (Centang satu atau lebih)
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                {ALL_GENERUS_CLASSES.map((cls) => {
                  const checked = targetClasses.includes(cls);
                  return (
                    <label
                      key={cls}
                      className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        checked
                          ? 'border-emerald-700 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTargetClass(cls)}
                        className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-800 focus:ring-emerald-700"
                      />
                      <span>{CLASS_LABELS[cls]}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Batal</span>
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{creating ? 'Menyiapkan Peserta...' : 'Buat & Buka Acara'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Event List (Opsi A Mode Split + Opsi B Progress & Tier Labels) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Daftar Acara
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Menampilkan {filteredEvents.length} acara
              </p>
            </div>

            {!isPamong && (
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
                  className={`min-h-[38px] min-w-0 truncate rounded-md px-2.5 sm:px-3.5 py-1 text-center text-xs font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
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
                  className={`min-h-[38px] min-w-0 truncate rounded-md px-2.5 sm:px-3.5 py-1 text-center text-xs font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                    viewMode === 'monitoring'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {viewConfig.monitoringLabel} ({modeCounts.monitoring})
                </button>
              </div>
            )}
          </div>

          {/* Sub-filter & Scope Context Notice in Monitoring Mode */}
          {!isPamong && viewMode === 'monitoring' && (
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
              <p className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Info
                  className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5"
                  aria-hidden="true"
                />
                <span>{viewConfig.monitoringNotice}</span>
              </p>

              <div className="grid w-full grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 sm:w-auto shrink-0">
                {viewConfig.monitoringSubOptions.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setMonitoringSubLevel(opt.key);
                      setVisibleLimit(15);
                    }}
                    className={`min-h-[32px] min-w-0 truncate rounded-md px-2 sm:px-3 py-1 text-center text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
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

          {/* Search, Period, Region & Status Filters */}
          {(() => {
            const showDesaFilter = isTopAdmin && activeLevelFilter !== 'daerah' && desas.length > 0;
            const showKelompokFilter =
              (isTopAdmin || isDesaAdmin) &&
              activeLevelFilter === 'kelompok' &&
              kelompokFilterOptions.length > 0;
            const hasRegionDropdowns = showDesaFilter || showKelompokFilter;

            return (
              <div className="space-y-2 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
                <div
                  className={
                    hasRegionDropdowns
                      ? 'grid grid-cols-2 gap-2 sm:contents'
                      : 'flex items-center gap-2 sm:contents'
                  }
                >
                  <div
                    className={
                      hasRegionDropdowns
                        ? 'relative col-span-2 sm:flex-1 sm:min-w-[180px]'
                        : 'relative flex-1 min-w-0 sm:min-w-[180px]'
                    }
                  >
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
                      aria-label="Filter bulan acara"
                      wrapperClassName={
                        hasRegionDropdowns
                          ? showDesaFilter || showKelompokFilter
                            ? ''
                            : 'col-span-2 sm:w-auto'
                          : 'w-[132px] shrink-0 sm:w-auto'
                      }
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

                  {showDesaFilter && (
                    <SelectField
                      value={filterDesaId}
                      onChange={(e) => {
                        setFilterDesaId(e.target.value);
                        setVisibleLimit(15);
                      }}
                      aria-label="Filter desa acara"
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

                  {showKelompokFilter && (
                    <SelectField
                      value={filterKelompokId}
                      onChange={(e) => {
                        setFilterKelompokId(e.target.value);
                        setVisibleLimit(15);
                      }}
                      aria-label="Filter kelompok acara"
                      wrapperClassName={
                        showDesaFilter && monthOptions.length > 0 ? 'col-span-2 sm:w-auto' : ''
                      }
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

                <div className="grid w-full grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 sm:w-auto">
                  {(
                    [
                      {key: 'all', label: 'Semua'},
                      {key: 'open', label: 'Berlangsung'},
                      {key: 'closed', label: 'Ditutup'},
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setStatusFilter(tab.key);
                        setVisibleLimit(15);
                      }}
                      className={`min-h-[34px] min-w-0 truncate rounded-md px-2 sm:px-3 py-1 text-center text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        statusFilter === tab.key
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            Memuat daftar acara...
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Tidak ada acara yang cocok dengan filter ini.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {canCreateEvent(profile)
                ? 'Ubah tab/filter di atas atau klik Buat Acara Baru untuk memulai presensi.'
                : 'Tunggu Admin Daerah atau Admin Desa membuka acara baru.'}
            </p>
          </div>
        ) : (
          <div>
            {groupedByMonth.map((group) => (
              <div key={group.monthKey}>
                <div className="border-y border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 px-4 py-2 sm:px-5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {group.label}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {group.items.length} acara
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {group.items.map((ev) => {
                    const ownerOrSuper = isEventOwnerOrSuper(profile, ev);
                    const tier = getTierDisplayMeta(ev.level);
                    const accessTag = getEventAccessTag(profile, ev);
                    const att = eventAttStats[ev.id];
                    const pct =
                      att && att.total > 0 ? Math.round((att.hadir / att.total) * 100) : 0;
                    const isConfirmingDelete = confirmDeleteId === ev.id;

                    return (
                      <div
                        key={ev.id}
                        className="px-4 py-3.5 sm:px-5 sm:py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedEventId(ev.id)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs min-w-0">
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
                              <ChevronRight
                                className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500 sm:hidden"
                                aria-hidden="true"
                              />
                            </div>

                            <p className="mt-1 text-[15px] sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                              {ev.title}
                            </p>

                            <div className="mt-1.5 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                                  {formatEventDateID(ev.event_date)}
                                </span>
                                <span
                                  className="text-slate-300 dark:text-slate-700"
                                  aria-hidden="true"
                                >
                                  /
                                </span>
                                <span>{getEventScopeLabel(ev, desaMap, kelompokMap)}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>{formatTargetClassesLabel(ev.target_classes)}</span>
                                <span
                                  className="text-slate-300 dark:text-slate-700"
                                  aria-hidden="true"
                                >
                                  /
                                </span>
                                <span>Oleh {ev.created_by_name}</span>
                              </div>
                            </div>

                            {att && att.total > 0 && (
                              <div className="mt-2.5 flex items-center gap-2.5 w-full sm:max-w-xs">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${tier.barClass}`}
                                    style={{width: `${pct}%`}}
                                  />
                                </div>
                                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                                  {att.hadir}/{att.total} Hadir ({pct}%)
                                </span>
                              </div>
                            )}
                          </button>

                          {/* Mobile Bottom Row (only when delete is available so body uses full card width) */}
                          {ownerOrSuper && !isConfirmingDelete && (
                            <div className="flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2.5 sm:hidden">
                              <button
                                type="button"
                                onClick={() => setSelectedEventId(ev.id)}
                                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-400 cursor-pointer"
                              >
                                <span>Buka Detail Acara</span>
                                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(ev.id)}
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                                aria-label={`Hapus acara ${ev.title}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          )}

                          {/* Desktop Right Actions */}
                          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                            {ownerOrSuper && !isConfirmingDelete && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(ev.id)}
                                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:border-red-200 dark:hover:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                                aria-label={`Hapus acara ${ev.title}`}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedEventId(ev.id)}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              aria-label={`Buka acara ${ev.title}`}
                            >
                              <ChevronRight className="h-5 w-5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {isConfirmingDelete && (
                          <div className="mt-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 p-3.5">
                            <p className="text-xs font-semibold text-red-900 dark:text-red-300">
                              Hapus permanen acara &ldquo;{ev.title}&rdquo;?
                            </p>
                            <p className="mt-1 text-xs text-red-800 dark:text-red-200/90">
                              Seluruh daftar hadir &amp; log audit acara ini akan dihapus. Unduh PDF
                              dulu jika masih diperlukan.
                            </p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={deletingId === ev.id}
                                onClick={() => handleDeleteEvent(ev)}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {deletingId === ev.id ? 'Menghapus...' : 'Ya, Hapus Acara'}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === ev.id}
                                onClick={() => setConfirmDeleteId(null)}
                                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        )}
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
