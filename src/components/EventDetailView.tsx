import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Download,
  History,
  Info,
  Lock,
  Monitor,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {useToast} from '../context/ToastContext';
import {fetchAllRows, insertInChunks, supabase, updateByIdsInChunks} from '../lib/supabase';
import {
  ALL_GENERUS_CLASSES,
  CLASS_LABELS,
  ROLE_LABELS,
  type Attendance,
  type AttendanceLog,
  type AttendanceStatus,
  type Desa,
  type EventItem,
  type Generus,
  type GenerusClass,
  type Kelompok,
} from '../types/database';
import {
  ACTION_TYPE_LABELS,
  ATTENDANCE_STATUS_LABELS,
  canOperateOpenEvent,
  canScanEventQR,
  formatEventDateID,
  formatTargetClassesLabel,
  formatTimeShort,
  getEventScopeLabel,
  getRegionLookup,
  getTierDisplayMeta,
  isEventOwnerOrSuper,
  playFeedbackTone,
} from '../utils/attendancePermissions';
import {exportEventPDF} from '../utils/pdfReport';
import {QRScannerPanel, type ScanFeedback} from './QRScannerPanel';
import {SelectField} from './SelectField';

interface AttendanceRow extends Attendance {
  generus: Pick<Generus, 'id' | 'full_name' | 'gender' | 'class_level' | 'qr_token'> | null;
}

interface EventDetailViewProps {
  event: EventItem;
  desas: Desa[];
  kelompoks: Kelompok[];
  onBack: () => void;
  onEventUpdated: (updated: EventItem) => void;
  onEventDeleted?: (deletedTitle: string) => void;
}

type DetailTab = 'monitor' | 'scanner' | 'logs';

