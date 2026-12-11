import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Download,
  Edit2,
  FileSpreadsheet,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {useRegisterPageAction} from '../context/PageActionContext';
import {useToast} from '../context/ToastContext';
import {
  deleteByIdsInChunks,
  fetchAllRows,
  insertInChunks,
  supabase,
  updateByIdsInChunks,
} from '../lib/supabase';
import {
  ALL_GENERUS_CLASSES,
  CLASS_LABELS,
  type Desa,
  type Generus,
  type GenerusClass,
  type Kelompok,
} from '../types/database';
import {
  buildGenerusUniqueKey,
  downloadGenerusExcelTemplate,
  parseAndValidateGenerusExcel,
  type ImportValidationResult,
} from '../utils/excelGenerus';
import {downloadBulkQRZip, type QRCardPayload} from '../utils/qrCard';
import {BulkQRPrintModal, QRCardModal} from './QRCardModal';
import {SelectField} from './SelectField';

export const GenerusManager: React.FC = () => {
  const {profile} = useAuth();
  const {showToast} = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [addTriggerEl, setAddTriggerEl] = useState<HTMLButtonElement | null>(null);

  const [generusList, setGenerusList] = useState<Generus[]>([]);
  const [desas, setDesas] = useState<Desa[]>([]);
  const [kelompoks, setKelompoks] = useState<Kelompok[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [filterDesaId, setFilterDesaId] = useState<string>('all');
  const [filterKelompokId, setFilterKelompokId] = useState<string>('all');
  const [filterGender, setFilterGender] = useState<'all' | 'L' | 'P'>('all');
  const [filterClass, setFilterClass] = useState<'all' | GenerusClass>('all');

  // Add / Edit Form
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<Generus | null>(null);
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<'L' | 'P'>('L');
  const [classLevel, setClassLevel] = useState<GenerusClass>('muda_mudi');
  const [formDesaId, setFormDesaId] = useState('');
  const [formKelompokId, setFormKelompokId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedMobileId, setExpandedMobileId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(50);

  // Bulk Class & Delete Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTargetClass, setBulkTargetClass] = useState<GenerusClass>('remaja');
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Manual Duplicate Warning
  const [manualDuplicateWarning, setManualDuplicateWarning] = useState<string | null>(null);

  // Excel Import Modal / Page
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importModalError, setImportModalError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportValidationResult | null>(null);
  const [includeImportDuplicates, setIncludeImportDuplicates] = useState(false);
  const [importing, setImporting] = useState(false);

  // QR Modals & Bulk ZIP
  const [activeQRCard, setActiveQRCard] = useState<QRCardPayload | null>(null);
  const [bulkPrintItems, setBulkPrintItems] = useState<QRCardPayload[]>([]);
  const [zipProgress, setZipProgress] = useState<{current: number; total: number} | null>(null);

  const isTopAdmin = profile?.role === 'super_admin' || profile?.role === 'admin_daerah';
  const isDesaAdmin = profile?.role === 'admin_desa';
  const isKelompokAdmin = profile?.role === 'admin_kelompok';

  const loadData = useCallback(async (silent = false) => {
    if (!supabase || !profile) return;
    if (!silent) {
      setLoading(true);
    }
    setError(null);

    const client = supabase;
    const [genRes, desaRes, kelRes] = await Promise.all([
      fetchAllRows<Generus>((from, to) =>
        client
          .from('generus')
          .select('*')
          .order('full_name')
          .order('id', {ascending: true})
          .range(from, to),
      ),
      client.from('desas').select('*').order('name'),
      client.from('kelompoks').select('*').order('name'),
    ]);

    if (genRes.error || desaRes.error || kelRes.error) {
      setError(
        genRes.error?.message ??
          desaRes.error?.message ??
          kelRes.error?.message ??
          'Gagal memuat data generus.',
      );
      setLoading(false);
      return;
    }

    const loadedDesas = (desaRes.data ?? []) as Desa[];
    const loadedKelompoks = (kelRes.data ?? []) as Kelompok[];
    setGenerusList(
      ((genRes.data ?? []) as Generus[]).map((g) => ({
        ...g,
        class_level: g.class_level ?? 'muda_mudi',
      })),
    );
    setDesas(loadedDesas);
    setKelompoks(loadedKelompoks);

    if (isKelompokAdmin && profile.desa_id && profile.kelompok_id) {
      setFilterDesaId(profile.desa_id);
      setFilterKelompokId(profile.kelompok_id);
      setFormDesaId(profile.desa_id);
      setFormKelompokId(profile.kelompok_id);
    } else if (isDesaAdmin && profile.desa_id) {
      setFilterDesaId(profile.desa_id);
      setFormDesaId(profile.desa_id);
      const firstKel = loadedKelompoks.find((k) => k.desa_id === profile.desa_id);
      if (firstKel) setFormKelompokId((prev) => prev || firstKel.id);
    } else if (loadedDesas.length > 0) {
      setFormDesaId((prev) => prev || loadedDesas[0].id);
    }

    setLoading(false);
  }, [profile, isDesaAdmin, isKelompokAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const desaMap = useMemo(() => new Map(desas.map((d) => [d.id, d.name])), [desas]);
  const kelompokMap = useMemo(() => new Map(kelompoks.map((k) => [k.id, k.name])), [kelompoks]);

  const formKelompokOptions = useMemo(() => {
    return kelompoks.filter((k) => k.desa_id === formDesaId);
  }, [kelompoks, formDesaId]);

  useEffect(() => {
    if (!isKelompokAdmin && formDesaId) {
      const stillValid = formKelompokOptions.some((k) => k.id === formKelompokId);
      if (!stillValid) {
        setFormKelompokId(formKelompokOptions[0]?.id ?? '');
      }
    }
  }, [formDesaId, formKelompokOptions, formKelompokId, isKelompokAdmin]);

  const filterKelompokOptions = useMemo(() => {
    if (filterDesaId === 'all') return kelompoks;
    return kelompoks.filter((k) => k.desa_id === filterDesaId);
  }, [kelompoks, filterDesaId]);

  const filteredGenerus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return generusList.filter((item) => {
      if (filterDesaId !== 'all' && item.desa_id !== filterDesaId) return false;
      if (filterKelompokId !== 'all' && item.kelompok_id !== filterKelompokId) return false;
      if (filterGender !== 'all' && item.gender !== filterGender) return false;
      if (filterClass !== 'all' && item.class_level !== filterClass) return false;
      if (!q) return true;
      return (
        item.full_name.toLowerCase().includes(q) ||
        item.qr_token.toLowerCase().includes(q)
      );
    });
  }, [generusList, filterDesaId, filterKelompokId, filterGender, filterClass, search]);

  useEffect(() => {
    setVisibleLimit(50);
  }, [filterDesaId, filterKelompokId, filterGender, filterClass, search]);

  const displayedGenerus = useMemo(
    () => filteredGenerus.slice(0, visibleLimit),
    [filteredGenerus, visibleLimit],
  );

  const stats = useMemo(() => {
    let putra = 0;
    let putri = 0;
    let praRemajaPutra = 0;
    let praRemajaPutri = 0;
    let remajaPutra = 0;
    let remajaPutri = 0;
    let mudaMudiPutra = 0;
    let mudaMudiPutri = 0;
    for (const item of filteredGenerus) {
      const isL = item.gender === 'L';
      if (isL) putra += 1;
      else putri += 1;
      if (item.class_level === 'pra_remaja') {
        if (isL) praRemajaPutra += 1;
        else praRemajaPutri += 1;
      } else if (item.class_level === 'remaja') {
        if (isL) remajaPutra += 1;
        else remajaPutri += 1;
      } else {
        if (isL) mudaMudiPutra += 1;
        else mudaMudiPutri += 1;
      }
    }
    return {
      total: filteredGenerus.length,
      putra,
      putri,
      praRemajaPutra,
      praRemajaPutri,
      remajaPutra,
      remajaPutri,
      mudaMudiPutra,
      mudaMudiPutri,
    };
  }, [filteredGenerus]);

  const allFilteredSelected =
    filteredGenerus.length > 0 && filteredGenerus.every((item) => selectedIds.has(item.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredGenerus.forEach((item) => next.delete(item.id));
      } else {
        filteredGenerus.forEach((item) => next.add(item.id));
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkClassUpdate = async () => {
    if (!supabase || selectedIds.size === 0) return;
    setBulkUpdating(true);
    setError(null);

    const ids = Array.from(selectedIds);
    const {error: updErr} = await updateByIdsInChunks('generus', ids, {
      class_level: bulkTargetClass,
      updated_at: new Date().toISOString(),
    });

    setBulkUpdating(false);
    if (updErr) {
      setError(updErr.message);
      return;
    }

    showToast(`${ids.length} generus berhasil dipindahkan ke kelas ${CLASS_LABELS[bulkTargetClass]}.`);
    setSelectedIds(new Set());
    await loadData(true);
  };

  const handleBulkDelete = async () => {
    if (!supabase || selectedIds.size === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setError(null);

    const ids = Array.from(selectedIds);
    const {error: delErr} = await deleteByIdsInChunks('generus', ids);

    setBulkDeleting(false);
    setConfirmBulkDelete(false);
    if (delErr) {
      setError(delErr.message);
      return;
    }

    setSelectedIds(new Set());
    showToast(`${ids.length} data generus terpilih berhasil dihapus permanen.`);
    await loadData(true);
  };

  const openAddForm = () => {
    setEditingItem(null);
    setFullName('');
    setGender('L');
    setClassLevel(filterClass !== 'all' ? filterClass : 'muda_mudi');
    if (profile?.role === 'admin_kelompok' && profile.desa_id && profile.kelompok_id) {
      setFormDesaId(profile.desa_id);
      setFormKelompokId(profile.kelompok_id);
    } else if (profile?.role === 'admin_desa' && profile.desa_id) {
      setFormDesaId(profile.desa_id);
      const firstKel = kelompoks.find((k) => k.desa_id === profile.desa_id);
      setFormKelompokId(firstKel?.id ?? '');
    } else {
      const targetDesa = filterDesaId !== 'all' ? filterDesaId : desas[0]?.id ?? '';
      setFormDesaId(targetDesa);
      const firstKel = kelompoks.find((k) => k.desa_id === targetDesa);
      setFormKelompokId(filterKelompokId !== 'all' ? filterKelompokId : firstKel?.id ?? '');
    }
    setManualDuplicateWarning(null);
    setShowForm(true);
    setError(null);
  };

  const openEditForm = (item: Generus) => {
    setEditingItem(item);
    setFullName(item.full_name);
    setGender(item.gender);
    setClassLevel(item.class_level ?? 'muda_mudi');
    setFormDesaId(item.desa_id);
    setFormKelompokId(item.kelompok_id);
    setManualDuplicateWarning(null);
    setShowForm(true);
    setError(null);
  };

  const saveGenerusRecord = async (forceDuplicate = false) => {
    if (!supabase || !profile) return;
    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      setError('Nama lengkap minimal 2 huruf.');
      return;
    }

    const targetDesa = isKelompokAdmin || isDesaAdmin ? profile.desa_id! : formDesaId;
    const targetKelompok = isKelompokAdmin ? profile.kelompok_id! : formKelompokId;

    if (!targetDesa || !targetKelompok) {
      setError('Pastikan Desa dan Kelompok sudah dipilih.');
      return;
    }

    if (!editingItem && !forceDuplicate) {
      const candidateKey = buildGenerusUniqueKey(cleanName, gender, targetKelompok);
      const alreadyExists = generusList.some(
        (g) => buildGenerusUniqueKey(g.full_name, g.gender, g.kelompok_id) === candidateKey,
      );
      if (alreadyExists) {
        setManualDuplicateWarning(
          `Sudah ada generus bernama "${cleanName}" (${gender}) di kelompok ini. Jika ini benar-benar orang berbeda, disarankan tambahkan pembeda di nama (misal nama orang tua/angka) atau klik "Tetap Tambahkan".`,
        );
        return;
      }
    }

    setManualDuplicateWarning(null);
    setSubmitting(true);
    setError(null);

    if (editingItem) {
      const {error: updateErr} = await supabase
        .from('generus')
        .update({
          full_name: cleanName,
          gender,
          class_level: classLevel,
          desa_id: targetDesa,
          kelompok_id: targetKelompok,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingItem.id);

      setSubmitting(false);
      if (updateErr) {
        setError(updateErr.message);
        return;
      }
      showToast(`Data ${cleanName} berhasil diperbarui.`);
      setShowForm(false);
      setEditingItem(null);
      await loadData(true);
      return;
    }

    const {error: insertErr} = await supabase.from('generus').insert({
      full_name: cleanName,
      gender,
      class_level: classLevel,
      desa_id: targetDesa,
      kelompok_id: targetKelompok,
      created_by: profile.id,
    });

    setSubmitting(false);
    if (insertErr) {
      setError(insertErr.message);
      return;
    }

    showToast(`Generus ${cleanName} berhasil ditambahkan beserta QR Code uniknya.`);
    setShowForm(false);
    await loadData(true);
  };

  const handleSaveGenerus = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveGenerusRecord(false);
  };

  const handleToggleActive = async (item: Generus) => {
    if (!supabase) return;
    setError(null);
    const {error: updateErr} = await supabase
      .from('generus')
      .update({
        is_active: !item.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id);

    if (updateErr) {
      setError(updateErr.message);
      return;
    }
    showToast(
      `Status ${item.full_name} berhasil ${item.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`,
    );
    await loadData(true);
  };

  const handleDelete = async (id: string) => {
    if (!supabase) return;
    setError(null);
    const {error: delErr} = await supabase.from('generus').delete().eq('id', id);
    if (delErr) {
      setError(delErr.message);
      setConfirmDeleteId(null);
      return;
    }
    setConfirmDeleteId(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    showToast('Data generus berhasil dihapus.');
    await loadData(true);
  };

  const openImportModal = () => {
    setImportModalError(null);
    setError(null);
    setShowImportModal(true);
  };

  const closeImportModal = () => {
    if (importing) return;
    setShowImportModal(false);
    setImportModalError(null);
    setImportPreview(null);
    setImportFileName(null);
    setIncludeImportDuplicates(false);
    setIsDragOver(false);
  };

  const handleDownloadTemplate = async () => {
    if (!profile) return;
    setImportModalError(null);
    try {
      await downloadGenerusExcelTemplate(desas, kelompoks, profile);
    } catch (err) {
      setImportModalError(err instanceof Error ? err.message : 'Gagal membuat template Excel.');
    }
  };

  const processExcelFile = async (file: File) => {
    if (!profile) return;
    setImportModalError(null);
    setError(null);
    setIncludeImportDuplicates(false);
    setImportFileName(file.name);
    try {
      const result = await parseAndValidateGenerusExcel(
        file,
        desas,
        kelompoks,
        profile,
        generusList,
      );
      setImportPreview(result);
    } catch (err) {
      setImportPreview(null);
      setImportModalError(err instanceof Error ? err.message : 'Gagal membaca file Excel.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processExcelFile(file);
  };

  const handleConfirmImport = async () => {
    if (!supabase || !profile || !importPreview || importing) {
      return;
    }

    const candidateRows = includeImportDuplicates
      ? [...importPreview.validRows, ...importPreview.duplicates.map((d) => d.row)]
      : importPreview.validRows;

    if (candidateRows.length === 0) return;

    setImporting(true);
    setImportModalError(null);

    let rowsToInsert = candidateRows;
    const client = supabase;
    if (!includeImportDuplicates) {
      // Re-check latest database rows (paginated) to guarantee no double insert on concurrent upload
      const {data: latestRows, error: fetchErr} = await fetchAllRows<
        Pick<Generus, 'full_name' | 'gender' | 'kelompok_id'>
      >((from, to) =>
        client
          .from('generus')
          .select('full_name, gender, kelompok_id')
          .order('id', {ascending: true})
          .range(from, to),
      );

      if (fetchErr) {
        setImporting(false);
        setImportModalError(fetchErr.message);
        return;
      }

      const latestKeys = new Set(
        latestRows.map((g) => buildGenerusUniqueKey(g.full_name, g.gender, g.kelompok_id)),
      );

      rowsToInsert = importPreview.validRows.filter(
        (r) => !latestKeys.has(buildGenerusUniqueKey(r.fullName, r.gender, r.kelompokId)),
      );
    }

    if (rowsToInsert.length === 0) {
      setImporting(false);
      setShowImportModal(false);
      setImportPreview(null);
      setImportFileName(null);
      setIncludeImportDuplicates(false);
      showToast('Semua baris pada file Excel tersebut sudah terdaftar di database. Tidak ada data ganda yang ditambahkan.', 'info');
      await loadData(true);
      return;
    }

    const payload = rowsToInsert.map((r) => ({
      full_name: r.fullName,
      gender: r.gender,
      class_level: r.classLevel,
      desa_id: r.desaId,
      kelompok_id: r.kelompokId,
      created_by: profile.id,
    }));

    const {error: insertErr} = await insertInChunks('generus', payload);
    setImporting(false);

    if (insertErr) {
      setImportModalError(insertErr.message);
      return;
    }

    const skippedCount = includeImportDuplicates
      ? 0
      : importPreview.duplicates.length + (importPreview.validRows.length - rowsToInsert.length);
    setShowImportModal(false);
    setImportPreview(null);
    setImportFileName(null);
    setIncludeImportDuplicates(false);
    showToast(
      skippedCount > 0
        ? `${payload.length} generus baru berhasil diimport (${skippedCount} data duplikat dilewati otomatis).`
        : `${payload.length} data generus berhasil diimport dan dibuatkan QR Code otomatis.`,
    );
    await loadData(true);
  };

  const toQRPayload = (item: Generus): QRCardPayload => ({
    fullName: item.full_name,
    gender: item.gender,
    classLevel: item.class_level ?? 'muda_mudi',
    desaName: desaMap.get(item.desa_id) ?? '-',
    kelompokName: kelompokMap.get(item.kelompok_id) ?? '-',
    qrToken: item.qr_token,
  });

  const handleDownloadBulkZip = async () => {
    if (filteredGenerus.length === 0 || zipProgress) return;
    setError(null);
    try {
      const payloads = filteredGenerus.map(toQRPayload);
      await downloadBulkQRZip(payloads, (current, total) => {
        setZipProgress({current, total});
      });
      showToast(`${payloads.length} kartu QR berhasil dikemas ke dalam file ZIP.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file ZIP kartu QR.');
    } finally {
      setZipProgress(null);
    }
  };

  useRegisterPageAction(
    profile && profile.role !== 'pamong' && !showForm && !showImportModal
      ? {
          label: 'Tambah Generus',
          shortLabel: 'Generus',
          onClick: openAddForm,
        }
      : null,
    addTriggerEl,
  );

  if (!profile || profile.role === 'pamong') {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Header & Action Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <Users className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Data Generus &amp; Kartu QR Presensi
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              1 QR Code permanen lintas tingkat Kelompok, Desa, &amp; Daerah.
            </p>
          </div>

          <button
            ref={setAddTriggerEl}
            type="button"
            onClick={openAddForm}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tambah Generus</span>
          </button>
        </div>

        {/* Secondary Tools Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>Import Excel</span>
          </button>

          {filteredGenerus.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleDownloadBulkZip}
                disabled={!!zipProgress}
                className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {zipProgress
                    ? `ZIP ${zipProgress.current}/${zipProgress.total}...`
                    : `Unduh ZIP QR (${filteredGenerus.length})`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setBulkPrintItems(filteredGenerus.map(toQRPayload))}
                className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
              >
                <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Cetak A4 ({filteredGenerus.length})</span>
              </button>
            </>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Live Summary Stats */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Tampil</p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">{stats.total}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Putra (L)</p>
            <p className="mt-0.5 text-xl font-bold text-emerald-800 dark:text-emerald-400 tabular-nums">{stats.putra}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Putri (P)</p>
            <p className="mt-0.5 text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">{stats.putri}</p>
          </div>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-3.5 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Jenjang Kelas</th>
                <th className="px-2 sm:px-3 py-2 text-center font-medium">Putra (L)</th>
                <th className="px-2 sm:px-3 py-2 text-center font-medium">Putri (P)</th>
                <th className="px-2 sm:px-3 py-2 text-center font-medium">Jumlah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {[
                {
                  label: 'Pra-Remaja',
                  putra: stats.praRemajaPutra,
                  putri: stats.praRemajaPutri,
                  total: stats.praRemajaPutra + stats.praRemajaPutri,
                },
                {
                  label: 'Remaja',
                  putra: stats.remajaPutra,
                  putri: stats.remajaPutri,
                  total: stats.remajaPutra + stats.remajaPutri,
                },
                {
                  label: 'Muda-Mudi',
                  putra: stats.mudaMudiPutra,
                  putri: stats.mudaMudiPutri,
                  total: stats.mudaMudiPutra + stats.mudaMudiPutri,
                },
              ].map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                  <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">{row.label}</td>
                  <td className="px-2 sm:px-3 py-2 text-center font-semibold text-emerald-800 dark:text-emerald-400">
                    {row.putra}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-center font-semibold text-amber-700 dark:text-amber-400">
                    {row.putri}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-center font-bold text-slate-900 dark:text-slate-100">
                    {row.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Filters + Bulk Class Update + Responsive List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Daftar Generus</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Menampilkan {filteredGenerus.length} dari {generusList.length} generus terdaftar
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau ID QR..."
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {isTopAdmin && (
              <SelectField
                value={filterDesaId}
                onChange={(e) => {
                  setFilterDesaId(e.target.value);
                  setFilterKelompokId('all');
                }}
                aria-label="Filter desa"
                className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Semua Desa</option>
                {desas.map((d) => (
                  <option key={d.id} value={d.id}>
                    Desa {d.name}
                  </option>
                ))}
              </SelectField>
            )}

            {!isKelompokAdmin && (
              <SelectField
                value={filterKelompokId}
                onChange={(e) => setFilterKelompokId(e.target.value)}
                aria-label="Filter kelompok"
                className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Semua Kelompok</option>
                {filterKelompokOptions.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </SelectField>
            )}

            <SelectField
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value as 'all' | GenerusClass)}
              aria-label="Filter kelas"
              className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Kelas</option>
              {ALL_GENERUS_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {CLASS_LABELS[cls]}
                </option>
              ))}
            </SelectField>

            <SelectField
              value={filterGender}
              onChange={(e) => setFilterGender(e.target.value as 'all' | 'L' | 'P')}
              aria-label="Filter jenis kelamin"
              className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua (L/P)</option>
              <option value="L">L (Putra)</option>
              <option value="P">P (Putri)</option>
            </SelectField>
          </div>
        </div>

        {/* Bulk Class & Delete Action Bar */}
        {selectedIds.size > 0 && (
          <div className="flex flex-col gap-3 border-b border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-xs font-semibold text-emerald-950 dark:text-emerald-200 tabular-nums">
              {selectedIds.size} generus dipilih
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <SelectField
                value={bulkTargetClass}
                onChange={(e) => setBulkTargetClass(e.target.value as GenerusClass)}
                aria-label="Pilih kelas tujuan"
                className="min-h-[38px] rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 pl-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              >
                {ALL_GENERUS_CLASSES.map((cls) => (
                  <option key={cls} value={cls}>
                    Pindah ke {CLASS_LABELS[cls]}
                  </option>
                ))}
              </SelectField>
              <button
                type="button"
                onClick={handleBulkClassUpdate}
                disabled={bulkUpdating || bulkDeleting}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bulkUpdating ? 'Memproses...' : 'Terapkan'}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(true)}
                disabled={bulkUpdating || bulkDeleting}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800/80 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hapus Terpilih</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Batal Pilih
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Memuat data generus...</div>
        ) : filteredGenerus.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Belum ada data generus yang cocok dengan filter.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tambahkan manual atau gunakan tombol Import Excel di atas.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (Tap row to reveal actions cleanly) */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
              <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <label className="inline-flex min-h-[36px] items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-800 focus:ring-emerald-700"
                  />
                  <span>Pilih Semua ({filteredGenerus.length})</span>
                </label>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">Ketuk baris untuk aksi</span>
              </div>

              {displayedGenerus.map((item, idx) => {
                const isExpanded = expandedMobileId === item.id || confirmDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`transition-colors ${
                      isExpanded ? 'bg-slate-50/70 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start gap-2 px-4 py-3">
                      <div className="flex min-h-[40px] min-w-[32px] items-center justify-center pt-0.5 shrink-0">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleSelectOne(item.id)}
                          aria-label={`Pilih ${item.full_name}`}
                          className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-800 focus:ring-emerald-700 cursor-pointer"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setExpandedMobileId((prev) => (prev === item.id ? null : item.id));
                        }}
                        aria-expanded={isExpanded}
                        className="flex flex-1 min-w-0 items-center justify-between gap-2 py-1 text-left cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              <span className="mr-1.5 text-xs font-normal text-slate-400 dark:text-slate-500 tabular-nums">
                                #{idx + 1}
                              </span>
                              {item.full_name}
                            </p>
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                item.is_active
                                  ? 'text-emerald-800 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {item.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">{item.gender}</span> ·{' '}
                            {CLASS_LABELS[item.class_level]} ·{' '}
                            {kelompokMap.get(item.kelompok_id) ?? '-'}, Desa{' '}
                            {desaMap.get(item.desa_id) ?? '-'}
                          </p>
                        </div>

                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70">
                          <ChevronDown
                            className={`h-4 w-4 text-slate-500 dark:text-slate-400 transition-transform duration-150 ${
                              isExpanded ? 'rotate-180 text-emerald-800 dark:text-emerald-400' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-3.5 pl-12 space-y-2.5">
                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2">
                            <span className="text-xs font-medium text-red-800 dark:text-red-300">
                              Hapus generus ini?
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                className="min-h-[38px] rounded-md bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[38px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveQRCard(toQRPayload(item))}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                            >
                              <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Kartu QR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(item)}
                              className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              {item.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="w-10 px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        aria-label="Pilih semua generus"
                        className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-800 focus:ring-emerald-700 cursor-pointer"
                      />
                    </th>
                    <th className="w-12 px-2 py-3 text-center">No</th>
                    <th className="px-4 py-3">Nama Generus</th>
                    <th className="w-14 px-3 py-3 text-center">L/P</th>
                    <th className="px-4 py-3">Kelas</th>
                    <th className="px-4 py-3">Wilayah</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayedGenerus.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleSelectOne(item.id)}
                          aria-label={`Pilih ${item.full_name}`}
                          className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-800 focus:ring-emerald-700 cursor-pointer"
                        />
                      </td>
                      <td className="px-2 py-3 text-center text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{item.full_name}</p>
                      </td>
                      <td className="px-3 py-3 text-center font-semibold text-slate-700 dark:text-slate-200">
                        {item.gender}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {CLASS_LABELS[item.class_level]}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-slate-900 dark:text-slate-100">
                          {kelompokMap.get(item.kelompok_id) ?? '-'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Desa {desaMap.get(item.desa_id) ?? '-'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        {item.is_active ? (
                          <span className="text-emerald-800 dark:text-emerald-400">Aktif</span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">Nonaktif</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {confirmDeleteId === item.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 dark:text-red-400">Hapus?</span>
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              className="inline-flex min-h-[36px] items-center rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="inline-flex min-h-[36px] items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActiveQRCard(toQRPayload(item))}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 whitespace-nowrap cursor-pointer"
                            >
                              <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>QR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(item)}
                              className="inline-flex min-h-[36px] items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                            >
                              {item.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="inline-flex min-h-[36px] items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                              aria-label={`Hapus ${item.full_name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredGenerus.length > visibleLimit && (
              <div className="border-t border-slate-100 dark:border-slate-800 p-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 50)}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Tampilkan Lebih Banyak (sisa {filteredGenerus.length - visibleLimit} generus)
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Add / Edit Generus Modal Pop-up */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!submitting) {
              setShowForm(false);
              setEditingItem(null);
            }
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3.5">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {editingItem ? 'Ubah Data Generus' : 'Tambah Generus Baru'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {editingItem
                    ? 'Perubahan data akan langsung memperbarui informasi kartu QR.'
                    : 'QR Code unik permanen akan dibuat otomatis setelah disimpan.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingItem(null);
                }}
                disabled={submitting}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGenerus} className="mt-4 space-y-4">
              <div>
                <label htmlFor="gen-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nama Lengkap Generus
                </label>
                <input
                  id="gen-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama lengkap"
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  required
                  minLength={2}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="gen-gender" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Jenis Kelamin (L / P)
                  </label>
                  <SelectField
                    id="gen-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as 'L' | 'P')}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="L">L (Putra)</option>
                    <option value="P">P (Putri)</option>
                  </SelectField>
                </div>

                <div>
                  <label htmlFor="gen-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Kelas
                  </label>
                  <SelectField
                    id="gen-class"
                    value={classLevel}
                    onChange={(e) => setClassLevel(e.target.value as GenerusClass)}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  >
                    {ALL_GENERUS_CLASSES.map((cls) => (
                      <option key={cls} value={cls}>
                        {CLASS_LABELS[cls]}
                      </option>
                    ))}
                  </SelectField>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="gen-desa" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Desa
                  </label>
                  <SelectField
                    id="gen-desa"
                    value={formDesaId}
                    onChange={(e) => {
                      setFormDesaId(e.target.value);
                      setManualDuplicateWarning(null);
                    }}
                    disabled={isDesaAdmin || isKelompokAdmin}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400"
                    required
                  >
                    {desas.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </SelectField>
                </div>

                <div>
                  <label
                    htmlFor="gen-kelompok"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Kelompok
                  </label>
                  <SelectField
                    id="gen-kelompok"
                    value={formKelompokId}
                    onChange={(e) => {
                      setFormKelompokId(e.target.value);
                      setManualDuplicateWarning(null);
                    }}
                    disabled={isKelompokAdmin}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400"
                    required
                  >
                    {formKelompokOptions.length === 0 ? (
                      <option value="">Belum ada kelompok</option>
                    ) : (
                      formKelompokOptions.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name}
                        </option>
                      ))
                    )}
                  </SelectField>
                </div>
              </div>

              {manualDuplicateWarning && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/60 p-3.5 space-y-2.5">
                  <p className="text-xs leading-relaxed text-amber-950 dark:text-amber-200">
                    {manualDuplicateWarning}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void saveGenerusRecord(true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{submitting ? 'Menyimpan...' : 'Tetap Tambahkan (Orang Berbeda)'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingItem(null);
                    setManualDuplicateWarning(null);
                  }}
                  disabled={submitting}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span>Batal</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {submitting
                      ? 'Menyimpan...'
                      : editingItem
                        ? 'Simpan Perubahan'
                        : 'Simpan Generus'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dedicated Import Excel Modal / Page */}
      {showImportModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 backdrop-blur-xs"
          onClick={closeImportModal}
        >
          <div
            className="flex w-full max-w-3xl max-h-[90vh] flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-4 sm:px-6 shrink-0">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet
                  className="h-5 w-5 text-emerald-800 dark:text-emerald-400 shrink-0"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Import Data Generus dari Excel
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Unduh template terlebih dahulu, isi data generus, lalu unggah filenya di sini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeImportModal}
                disabled={importing}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer shrink-0"
                aria-label="Tutup halaman import Excel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-5">
              {/* Step 1: Template Excel */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    1. Unduh Template Excel
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Berisi contoh format kolom Nama Lengkap, L/P, Kelas, Desa, dan Kelompok sesuai cakupan wilayah Anda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <span>Unduh Template Excel</span>
                </button>
              </div>

              {/* Step 2: Upload File */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  2. Masukkan File Excel (.xlsx, .csv)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      void processExcelFile(file);
                    }
                  }}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors cursor-pointer ${
                    isDragOver
                      ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/50'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/40 hover:border-emerald-600 dark:hover:border-emerald-500 hover:bg-slate-50/60 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <Upload
                    className="h-6 w-6 text-emerald-700 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  {importFileName ? (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        File terpilih: {importFileName}
                      </p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Klik atau tarik file lain ke sini untuk mengganti file
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Klik untuk memilih file Excel atau tarik file ke area ini
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Mendukung format .xlsx dan .csv (maks. 5 MB)
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {importModalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                  <span>{importModalError}</span>
                </div>
              )}

              {/* Step 3: Validation Preview inside the modal */}
              {importPreview && (
                <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      3. Hasil Validasi File
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-400">
                        {importPreview.validRows.length} data baru
                      </span>
                      {' / '}
                      <span>{importPreview.duplicates.length} duplikat</span>
                      {' / '}
                      <span
                        className={
                          importPreview.errors.length > 0
                            ? 'font-semibold text-red-700 dark:text-red-400'
                            : ''
                        }
                      >
                        {importPreview.errors.length} tidak valid
                      </span>
                    </p>
                  </div>

                  {importPreview.duplicates.length > 0 && (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/60 p-3.5 space-y-2.5">
                      <p className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                        Terdeteksi data sama ({importPreview.duplicates.length} baris) — bawaannya dilewati agar tidak ganda:
                      </p>
                      <ul className="max-h-36 overflow-y-auto space-y-1 text-xs text-amber-900 dark:text-amber-300 list-disc pl-5">
                        {importPreview.duplicates.map((dup, idx) => (
                          <li key={`${dup.rowNumber}-${idx}`}>
                            Baris {dup.rowNumber} ({dup.rawName}): {dup.reason}
                          </li>
                        ))}
                      </ul>
                      <label className="inline-flex items-center gap-2 pt-1 text-xs font-medium text-amber-950 dark:text-amber-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeImportDuplicates}
                          onChange={(e) => setIncludeImportDuplicates(e.target.checked)}
                          className="h-4 w-4 rounded border-amber-400 dark:border-amber-600 text-emerald-800 focus:ring-emerald-700"
                        />
                        <span>
                          Tetap sertakan {importPreview.duplicates.length} baris duplikat ini (khusus jika memang orang berbeda)
                        </span>
                      </label>
                    </div>
                  )}

                  {importPreview.errors.length > 0 && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 p-3.5">
                      <p className="text-xs font-semibold text-red-900 dark:text-red-200">
                        Baris yang dilewati karena tidak valid:
                      </p>
                      <ul className="mt-2 max-h-36 overflow-y-auto space-y-1 text-xs text-red-800 dark:text-red-300 list-disc pl-5">
                        {importPreview.errors.map((err, idx) => (
                          <li key={`${err.rowNumber}-${idx}`}>
                            Baris {err.rowNumber} ({err.rawName}): {err.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {importPreview.validRows.length > 0 && (
                    <div className="max-h-56 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="px-3 py-2">Baris</th>
                            <th className="px-3 py-2">Nama Lengkap</th>
                            <th className="px-3 py-2 text-center">L/P</th>
                            <th className="px-3 py-2">Kelas</th>
                            <th className="px-3 py-2">Desa</th>
                            <th className="px-3 py-2">Kelompok</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                          {importPreview.validRows.map((row) => (
                            <tr key={row.rowNumber}>
                              <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400">{row.rowNumber}</td>
                              <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{row.fullName}</td>
                              <td className="px-3 py-2 text-center">{row.gender}</td>
                              <td className="px-3 py-2">{CLASS_LABELS[row.classLevel]}</td>
                              <td className="px-3 py-2">{row.desaName}</td>
                              <td className="px-3 py-2">{row.kelompokName}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 sm:px-6 shrink-0">
              <button
                type="button"
                onClick={closeImportModal}
                disabled={importing}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Tutup</span>
              </button>
              {importPreview && (
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={
                    importing ||
                    (importPreview.validRows.length === 0 &&
                      (!includeImportDuplicates || importPreview.duplicates.length === 0))
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {importing
                      ? 'Mengimport...'
                      : `Simpan ${
                          importPreview.validRows.length +
                          (includeImportDuplicates ? importPreview.duplicates.length : 0)
                        } Data`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {confirmBulkDelete && selectedIds.size > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!bulkDeleting) setConfirmBulkDelete(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-red-950 dark:text-red-200">
                  Hapus Permanen {selectedIds.size} Data Generus?
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Seluruh data generus terpilih beserta riwayat kehadiran dan jejak auditnya akan{' '}
                  <strong className="text-red-800 dark:text-red-400">dihapus permanen</strong> dan tidak dapat dikembalikan.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmBulkDelete(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Tutup konfirmasi hapus"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-700 dark:text-slate-300">
              <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">Generus yang akan dihapus:</p>
              <p className="leading-relaxed">
                {generusList
                  .filter((g) => selectedIds.has(g.id))
                  .slice(0, 5)
                  .map((g) => g.full_name)
                  .join(', ')}
                {selectedIds.size > 5 ? `, dan ${selectedIds.size - 5} lainnya` : ''}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmBulkDelete(false)}
                className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={handleBulkDelete}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {bulkDeleting ? 'Menghapus...' : `Ya, Hapus ${selectedIds.size} Data`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <QRCardModal payload={activeQRCard} onClose={() => setActiveQRCard(null)} />
      <BulkQRPrintModal items={bulkPrintItems} onClose={() => setBulkPrintItems([])} />
    </div>
  );
};