export const EventDetailView: React.FC<EventDetailViewProps> = ({
  event: initialEvent,
  desas,
  kelompoks,
  onBack,
  onEventUpdated,
  onEventDeleted,
}) => {
  const {
    profile,
    rawProfile,
    activeRoleMode,
    hasExtraPamongRole,
    switchingRole,
    switchRoleMode,
  } = useAuth();
  const mountedRef = useRef(true);
  const onEventUpdatedRef = useRef(onEventUpdated);
  onEventUpdatedRef.current = onEventUpdated;
  const reconcileTimerRef = useRef<number | null>(null);

  const {showToast} = useToast();
  const [event, setEvent] = useState<EventItem>(initialEvent);
  const [attendances, setAttendances] = useState<AttendanceRow[]>([]);
  const attendancesRef = useRef<AttendanceRow[]>([]);
  attendancesRef.current = attendances;
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (reconcileTimerRef.current !== null) {
        window.clearTimeout(reconcileTimerRef.current);
      }
    };
  }, []);

  const eventClasses = useMemo(
    () =>
      event.target_classes && event.target_classes.length > 0
        ? event.target_classes
        : ALL_GENERUS_CLASSES,
    [event.target_classes],
  );

  const canOperate = profile ? canOperateOpenEvent(profile, event) : false;
  const canScanQR = profile ? canScanEventQR(profile, event) : false;
  const isOwnerOrSuper = profile ? isEventOwnerOrSuper(profile, event) : false;
  const isReadOnly = !canOperate && !(event.status === 'closed' && isOwnerOrSuper);
  const canSwitchToPamongForEvent = Boolean(
    hasExtraPamongRole &&
      activeRoleMode === 'primary' &&
      event.status === 'open' &&
      ((rawProfile?.extra_pamong_scope === 'daerah' && event.level === 'daerah') ||
        (rawProfile?.extra_pamong_scope === 'desa' &&
          event.level === 'desa' &&
          event.desa_id === rawProfile.desa_id)),
  );

  const [activeTab, setActiveTab] = useState<DetailTab>(
    profile && canScanEventQR(profile, initialEvent) && profile.role === 'pamong'
      ? 'scanner'
      : 'monitor',
  );

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [classFilter, setClassFilter] = useState<'all' | GenerusClass>('all');
  const [desaFilter, setDesaFilter] = useState<string>('all');
  const [kelompokFilter, setKelompokFilter] = useState<string>('all');
  const [logSearch, setLogSearch] = useState('');
  const [visibleParticipantsLimit, setVisibleParticipantsLimit] = useState(60);
  const [visibleLogsLimit, setVisibleLogsLimit] = useState(50);

  // Close, Delete & Correction states
  const [confirmClose, setConfirmClose] = useState(false);
  const [closingEvent, setClosingEvent] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingEvent, setDeletingEvent] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [syncingNewGenerus, setSyncingNewGenerus] = useState(false);

  const [correctingRow, setCorrectingRow] = useState<AttendanceRow | null>(null);
  const [correctionStatus, setCorrectionStatus] = useState<AttendanceStatus>('hadir');
  const [correctionNote, setCorrectionNote] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);

  const [recentScans, setRecentScans] = useState<ScanFeedback[]>([]);

  const {desaMap, kelompokMap} = useMemo(
    () => getRegionLookup(desas, kelompoks),
    [desas, kelompoks],
  );

  const loadDetailData = useCallback(async () => {
    if (!supabase) return;
    const client = supabase;
    setError(null);

    const [eventRes, attRes, logRes] = await Promise.all([
      client.from('events').select('*').eq('id', initialEvent.id).maybeSingle(),
      fetchAllRows<AttendanceRow>((from, to) =>
        client
          .from('attendances')
          .select('*, generus:generus_id(id, full_name, gender, class_level, qr_token)')
          .eq('event_id', initialEvent.id)
          .order('id', {ascending: true})
          .range(from, to),
      ),
      fetchAllRows<AttendanceLog>((from, to) =>
        client
          .from('attendance_logs')
          .select('*')
          .eq('event_id', initialEvent.id)
          .order('created_at', {ascending: false})
          .order('id', {ascending: true})
          .range(from, to),
      ),
    ]);

    if (!mountedRef.current) return;

    if (eventRes.error || attRes.error || logRes.error) {
      setError(
        eventRes.error?.message ??
          attRes.error?.message ??
          logRes.error?.message ??
          'Gagal memuat data acara.',
      );
      setLoading(false);
      return;
    }

    if (eventRes.data) {
      const latestEvent: EventItem = {
        ...(eventRes.data as EventItem),
        target_classes:
          (eventRes.data as EventItem).target_classes?.length > 0
            ? (eventRes.data as EventItem).target_classes
            : [...ALL_GENERUS_CLASSES],
      };
      setEvent(latestEvent);
      onEventUpdatedRef.current(latestEvent);
    }

    const sortedAttendances = attRes.data.sort((a, b) =>
      (a.generus?.full_name ?? '').localeCompare(b.generus?.full_name ?? '', 'id'),
    );
    setAttendances(sortedAttendances);
    setLogs(logRes.data);
    setLoading(false);
  }, [initialEvent.id, profile?.role, profile?.scope_level]);

  const scheduleReconcile = useCallback(
    (delayMs = 700) => {
      if (reconcileTimerRef.current !== null) {
        window.clearTimeout(reconcileTimerRef.current);
      }
      reconcileTimerRef.current = window.setTimeout(() => {
        reconcileTimerRef.current = null;
        if (mountedRef.current) {
          void loadDetailData();
        }
      }, delayMs);
    },
    [loadDetailData],
  );

  useEffect(() => {
    void loadDetailData();
  }, [loadDetailData]);

  // Incremental Realtime sync
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let hasSubscribedOnce = false;

    const channel = client
      .channel(`event-live-${initialEvent.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendances',
          filter: `event_id=eq.${initialEvent.id}`,
        },
        (payload) => {
          if (payload.eventType === 'UPDATE' && payload.new) {
            const nextAtt = payload.new as Partial<Attendance>;
            if (nextAtt.id) {
              setAttendances((prev) =>
                prev.map((row) =>
                  row.id === nextAtt.id
                    ? {
                        ...row,
                        status: nextAtt.status ?? row.status,
                        method: nextAtt.method ?? row.method,
                        updated_by:
                          nextAtt.updated_by !== undefined ? nextAtt.updated_by : row.updated_by,
                        updated_by_name:
                          nextAtt.updated_by_name !== undefined
                            ? nextAtt.updated_by_name
                            : row.updated_by_name,
                        updated_by_role:
                          nextAtt.updated_by_role !== undefined
                            ? nextAtt.updated_by_role
                            : row.updated_by_role,
                        updated_at: nextAtt.updated_at ?? row.updated_at,
                      }
                    : row,
                ),
              );
              return;
            }
          }
          scheduleReconcile(700);
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'attendance_logs',
          filter: `event_id=eq.${initialEvent.id}`,
        },
        (payload) => {
          const incomingLog = payload.new as AttendanceLog | undefined;
          if (!incomingLog?.id) return;
          setLogs((prev) =>
            prev.some((l) => l.id === incomingLog.id) ? prev : [incomingLog, ...prev],
          );
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'events',
          filter: `id=eq.${initialEvent.id}`,
        },
        (payload) => {
          const nextEv = payload.new as Partial<EventItem> | undefined;
          if (!nextEv?.id) return;
          setEvent((prev) => {
            const merged: EventItem = {
              ...prev,
              ...nextEv,
              target_classes:
                nextEv.target_classes && nextEv.target_classes.length > 0
                  ? nextEv.target_classes
                  : prev.target_classes,
            };
            onEventUpdatedRef.current(merged);
            return merged;
          });
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (hasSubscribedOnce) {
            scheduleReconcile(400);
          } else {
            hasSubscribedOnce = true;
          }
        }
      });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleReconcile(400);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void client.removeChannel(channel);
    };
  }, [initialEvent.id, scheduleReconcile]);

  const counts = useMemo(() => {
    const summary = {
      total: attendances.length,
      hadir: 0,
      izin: 0,
      belum_hadir: 0,
      alfa: 0,
    };
    for (const row of attendances) {
      summary[row.status] += 1;
    }
    return summary;
  }, [attendances]);

  const showBelumHadir = event.status === 'open' || counts.belum_hadir > 0;
  const statusFilterOptions: ReadonlyArray<'all' | AttendanceStatus> = showBelumHadir
    ? ['all', 'belum_hadir', 'hadir', 'izin', 'alfa']
    : ['all', 'hadir', 'izin', 'alfa'];

  useEffect(() => {
    if (activeTab === 'scanner' && !canScanQR) {
      setActiveTab('monitor');
    }
  }, [activeTab, canScanQR]);

  useEffect(() => {
    if (!showBelumHadir && statusFilter === 'belum_hadir') {
      setStatusFilter('all');
    }
  }, [showBelumHadir, statusFilter]);

  const availableDesasInEvent = useMemo(() => {
    const ids = new Set(attendances.map((a) => a.desa_id));
    return desas.filter((d) => ids.has(d.id));
  }, [attendances, desas]);

  const availableKelompoksInEvent = useMemo(() => {
    const ids = new Set(
      attendances
        .filter((a) => desaFilter === 'all' || a.desa_id === desaFilter)
        .map((a) => a.kelompok_id),
    );
    return kelompoks.filter((k) => ids.has(k.id));
  }, [attendances, kelompoks, desaFilter]);

  const hasRegionFilters =
    availableDesasInEvent.length > 1 || availableKelompoksInEvent.length > 1;

  const regionScopedAttendances = useMemo(() => {
    return attendances.filter((row) => {
      if (desaFilter !== 'all' && row.desa_id !== desaFilter) return false;
      if (kelompokFilter !== 'all' && row.kelompok_id !== kelompokFilter) return false;
      return true;
    });
  }, [attendances, desaFilter, kelompokFilter]);

  const regionScopeLabel = useMemo(() => {
    const parts: string[] = [];
    if (desaFilter !== 'all') {
      parts.push(`Desa ${desaMap.get(desaFilter) ?? '-'}`);
    }
    if (kelompokFilter !== 'all') {
      parts.push(`Kelompok ${kelompokMap.get(kelompokFilter) ?? '-'}`);
    }
    return parts.length > 0 ? parts.join(' / ') : null;
  }, [desaFilter, kelompokFilter, desaMap, kelompokMap]);

  const genderAndClassBreakdown = useMemo(() => {
    const perClassMap = new Map<
      GenerusClass,
      {
        classLevel: GenerusClass;
        label: string;
        putraTotal: number;
        putraHadir: number;
        putriTotal: number;
        putriHadir: number;
        total: number;
        hadir: number;
        izin: number;
        belum_hadir: number;
        alfa: number;
      }
    >();

    for (const cls of ALL_GENERUS_CLASSES) {
      perClassMap.set(cls, {
        classLevel: cls,
        label: CLASS_LABELS[cls],
        putraTotal: 0,
        putraHadir: 0,
        putriTotal: 0,
        putriHadir: 0,
        total: 0,
        hadir: 0,
        izin: 0,
        belum_hadir: 0,
        alfa: 0,
      });
    }

    let putraTotal = 0;
    let putraHadir = 0;
    let putriTotal = 0;
    let putriHadir = 0;
    let total = 0;
    let hadir = 0;
    let izin = 0;
    let belum_hadir = 0;
    let alfa = 0;

    for (const row of regionScopedAttendances) {
      const cls = (row.generus?.class_level ?? 'muda_mudi') as GenerusClass;
      const gender = row.generus?.gender;
      const entry = perClassMap.get(cls);

      total += 1;
      if (row.status === 'hadir') hadir += 1;
      else if (row.status === 'izin') izin += 1;
      else if (row.status === 'belum_hadir') belum_hadir += 1;
      else if (row.status === 'alfa') alfa += 1;

      if (gender === 'L') {
        putraTotal += 1;
        if (row.status === 'hadir') putraHadir += 1;
      } else if (gender === 'P') {
        putriTotal += 1;
        if (row.status === 'hadir') putriHadir += 1;
      }

      if (entry) {
        entry.total += 1;
        entry[row.status] += 1;
        if (gender === 'L') {
          entry.putraTotal += 1;
          if (row.status === 'hadir') entry.putraHadir += 1;
        } else if (gender === 'P') {
          entry.putriTotal += 1;
          if (row.status === 'hadir') entry.putriHadir += 1;
        }
      }
    }

    const classRows = ALL_GENERUS_CLASSES.filter(
      (cls) => eventClasses.includes(cls) || (perClassMap.get(cls)?.total ?? 0) > 0,
    ).map((cls) => perClassMap.get(cls)!);

    return {
      putraTotal,
      putraHadir,
      putriTotal,
      putriHadir,
      total,
      hadir,
      izin,
      belum_hadir,
      alfa,
      classRows,
    };
  }, [regionScopedAttendances, eventClasses]);

  const filteredAttendances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return regionScopedAttendances.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (classFilter !== 'all' && (row.generus?.class_level ?? 'muda_mudi') !== classFilter) {
        return false;
      }
      if (!q) return true;
      return (row.generus?.full_name ?? '').toLowerCase().includes(q);
    });
  }, [regionScopedAttendances, statusFilter, classFilter, search]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.generus_name.toLowerCase().includes(q) ||
        l.actor_name.toLowerCase().includes(q) ||
        (l.note ?? '').toLowerCase().includes(q),
    );
  }, [logs, logSearch]);

  useEffect(() => {
    setVisibleParticipantsLimit(60);
  }, [statusFilter, classFilter, desaFilter, kelompokFilter, search]);

  useEffect(() => {
    setVisibleLogsLimit(50);
  }, [logSearch]);

  const displayedAttendances = useMemo(
    () => filteredAttendances.slice(0, visibleParticipantsLimit),
    [filteredAttendances, visibleParticipantsLimit],
  );

  const displayedLogs = useMemo(
    () => filteredLogs.slice(0, visibleLogsLimit),
    [filteredLogs, visibleLogsLimit],
  );

  const updateAttendanceWithLog = async (
    row: AttendanceRow,
    nextStatus: AttendanceStatus,
    actionType: 'qr_scan' | 'manual_hadir' | 'manual_izin' | 'correction',
    note: string | null,
  ) => {
    if (!supabase || !profile) return;
    const nowIso = new Date().toISOString();
    const roleLabel = ROLE_LABELS[profile.role];
    const method =
      actionType === 'qr_scan'
        ? 'qr_scan'
        : actionType === 'correction'
          ? 'correction'
          : 'manual';

    const {data: updatedAtt, error: updErr} = await supabase
      .from('attendances')
      .update({
        status: nextStatus,
        method,
        updated_by: profile.id,
        updated_by_name: profile.full_name,
        updated_by_role: roleLabel,
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .select('*')
      .single();

    if (updErr) {
      throw new Error(updErr.message);
    }

    const {data: insertedLog, error: logErr} = await supabase
      .from('attendance_logs')
      .insert({
        attendance_id: row.id,
        event_id: event.id,
        generus_id: row.generus_id,
        generus_name: row.generus?.full_name ?? 'Generus',
        previous_status: row.status,
        new_status: nextStatus,
        action_type: actionType,
        actor_id: profile.id,
        actor_name: profile.full_name,
        actor_role: roleLabel,
        note,
      })
      .select('*')
      .single();

    if (logErr) {
      throw new Error(logErr.message);
    }

    if (updatedAtt) {
      const attPatch = updatedAtt as Partial<Attendance>;
      setAttendances((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? {
                ...item,
                status: attPatch.status ?? nextStatus,
                method: attPatch.method ?? method,
                updated_by: attPatch.updated_by ?? profile.id,
                updated_by_name: attPatch.updated_by_name ?? profile.full_name,
                updated_by_role: attPatch.updated_by_role ?? roleLabel,
                updated_at: attPatch.updated_at ?? nowIso,
              }
            : item,
        ),
      );
    }

    if (insertedLog) {
      const logItem = insertedLog as AttendanceLog;
      setLogs((prev) => (prev.some((l) => l.id === logItem.id) ? prev : [logItem, ...prev]));
    }
  };

  const markRecentScanUndone = (attendanceId: string) => {
    setRecentScans((prev) =>
      prev.map((item) =>
        item.attendanceId === attendanceId && !item.undone
          ? {
              ...item,
              undone: true,
              title: item.title.replace(' · Hadir Tercatat', ' · Dibatalkan'),
              detail: 'Status dikembalikan ke Belum Hadir.',
            }
          : item,
      ),
    );
  };

  const handleManualMark = async (
    row: AttendanceRow,
    nextStatus: 'hadir' | 'izin' | 'belum_hadir',
  ) => {
    if (!canOperate || busyRowId || row.status === nextStatus) return;
    setBusyRowId(row.id);
    setError(null);
    const prevLabel = ATTENDANCE_STATUS_LABELS[row.status];
    try {
      await updateAttendanceWithLog(
        row,
        nextStatus,
        nextStatus === 'hadir'
          ? 'manual_hadir'
          : nextStatus === 'izin'
            ? 'manual_izin'
            : 'correction',
        nextStatus === 'hadir'
          ? 'Klik hadir manual'
          : nextStatus === 'izin'
            ? 'Klik izin manual'
            : `Pembatalan status ${prevLabel} ke Belum Hadir`,
      );
      if (nextStatus === 'belum_hadir') {
        markRecentScanUndone(row.id);
        showToast(
          `Status ${row.generus?.full_name ?? 'peserta'} dikembalikan ke Belum Hadir.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui kehadiran.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleUndoScanFromScanner = async (attendanceId: string): Promise<boolean> => {
    if (!canOperate || event.status !== 'open') return false;
    const row = attendancesRef.current.find((item) => item.id === attendanceId);
    if (!row || row.status === 'belum_hadir') return false;
    setError(null);
    try {
      await updateAttendanceWithLog(
        row,
        'belum_hadir',
        'correction',
        'Pembatalan hasil scan QR ke Belum Hadir',
      );
      markRecentScanUndone(attendanceId);
      showToast(
        `Scan ${row.generus?.full_name ?? 'peserta'} dibatalkan (kembali Belum Hadir).`,
      );
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membatalkan status scan.');
      return false;
    }
  };

  const handleConfirmCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingRow || !isOwnerOrSuper || event.status !== 'closed') return;
    setBusyRowId(correctingRow.id);
    setError(null);

    try {
      await updateAttendanceWithLog(
        correctingRow,
        correctionStatus,
        'correction',
        correctionNote.trim() || 'Koreksi kesalahan input pasca-tutup acara',
      );
      showToast(
        `Status ${correctingRow.generus?.full_name ?? ''} dikoreksi ke ${ATTENDANCE_STATUS_LABELS[correctionStatus]}.`,
      );
      setCorrectingRow(null);
      setCorrectionNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan koreksi.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleCloseEvent = async () => {
    if (!supabase || !profile || !isOwnerOrSuper || event.status !== 'open') return;
    setClosingEvent(true);
    setError(null);

    try {
      const nowIso = new Date().toISOString();
      const roleLabel = ROLE_LABELS[profile.role];
      const pendingRows = attendances.filter((a) => a.status === 'belum_hadir');

      if (pendingRows.length > 0) {
        const pendingIds = pendingRows.map((p) => p.id);
        const {error: batchUpdErr} = await updateByIdsInChunks('attendances', pendingIds, {
          status: 'alfa',
          method: 'auto_close',
          updated_by: profile.id,
          updated_by_name: profile.full_name,
          updated_by_role: roleLabel,
          updated_at: nowIso,
        });

        if (batchUpdErr) throw new Error(batchUpdErr.message);

        const logPayload = pendingRows.map((p) => ({
          attendance_id: p.id,
          event_id: event.id,
          generus_id: p.generus_id,
          generus_name: p.generus?.full_name ?? 'Generus',
          previous_status: 'belum_hadir',
          new_status: 'alfa',
          action_type: 'auto_alfa_close',
          actor_id: profile.id,
          actor_name: profile.full_name,
          actor_role: roleLabel,
          note: 'Otomatis menjadi Alfa saat acara ditutup',
        }));

        const {error: batchLogErr} = await insertInChunks('attendance_logs', logPayload);
        if (batchLogErr) throw new Error(batchLogErr.message);
      }

      const {error: closeErr} = await supabase
        .from('events')
        .update({
          status: 'closed',
          closed_by: profile.id,
          closed_by_name: profile.full_name,
          closed_at: nowIso,
        })
        .eq('id', event.id);

      if (closeErr) throw new Error(closeErr.message);

      setConfirmClose(false);
      setActiveTab('monitor');
      showToast(
        `Acara ditutup. ${pendingRows.length} peserta yang belum hadir otomatis berstatus Alfa.`,
      );
      await loadDetailData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menutup acara.');
    } finally {
      setClosingEvent(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!supabase || !isOwnerOrSuper) return;
    setDeletingEvent(true);
    setError(null);

    const {error: delErr} = await supabase.from('events').delete().eq('id', event.id);
    if (!mountedRef.current) return;

    setDeletingEvent(false);
    if (delErr) {
      setError(delErr.message);
      setConfirmDelete(false);
      return;
    }

    if (onEventDeleted) {
      onEventDeleted(event.title);
    } else {
      onBack();
    }
  };

  const handleSyncNewGenerus = async () => {
    if (!supabase || !isOwnerOrSuper || event.status !== 'open') return;
    setSyncingNewGenerus(true);
    setError(null);

    try {
      const client = supabase;
      const {data: scopedGenerus, error: gErr} = await fetchAllRows<{
        id: string;
        desa_id: string;
        kelompok_id: string;
      }>((from, to) => {
        let query = client
          .from('generus')
          .select('id, desa_id, kelompok_id')
          .eq('is_active', true)
          .in('class_level', eventClasses)
          .order('id', {ascending: true});

        if (event.level === 'desa' && event.desa_id) {
          query = query.eq('desa_id', event.desa_id);
        } else if (event.level === 'kelompok' && event.kelompok_id) {
          query = query.eq('kelompok_id', event.kelompok_id);
        }
        return query.range(from, to);
      });
      if (gErr) throw new Error(gErr.message);

      const existingIds = new Set(attendancesRef.current.map((a) => a.generus_id));
      const missing = scopedGenerus.filter((g) => !existingIds.has(g.id));

      if (missing.length === 0) {
        showToast('Semua generus aktif sesuai target kelas sudah masuk dalam daftar acara.', 'info');
        setSyncingNewGenerus(false);
        return;
      }

      const insertRows = missing.map((g) => ({
        event_id: event.id,
        generus_id: g.id,
        desa_id: g.desa_id,
        kelompok_id: g.kelompok_id,
        status: 'belum_hadir',
        method: 'initial',
      }));

      const {error: insErr} = await insertInChunks('attendances', insertRows);
      if (insErr) throw new Error(insErr.message);

      showToast(`${missing.length} generus baru berhasil ditambahkan ke daftar acara.`);
      await loadDetailData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyinkronkan generus baru.');
    } finally {
      setSyncingNewGenerus(false);
    }
  };

  const pushRecentScan = (item: ScanFeedback) => {
    setRecentScans((prev) => [item, ...prev].slice(0, 8));
  };

  const handleScanToken = async (token: string): Promise<ScanFeedback> => {
    const nowTime = new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    if (event.status !== 'open' || !canScanQR) {
      playFeedbackTone('error');
      const fb: ScanFeedback = {
        kind: 'error',
        title: event.status !== 'open' ? 'Acara Sudah Ditutup' : 'Scan QR Tidak Tersedia',
        detail:
          event.status !== 'open'
            ? 'Scan QR tidak dapat diproses karena acara telah ditutup.'
            : 'Fitur scan QR hanya tersedia untuk acara tingkat Desa dan Daerah.',
        timestamp: nowTime,
      };
      pushRecentScan(fb);
      return fb;
    }

    const matchedRow = attendancesRef.current.find(
      (row) => row.generus?.qr_token?.toLowerCase() === token.toLowerCase(),
    );

    if (matchedRow) {
      const name = matchedRow.generus?.full_name ?? 'Generus';
      const kel = kelompokMap.get(matchedRow.kelompok_id) ?? '-';
      const desa = desaMap.get(matchedRow.desa_id) ?? '-';

      if (matchedRow.status === 'hadir') {
        playFeedbackTone('duplicate');
        const fb: ScanFeedback = {
          kind: 'duplicate',
          title: `${name} · Sudah Hadir`,
          detail: `Sudah tercatat hadir sebelumnya oleh ${matchedRow.updated_by_name ?? 'petugas'}.`,
          timestamp: nowTime,
        };
        pushRecentScan(fb);
        return fb;
      }

      try {
        await updateAttendanceWithLog(
          matchedRow,
          'hadir',
          'qr_scan',
          `Scan QR oleh ${profile?.full_name ?? 'Pamong'}`,
        );
        playFeedbackTone('success');
        const fb: ScanFeedback = {
          kind: 'success',
          title: `${name} · Hadir Tercatat`,
          detail: `${kel}, Desa ${desa}`,
          timestamp: nowTime,
          attendanceId: matchedRow.id,
        };
        pushRecentScan(fb);
        return fb;
      } catch (err) {
        playFeedbackTone('error');
        const fb: ScanFeedback = {
          kind: 'error',
          title: 'Gagal Menyimpan Scan',
          detail: err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan data.',
          timestamp: nowTime,
        };
        pushRecentScan(fb);
        return fb;
      }
    }

    if (supabase) {
      const {data: foundGenerus} = await supabase
        .from('generus')
        .select('id, full_name, class_level, desa_id, kelompok_id, is_active')
        .eq('qr_token', token)
        .maybeSingle();

      if (foundGenerus) {
        const gDesa = desaMap.get(foundGenerus.desa_id) ?? '-';
        const gKel = kelompokMap.get(foundGenerus.kelompok_id) ?? '-';

        if (
          (event.level === 'desa' && foundGenerus.desa_id !== event.desa_id) ||
          (event.level === 'kelompok' && foundGenerus.kelompok_id !== event.kelompok_id)
        ) {
          playFeedbackTone('error');
          const fb: ScanFeedback = {
            kind: 'error',
            title: `Ditolak · Di Luar Cakupan Wilayah`,
            detail: `${foundGenerus.full_name} terdaftar di ${gKel}, Desa ${gDesa}.`,
            timestamp: nowTime,
          };
          pushRecentScan(fb);
          return fb;
        }

        const gClass = (foundGenerus.class_level ?? 'muda_mudi') as GenerusClass;
        if (!eventClasses.includes(gClass)) {
          playFeedbackTone('error');
          const fb: ScanFeedback = {
            kind: 'error',
            title: `Ditolak · Bukan Target Kelas Acara`,
            detail: `${foundGenerus.full_name} kelas ${CLASS_LABELS[gClass]}. Acara ini khusus ${formatTargetClassesLabel(eventClasses)}.`,
            timestamp: nowTime,
          };
          pushRecentScan(fb);
          return fb;
        }

        if (!foundGenerus.is_active) {
          playFeedbackTone('error');
          const fb: ScanFeedback = {
            kind: 'error',
            title: `${foundGenerus.full_name} · Nonaktif`,
            detail: 'Status peserta ini sedang dinonaktifkan.',
            timestamp: nowTime,
          };
          pushRecentScan(fb);
          return fb;
        }

        playFeedbackTone('error');
        const fb: ScanFeedback = {
          kind: 'error',
          title: `${foundGenerus.full_name} · Belum Masuk Daftar Acara`,
          detail: 'Generus baru ditambahkan setelah acara dibuka. Minta Admin klik Sinkron Generus.',
          timestamp: nowTime,
        };
        pushRecentScan(fb);
        return fb;
      }
    }

    playFeedbackTone('error');
    const fb: ScanFeedback = {
      kind: 'error',
      title: 'QR Ditolak / Tidak Dikenal',
      detail: 'QR Code tidak terdaftar dalam cakupan wilayah acara ini.',
      timestamp: nowTime,
    };
    pushRecentScan(fb);
    return fb;
  };

  const tier = getTierDisplayMeta(event.level);
  const myKelompokName = profile?.kelompok_id
    ? kelompokMap.get(profile.kelompok_id) ?? 'Kelompok Anda'
    : 'Kelompok Anda';

  return (
    <div className="space-y-5">
      {/* Header Event Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Daftar Acara</span>
            </button>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
              <span className={`font-semibold ${tier.textClass}`}>{tier.shortLabel}</span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <span
                className={`font-semibold ${
                  event.status === 'open'
                    ? 'text-emerald-800 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {event.status === 'open' ? 'Berlangsung' : 'Ditutup'}
              </span>
              {isReadOnly && (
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
            <h2 className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl break-words">
              {event.title}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
              <span className="tabular-nums font-medium text-slate-800 dark:text-slate-200">
                {formatEventDateID(event.event_date)}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <span>{getEventScopeLabel(event, desaMap, kelompokMap)}</span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <span>{formatTargetClassesLabel(eventClasses)}</span>
            </div>
            {event.status === 'closed' && event.closed_by_name && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Ditutup oleh {event.closed_by_name}
                {event.closed_at ? ` pada ${new Date(event.closed_at).toLocaleString('id-ID')}` : ''}
              </p>
            )}
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center lg:shrink-0">
            <button
              type="button"
              onClick={() => void loadDetailData()}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer ${
                profile?.role === 'pamong' ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Segarkan</span>
            </button>

            {profile && profile.role !== 'pamong' && (
              <button
                type="button"
                disabled={loading || exportingPdf}
                onClick={async () => {
                  setExportingPdf(true);
                  try {
                    await exportEventPDF({
                      event,
                      attendances,
                      logs,
                      desas,
                      kelompoks,
                      viewerLabel: `${profile.full_name} (${ROLE_LABELS[profile.role]})`,
                      restrictToKelompokId:
                        profile.role === 'admin_kelompok' ? profile.kelompok_id : undefined,
                    });
                  } finally {
                    setExportingPdf(false);
                  }
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{exportingPdf ? 'Membuat PDF...' : 'Ekspor PDF'}</span>
              </button>
            )}

            {isOwnerOrSuper && event.status === 'open' && (
              <>
                <button
                  type="button"
                  onClick={handleSyncNewGenerus}
                  disabled={syncingNewGenerus}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{syncingNewGenerus ? 'Menyinkronkan...' : 'Sinkron Generus'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClose(true);
                    setConfirmDelete(false);
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Tutup Acara</span>
                </button>
              </>
            )}

            {isOwnerOrSuper && (
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete((prev) => !prev);
                  setConfirmClose(false);
                }}
                className="col-span-2 sm:col-span-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Hapus</span>
              </button>
            )}
          </div>
        </div>

        {/* Scoped Read-Only Contextual Notice */}
        {isReadOnly && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/50 px-3.5 py-2.5 text-xs text-emerald-950 dark:text-emerald-200">
            <Info
              className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5"
              aria-hidden="true"
            />
            <span>
              {profile?.role === 'admin_kelompok' && event.level !== 'kelompok' ? (
                <>
                  Mode Pantauan Kelompok — Daftar hadir &amp; ekspor PDF pada acara ini otomatis
                  disaring khusus untuk anggota <strong>Kelompok {myKelompokName}</strong>.
                </>
              ) : (
                <>
                  Mode Pantauan Wilayah (Baca Saja) — Acara ini dikelola oleh penyelenggara tingkat
                  terkait. Anda dapat memantau statistik, daftar hadir, dan mengekspor rekap PDF.
                </>
              )}
            </span>
          </div>
        )}

        {/* Inline Close Event Confirmation */}
        {confirmClose && (
          <div className="mt-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 p-4">
            <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
              Konfirmasi Penutupan Acara
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-900 dark:text-amber-300">
              Sebanyak <strong className="tabular-nums">{counts.belum_hadir}</strong> peserta yang
              masih berstatus <strong>Belum Hadir</strong> akan otomatis diubah menjadi{' '}
              <strong>Alfa</strong> dan dicatat ke Audit Log. Status masih dapat dikoreksi oleh
              Admin penyelenggara jika ada kesalahan input.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCloseEvent}
                disabled={closingEvent}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-60 cursor-pointer"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>{closingEvent ? 'Menutup Acara...' : 'Ya, Tutup Acara Sekarang'}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                disabled={closingEvent}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {/* Inline Delete Event Confirmation */}
        {confirmDelete && (
          <div className="mt-4 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/60 p-4">
            <p className="text-sm font-semibold text-red-950 dark:text-red-200">
              Hapus Permanen Acara Ini?
            </p>
            <p className="mt-1 text-xs leading-relaxed text-red-900 dark:text-red-300">
              Seluruh data kehadiran dan audit log untuk <strong>{event.title}</strong> akan dihapus
              permanen untuk menjaga ruang penyimpanan database. Pastikan Anda sudah mengklik{' '}
              <strong>Ekspor PDF</strong> jika arsip acara ini masih dibutuhkan.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDeleteEvent}
                disabled={deletingEvent}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{deletingEvent ? 'Menghapus...' : 'Ya, Hapus Acara Permanen'}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deletingEvent}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {/* Live Counters */}
        <div
          className={`mt-5 grid gap-3 border-t border-slate-100 dark:border-slate-800 pt-4 sm:gap-4 sm:pt-5 ${
            showBelumHadir ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          <div className={showBelumHadir ? 'col-span-2 sm:col-span-1' : ''}>
            <p className="text-xs text-slate-500 dark:text-slate-400">Target</p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {counts.total}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Hadir</p>
            <p className="mt-0.5 text-xl font-bold text-emerald-800 dark:text-emerald-400 tabular-nums">
              {counts.hadir}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Izin</p>
            <p className="mt-0.5 text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
              {counts.izin}
            </p>
          </div>
          {showBelumHadir && (
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Belum Hadir</p>
              <p className="mt-0.5 text-xl font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                {counts.belum_hadir}
              </p>
            </div>
          )}
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Alfa</p>
            <p className="mt-0.5 text-xl font-bold text-red-700 dark:text-red-400 tabular-nums">
              {counts.alfa}
            </p>
          </div>
        </div>

        {/* Collapsible Gender & Per-Class Breakdown */}
        {!loading && attendances.length > 0 && (
          <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-2">
            <button
              type="button"
              onClick={() => setShowBreakdown((prev) => !prev)}
              aria-expanded={showBreakdown}
              aria-controls="event-class-gender-breakdown"
              className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors duration-150 cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Rincian per Kelas &amp; Gender
                  </span>
                  {regionScopeLabel && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        /
                      </span>
                      <span className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
                        {regionScopeLabel}
                      </span>
                    </>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="font-medium text-emerald-800 dark:text-emerald-400">
                    Putra {genderAndClassBreakdown.putraTotal}
                  </span>{' '}
                  ({genderAndClassBreakdown.putraHadir} hadir)
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium text-amber-700 dark:text-amber-400">
                    Putri {genderAndClassBreakdown.putriTotal}
                  </span>{' '}
                  ({genderAndClassBreakdown.putriHadir} hadir)
                </p>
              </div>

              <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <span>{showBreakdown ? 'Tutup' : 'Lihat Detail'}</span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-500 dark:text-slate-400 transition-transform duration-150 ${
                    showBreakdown ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>

            {showBreakdown && (
              <div
                id="event-class-gender-breakdown"
                className="mt-2 border-t border-slate-100 dark:border-slate-800 pt-3"
              >
                {regionScopeLabel && (
                  <p className="mb-3 px-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Menampilkan wilayah{' '}
                    <strong className="text-slate-700 dark:text-slate-200">{regionScopeLabel}</strong>:{' '}
                    {genderAndClassBreakdown.total} peserta ({genderAndClassBreakdown.hadir} hadir)
                  </p>
                )}

                {/* Mobile Breakdown List (No horizontal scroll) */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                  {genderAndClassBreakdown.classRows.map((row) => (
                    <div key={row.classLevel} className="px-2 py-3 space-y-2 tabular-nums">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {row.label}
                      </p>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Total Peserta
                          </p>
                          <p className="mt-0.5 font-bold text-slate-900 dark:text-slate-100">
                            {row.total}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({row.putraTotal} Putra, {row.putriTotal} Putri)
                            </span>
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Sudah Hadir
                          </p>
                          <p className="mt-0.5 font-bold text-emerald-800 dark:text-emerald-400">
                            {row.hadir}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({row.putraHadir} Putra, {row.putriHadir} Putri)
                            </span>
                          </p>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          Izin: {row.izin}
                        </span>
                        {showBelumHadir && (
                          <>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span>Belum hadir: {row.belum_hadir}</span>
                          </>
                        )}
                        {(!showBelumHadir || row.alfa > 0) && (
                          <>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-medium text-red-700 dark:text-red-400">
                              Alfa: {row.alfa}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  ))}

                  {genderAndClassBreakdown.classRows.length > 1 && (
                    <div className="px-2 pt-3 pb-1 space-y-2 tabular-nums">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Total Semua Kelas
                      </p>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Total Peserta
                          </p>
                          <p className="mt-0.5 font-bold text-slate-900 dark:text-slate-100">
                            {genderAndClassBreakdown.total}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({genderAndClassBreakdown.putraTotal} Putra,{' '}
                              {genderAndClassBreakdown.putriTotal} Putri)
                            </span>
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Sudah Hadir
                          </p>
                          <p className="mt-0.5 font-bold text-emerald-800 dark:text-emerald-400">
                            {genderAndClassBreakdown.hadir}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({genderAndClassBreakdown.putraHadir} Putra,{' '}
                              {genderAndClassBreakdown.putriHadir} Putri)
                            </span>
                          </p>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          Izin: {genderAndClassBreakdown.izin}
                        </span>
                        {showBelumHadir && (
                          <>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span>Belum hadir: {genderAndClassBreakdown.belum_hadir}</span>
                          </>
                        )}
                        {(!showBelumHadir || genderAndClassBreakdown.alfa > 0) && (
                          <>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-medium text-red-700 dark:text-red-400">
                              Alfa: {genderAndClassBreakdown.alfa}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  )}
                </div>

                {/* Desktop Breakdown Table (4 clean columns, zero clutter) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2 pl-2 pr-4 font-medium">Jenjang Kelas</th>
                        <th className="px-4 py-2 font-medium">Total Peserta</th>
                        <th className="px-4 py-2 font-medium">Sudah Hadir</th>
                        <th className="py-2 pl-4 pr-2 font-medium">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {genderAndClassBreakdown.classRows.map((row) => (
                        <tr
                          key={row.classLevel}
                          className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-2.5 pl-2 pr-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {row.label}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {row.total}
                            </span>
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              ({row.putraTotal} Putra, {row.putriTotal} Putri)
                            </span>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-bold text-emerald-800 dark:text-emerald-400">
                              {row.hadir}
                            </span>
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              ({row.putraHadir} Putra, {row.putriHadir} Putri)
                            </span>
                          </td>
                          <td className="py-2.5 pl-4 pr-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              Izin {row.izin}
                            </span>
                            {showBelumHadir && (
                              <>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                <span>Belum hadir {row.belum_hadir}</span>
                              </>
                            )}
                            {(!showBelumHadir || row.alfa > 0) && (
                              <>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                <span className="font-medium text-red-700 dark:text-red-400">
                                  Alfa {row.alfa}
                                </span>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {genderAndClassBreakdown.classRows.length > 1 && (
                      <tfoot>
                        <tr className="border-t border-slate-200 dark:border-slate-700 tabular-nums">
                          <td className="py-2.5 pl-2 pr-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            Total
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {genderAndClassBreakdown.total}
                            </span>
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              ({genderAndClassBreakdown.putraTotal} Putra,{' '}
                              {genderAndClassBreakdown.putriTotal} Putri)
                            </span>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-bold text-emerald-800 dark:text-emerald-400">
                              {genderAndClassBreakdown.hadir}
                            </span>
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              ({genderAndClassBreakdown.putraHadir} Putra,{' '}
                              {genderAndClassBreakdown.putriHadir} Putri)
                            </span>
                          </td>
                          <td className="py-2.5 pl-4 pr-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              Izin {genderAndClassBreakdown.izin}
                            </span>
                            {showBelumHadir && (
                              <>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                <span>Belum hadir {genderAndClassBreakdown.belum_hadir}</span>
                              </>
                            )}
                            {(!showBelumHadir || genderAndClassBreakdown.alfa > 0) && (
                              <>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                <span className="font-medium text-red-700 dark:text-red-400">
                                  Alfa {genderAndClassBreakdown.alfa}
                                </span>
                              </>
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            )}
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

        {canSwitchToPamongForEvent && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-emerald-950 dark:text-emerald-100">
              <p className="font-semibold">Tugas Tambahan Pamong Tersedia</p>
              <p className="mt-0.5 text-emerald-900 dark:text-emerald-300">
                Saat ini Anda membuka acara ini sebagai{' '}
                <strong>{rawProfile ? ROLE_LABELS[rawProfile.role] : 'Admin'}</strong> (Pantauan).
                Beralih ke Mode Pamong{' '}
                {rawProfile?.extra_pamong_scope === 'daerah' ? 'Daerah' : 'Desa'} untuk melakukan
                Scan QR.
              </p>
            </div>
            <button
              type="button"
              disabled={switchingRole}
              onClick={async () => {
                await switchRoleMode('pamong');
                setActiveTab('scanner');
              }}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
            >
              <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{switchingRole ? 'Berpindah...' : 'Beralih ke Mode Pamong & Scan'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Mode Switcher */}
      <div
        className={`grid w-full gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 sm:inline-flex sm:w-auto ${
          canScanQR ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        <button
          type="button"
          onClick={() => setActiveTab('monitor')}
          className={`inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-md px-2.5 sm:px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'monitor'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sm:hidden truncate">Daftar Hadir</span>
          <span className="hidden sm:inline">Monitor &amp; Daftar Hadir</span>
        </button>

        {canScanQR && (
          <button
            type="button"
            onClick={() => setActiveTab('scanner')}
            className={`inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-md px-2.5 sm:px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'scanner'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden truncate">Scan QR</span>
            <span className="hidden sm:inline">Scan QR (HP 1)</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-md px-2.5 sm:px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'logs'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <History className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="tabular-nums truncate">Audit Log ({logs.length})</span>
        </button>
      </div>

      {/* Tab 1: Monitor & Daftar Hadir */}
      {activeTab === 'monitor' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5">
            <div
              className={
                showBelumHadir
                  ? 'flex w-full items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto sm:inline-flex sm:w-auto'
                  : 'grid w-full grid-cols-4 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 sm:inline-flex sm:w-auto'
              }
            >
              {statusFilterOptions.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[36px] rounded-md px-2.5 sm:px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {st === 'all' ? 'Semua' : ATTENDANCE_STATUS_LABELS[st]}
                </button>
              ))}
            </div>

            <div
              className={
                hasRegionFilters
                  ? 'grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center'
                  : 'flex items-center gap-2 sm:flex-wrap'
              }
            >
              <div
                className={
                  hasRegionFilters
                    ? 'relative col-span-2 sm:w-56'
                    : 'relative flex-1 min-w-0 sm:flex-none sm:w-56'
                }
              >
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama generus..."
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <SelectField
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value as 'all' | GenerusClass)}
                aria-label="Filter kelas"
                wrapperClassName={hasRegionFilters ? '' : 'w-[140px] shrink-0 sm:w-auto'}
                className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Semua Kelas</option>
                {eventClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {CLASS_LABELS[cls]}
                  </option>
                ))}
              </SelectField>

              {availableDesasInEvent.length > 1 && (
                <SelectField
                  value={desaFilter}
                  onChange={(e) => {
                    setDesaFilter(e.target.value);
                    setKelompokFilter('all');
                  }}
                  aria-label="Filter desa"
                  className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">Semua Desa</option>
                  {availableDesasInEvent.map((d) => (
                    <option key={d.id} value={d.id}>
                      Desa {d.name}
                    </option>
                  ))}
                </SelectField>
              )}

              {availableKelompoksInEvent.length > 1 && (
                <SelectField
                  value={kelompokFilter}
                  onChange={(e) => setKelompokFilter(e.target.value)}
                  aria-label="Filter kelompok"
                  wrapperClassName={
                    availableDesasInEvent.length > 1 ? 'col-span-2 sm:col-span-1' : ''
                  }
                  className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">Semua Kelompok</option>
                  {availableKelompoksInEvent.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </SelectField>
              )}
            </div>
          </div>

          {loading ? (
            <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
              Memuat daftar peserta acara...
            </div>
          ) : filteredAttendances.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Tidak ada peserta yang sesuai dengan filter.
            </div>
          ) : (
            <>
              {/* Mobile Attendee Cards */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                {displayedAttendances.map((row, idx) => {
                  const statusColor =
                    row.status === 'hadir'
                      ? 'text-emerald-800 dark:text-emerald-400'
                      : row.status === 'izin'
                        ? 'text-amber-700 dark:text-amber-400'
                        : row.status === 'alfa'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-600 dark:text-slate-400';

                  return (
                    <div key={row.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                            <span className="mr-1.5 text-xs font-normal text-slate-400 dark:text-slate-500 tabular-nums">
                              #{idx + 1}
                            </span>
                            {row.generus?.full_name ?? 'Generus'}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.generus?.gender ?? '-'}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              /
                            </span>
                            <span>
                              {row.generus?.class_level
                                ? CLASS_LABELS[row.generus.class_level]
                                : '-'}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              /
                            </span>
                            <span>
                              {kelompokMap.get(row.kelompok_id) ?? '-'}, Desa{' '}
                              {desaMap.get(row.desa_id) ?? '-'}
                            </span>
                          </div>
                        </div>
                        <span className={`text-xs font-semibold shrink-0 ${statusColor}`}>
                          {ATTENDANCE_STATUS_LABELS[row.status]}
                        </span>
                      </div>

                      {row.updated_by_name && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {row.updated_by_name} ({row.updated_by_role ?? '-'}) ·{' '}
                          {formatTimeShort(row.updated_at)}
                        </p>
                      )}

                      {!isReadOnly && (
                        <div className="pt-1">
                          {event.status === 'open' && canOperate ? (
                            <div
                              className={`grid gap-2 ${
                                row.status === 'hadir' || row.status === 'izin'
                                  ? 'grid-cols-3'
                                  : 'grid-cols-2'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={busyRowId === row.id || row.status === 'hadir'}
                                onClick={() => handleManualMark(row, 'hadir')}
                                className={`inline-flex min-h-[42px] items-center justify-center rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                                  row.status === 'hadir'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-default'
                                    : 'bg-emerald-800 dark:bg-emerald-700 text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-50'
                                }`}
                              >
                                Hadir
                              </button>
                              <button
                                type="button"
                                disabled={busyRowId === row.id || row.status === 'izin'}
                                onClick={() => handleManualMark(row, 'izin')}
                                className={`inline-flex min-h-[42px] items-center justify-center rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                                  row.status === 'izin'
                                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 cursor-default'
                                    : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50'
                                }`}
                              >
                                Izin
                              </button>
                              {(row.status === 'hadir' || row.status === 'izin') && (
                                <button
                                  type="button"
                                  disabled={busyRowId === row.id}
                                  onClick={() => handleManualMark(row, 'belum_hadir')}
                                  title="Kembalikan status ke Belum Hadir"
                                  aria-label={`Batalkan status ${ATTENDANCE_STATUS_LABELS[row.status]} untuk ${row.generus?.full_name ?? 'peserta'}`}
                                  className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-800 px-2 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                >
                                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Batalkan</span>
                                </button>
                              )}
                            </div>
                          ) : event.status === 'closed' && isOwnerOrSuper ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectingRow(row);
                                setCorrectionStatus(row.status === 'alfa' ? 'hadir' : row.status);
                                setCorrectionNote('');
                              }}
                              className="inline-flex w-full min-h-[40px] items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              Koreksi Status
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Attendee Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="w-12 px-4 py-3 text-center">No</th>
                      <th className="px-4 py-3">Nama Generus</th>
                      <th className="w-14 px-3 py-3 text-center">L/P</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Wilayah</th>
                      <th className="px-4 py-3">Status &amp; Pencatat</th>
                      {!isReadOnly && <th className="px-5 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {displayedAttendances.map((row, idx) => {
                      const statusColor =
                        row.status === 'hadir'
                          ? 'text-emerald-800 dark:text-emerald-400'
                          : row.status === 'izin'
                            ? 'text-amber-700 dark:text-amber-400'
                            : row.status === 'alfa'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-slate-600 dark:text-slate-400';

                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-4 py-3 text-center text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                            {row.generus?.full_name ?? 'Generus'}
                          </td>
                          <td className="px-3 py-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                            {row.generus?.gender ?? '-'}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {row.generus?.class_level
                              ? CLASS_LABELS[row.generus.class_level]
                              : '-'}
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-slate-900 dark:text-slate-100">
                              {kelompokMap.get(row.kelompok_id) ?? '-'}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Desa {desaMap.get(row.desa_id) ?? '-'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className={`text-xs font-semibold ${statusColor}`}>
                              {ATTENDANCE_STATUS_LABELS[row.status]}
                            </p>
                            {row.updated_by_name ? (
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                {row.updated_by_name} ({row.updated_by_role ?? '-'}) ·{' '}
                                {formatTimeShort(row.updated_at)}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                                Belum diproses
                              </p>
                            )}
                          </td>
                          {!isReadOnly && (
                            <td className="px-5 py-3 text-right">
                              {event.status === 'open' && canOperate ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyRowId === row.id || row.status === 'hadir'}
                                    onClick={() => handleManualMark(row, 'hadir')}
                                    className={`inline-flex min-h-[38px] items-center rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                      row.status === 'hadir'
                                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-default'
                                        : 'bg-emerald-800 dark:bg-emerald-700 text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-50'
                                    }`}
                                  >
                                    Hadir
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyRowId === row.id || row.status === 'izin'}
                                    onClick={() => handleManualMark(row, 'izin')}
                                    className={`inline-flex min-h-[38px] items-center rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                      row.status === 'izin'
                                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 cursor-default'
                                        : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50'
                                    }`}
                                  >
                                    Izin
                                  </button>
                                  {(row.status === 'hadir' || row.status === 'izin') && (
                                    <button
                                      type="button"
                                      disabled={busyRowId === row.id}
                                      onClick={() => handleManualMark(row, 'belum_hadir')}
                                      title="Kembalikan status ke Belum Hadir"
                                      aria-label={`Batalkan status ${ATTENDANCE_STATUS_LABELS[row.status]} untuk ${row.generus?.full_name ?? 'peserta'}`}
                                      className="inline-flex min-h-[38px] items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Batalkan</span>
                                    </button>
                                  )}
                                </div>
                              ) : event.status === 'closed' && isOwnerOrSuper ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCorrectingRow(row);
                                    setCorrectionStatus(row.status === 'alfa' ? 'hadir' : row.status);
                                    setCorrectionNote('');
                                  }}
                                  className="inline-flex min-h-[38px] items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                                >
                                  Koreksi
                                </button>
                              ) : null}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filteredAttendances.length > visibleParticipantsLimit && (
                <div className="border-t border-slate-100 dark:border-slate-800 p-4 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleParticipantsLimit((prev) => prev + 60)}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Tampilkan Lebih Banyak (sisa{' '}
                    {filteredAttendances.length - visibleParticipantsLimit} peserta)
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Tab 2: Camera QR Scanner (HP 1) */}
      {activeTab === 'scanner' && canScanQR && (
        <QRScannerPanel
          onScanToken={handleScanToken}
          onUndoScan={handleUndoScanFromScanner}
          recentScans={recentScans}
          eventTitle={event.title}
          hadirCount={counts.hadir}
          totalCount={counts.total}
        />
      )}

      {/* Tab 3: Audit Trail Logs */}
      {activeTab === 'logs' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Jejak Audit Perubahan Kehadiran
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mencatat setiap aksi scan, klik manual, penutupan otomatis Alfa, dan koreksi admin.
              </p>
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Cari generus atau petugas..."
                className="w-full sm:w-64 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada aktivitas perubahan status pada acara ini.
            </div>
          ) : (
            <>
              {/* Mobile Audit Cards */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                {displayedLogs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                        {log.generus_name}
                      </p>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {formatTimeShort(log.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      <span className="text-slate-500 dark:text-slate-400">
                        {ATTENDANCE_STATUS_LABELS[log.previous_status]}
                      </span>{' '}
                      →{' '}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {ATTENDANCE_STATUS_LABELS[log.new_status]}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {log.actor_name} ({log.actor_role}) ·{' '}
                      {ACTION_TYPE_LABELS[log.action_type] ?? log.action_type}
                    </p>
                    {log.note && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Catatan: {log.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Audit Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Waktu</th>
                      <th className="px-5 py-3">Generus</th>
                      <th className="px-5 py-3">Perubahan Status</th>
                      <th className="px-5 py-3">Pelaku &amp; Metode</th>
                      <th className="px-5 py-3">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {displayedLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          {formatTimeShort(log.created_at)}
                        </td>
                        <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                          {log.generus_name}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span className="text-slate-500 dark:text-slate-400">
                            {ATTENDANCE_STATUS_LABELS[log.previous_status]}
                          </span>
                          <span className="mx-1.5 text-slate-400 dark:text-slate-500">→</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {ATTENDANCE_STATUS_LABELS[log.new_status]}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {log.actor_name}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({log.actor_role})
                            </span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {ACTION_TYPE_LABELS[log.action_type] ?? log.action_type}
                          </p>
                        </td>
                        <td className="px-5 py-3 text-slate-600 dark:text-slate-400">
                          {log.note ?? '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredLogs.length > visibleLogsLimit && (
                <div className="border-t border-slate-100 dark:border-slate-800 p-4 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLogsLimit((prev) => prev + 50)}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Tampilkan Lebih Banyak (sisa {filteredLogs.length - visibleLogsLimit} log)
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Post-Close Correction Modal */}
      {correctingRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setCorrectingRow(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Koreksi Status Kehadiran
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {correctingRow.generus?.full_name ?? 'Generus'} · Status saat ini:{' '}
                  <strong>{ATTENDANCE_STATUS_LABELS[correctingRow.status]}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCorrectingRow(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCorrection} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="corr-status"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Status Baru
                </label>
                <SelectField
                  id="corr-status"
                  value={correctionStatus}
                  onChange={(e) => setCorrectionStatus(e.target.value as AttendanceStatus)}
                  wrapperClassName="mt-1"
                  className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                >
                  <option value="hadir">Hadir</option>
                  <option value="izin">Izin</option>
                  <option value="alfa">Alfa</option>
                </SelectField>
              </div>

              <div>
                <label
                  htmlFor="corr-note"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Alasan Koreksi (Tercatat di Audit Log)
                </label>
                <input
                  id="corr-note"
                  type="text"
                  value={correctionNote}
                  onChange={(e) => setCorrectionNote(e.target.value)}
                  placeholder="Contoh: Salah input / peserta datang terlambat"
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrectingRow(null)}
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyRowId === correctingRow.id}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>{busyRowId === correctingRow.id ? 'Menyimpan...' : 'Simpan Koreksi'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
