import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {AlertCircle, Check, ChevronDown, Edit2, MapPin, Plus, Trash2, X} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {useRegisterPageAction} from '../context/PageActionContext';
import {useToast} from '../context/ToastContext';
import {supabase} from '../lib/supabase';
import type {Desa, Kelompok} from '../types/database';
import {SelectField} from './SelectField';

export const RegionManager: React.FC = () => {
  const {profile} = useAuth();
  const {showToast} = useToast();
  const [addTriggerEl, setAddTriggerEl] = useState<HTMLButtonElement | null>(null);
  const [desas, setDesas] = useState<Desa[]>([]);
  const [kelompoks, setKelompoks] = useState<Kelompok[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDesaId, setSelectedDesaId] = useState<string>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKelompokName, setNewKelompokName] = useState('');
  const [newKelompokDesaId, setNewKelompokDesaId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedMobileId, setExpandedMobileId] = useState<string | null>(null);

  const isTopAdmin = profile?.role === 'super_admin' || profile?.role === 'admin_daerah';
  const isDesaAdmin = profile?.role === 'admin_desa';

  const loadData = useCallback(async (silent = false) => {
    if (!supabase || !profile) return;
    if (!silent) {
      setLoading(true);
    }
    setError(null);

    const [desaRes, kelRes] = await Promise.all([
      supabase.from('desas').select('*').order('name'),
      supabase.from('kelompoks').select('*').order('name'),
    ]);

    if (desaRes.error || kelRes.error) {
      setError(desaRes.error?.message ?? kelRes.error?.message ?? 'Gagal memuat wilayah.');
      setLoading(false);
      return;
    }

    const loadedDesas = (desaRes.data ?? []) as Desa[];
    const loadedKelompoks = (kelRes.data ?? []) as Kelompok[];

    setDesas(loadedDesas);
    setKelompoks(loadedKelompoks);

    if (isDesaAdmin && profile.desa_id) {
      setSelectedDesaId(profile.desa_id);
      setNewKelompokDesaId(profile.desa_id);
    } else if (!newKelompokDesaId && loadedDesas.length > 0) {
      setNewKelompokDesaId(loadedDesas[0].id);
    }

    setLoading(false);
  }, [profile, isDesaAdmin, newKelompokDesaId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const desaMap = useMemo(() => new Map(desas.map((d) => [d.id, d.name])), [desas]);

  const visibleDesas = useMemo(() => {
    if (isDesaAdmin && profile?.desa_id) {
      return desas.filter((d) => d.id === profile.desa_id);
    }
    return desas;
  }, [desas, isDesaAdmin, profile?.desa_id]);

  const filteredKelompoks = useMemo(() => {
    return kelompoks.filter((k) => {
      if (isDesaAdmin && profile?.desa_id && k.desa_id !== profile.desa_id) {
        return false;
      }
      if (selectedDesaId !== 'all' && k.desa_id !== selectedDesaId) {
        return false;
      }
      return true;
    });
  }, [kelompoks, isDesaAdmin, profile?.desa_id, selectedDesaId]);

  const openAddModal = () => {
    setNewKelompokName('');
    if (isDesaAdmin && profile?.desa_id) {
      setNewKelompokDesaId(profile.desa_id);
    } else if (selectedDesaId !== 'all') {
      setNewKelompokDesaId(selectedDesaId);
    } else if (visibleDesas.length > 0) {
      setNewKelompokDesaId(visibleDesas[0].id);
    }
    setError(null);
    setShowAddModal(true);
  };

  const handleAddKelompok = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !newKelompokName.trim() || !newKelompokDesaId) return;
    setSubmitting(true);
    setError(null);

    const {error: insertErr} = await supabase.from('kelompoks').insert({
      desa_id: newKelompokDesaId,
      name: newKelompokName.trim(),
    });

    setSubmitting(false);
    if (insertErr) {
      setError(
        insertErr.code === '23505'
          ? 'Nama kelompok tersebut sudah ada di desa yang dipilih.'
          : insertErr.message,
      );
      return;
    }

    setNewKelompokName('');
    setShowAddModal(false);
    showToast('Kelompok baru berhasil ditambahkan.');
    await loadData(true);
  };

  const handleSaveEdit = async (id: string) => {
    if (!supabase || !editingName.trim()) return;
    setError(null);

    const {error: updateErr} = await supabase
      .from('kelompoks')
      .update({name: editingName.trim()})
      .eq('id', id);

    if (updateErr) {
      setError(updateErr.message);
      return;
    }

    setEditingId(null);
    setEditingName('');
    showToast('Nama kelompok berhasil diperbarui.');
    await loadData(true);
  };

  const handleDelete = async (id: string) => {
    if (!supabase) return;
    setError(null);

    const {error: delErr} = await supabase.from('kelompoks').delete().eq('id', id);
    if (delErr) {
      setError(
        delErr.code === '23503'
          ? 'Kelompok tidak dapat dihapus karena masih memiliki data generus, pengurus, atau acara.'
          : delErr.message,
      );
      setConfirmDeleteId(null);
      return;
    }

    setConfirmDeleteId(null);
    setExpandedMobileId(null);
    showToast('Kelompok berhasil dihapus.');
    await loadData(true);
  };

  useRegisterPageAction(
    (isTopAdmin || isDesaAdmin) && !showAddModal
      ? {
          label: 'Tambah Kelompok',
          shortLabel: 'Kelompok',
          onClick: openAddModal,
        }
      : null,
    addTriggerEl,
  );

  if (!isTopAdmin && !isDesaAdmin) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Compact Header & Primary Action */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <MapPin className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Wilayah Desa &amp; Kelompok
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Kelola daftar kelompok pembinaan di bawah wilayah masing-masing desa.
            </p>
          </div>

          <button
            ref={setAddTriggerEl}
            type="button"
            onClick={openAddModal}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tambah Kelompok</span>
          </button>
        </div>

        {error && !showAddModal && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Kelompok List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Daftar Kelompok Terdaftar
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Total ditampilkan: {filteredKelompoks.length} kelompok
            </p>
          </div>

          {!isDesaAdmin && (
            <SelectField
              value={selectedDesaId}
              onChange={(e) => setSelectedDesaId(e.target.value)}
              aria-label="Filter desa"
              wrapperClassName="sm:w-56"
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
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Memuat daftar kelompok...</div>
        ) : filteredKelompoks.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Belum ada kelompok pada desa yang dipilih.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tekan tombol Tambah Kelompok di atas untuk menambahkan data baru.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Tap-to-Expand List */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
              <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-950 px-4 py-2 border-b border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {filteredKelompoks.length} kelompok
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">Ketuk baris untuk aksi</span>
              </div>

              {filteredKelompoks.map((kel) => {
                const isExpanded =
                  expandedMobileId === kel.id ||
                  editingId === kel.id ||
                  confirmDeleteId === kel.id;

                return (
                  <div
                    key={kel.id}
                    className={`transition-colors ${
                      isExpanded ? 'bg-slate-50/70 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setEditingId(null);
                        setExpandedMobileId((prev) => (prev === kel.id ? null : kel.id));
                      }}
                      aria-expanded={isExpanded}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{kel.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Desa {desaMap.get(kel.desa_id) ?? '-'}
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

                    {isExpanded && (
                      <div className="px-4 pb-3.5 space-y-2.5">
                        {editingId === kel.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              className="flex-1 min-h-[40px] rounded-lg border border-emerald-600 dark:border-emerald-500 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(kel.id)}
                              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Simpan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                              aria-label="Batal ubah"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        ) : confirmDeleteId === kel.id ? (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2">
                            <span className="text-xs font-medium text-red-800 dark:text-red-300">
                              Hapus kelompok ini?
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDelete(kel.id)}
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
                              onClick={() => {
                                setEditingId(kel.id);
                                setEditingName(kel.name);
                                setConfirmDeleteId(null);
                              }}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Ubah Nama</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(kel.id)}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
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
                    <th className="px-5 py-3">Nama Kelompok</th>
                    <th className="px-5 py-3">Desa</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredKelompoks.map((kel) => (
                    <tr key={kel.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                        {editingId === kel.id ? (
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="w-full max-w-xs min-h-[36px] rounded-md border border-emerald-600 dark:border-emerald-500 bg-white dark:bg-slate-950 px-2.5 py-1 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                            autoFocus
                          />
                        ) : (
                          kel.name
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-600 dark:text-slate-400">
                        {desaMap.get(kel.desa_id) ?? '-'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {editingId === kel.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(kel.id)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md bg-emerald-800 dark:bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Simpan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="inline-flex min-h-[36px] items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : confirmDeleteId === kel.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 dark:text-red-400">Hapus?</span>
                            <button
                              type="button"
                              onClick={() => handleDelete(kel.id)}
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
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(kel.id);
                                setEditingName(kel.name);
                                setConfirmDeleteId(null);
                              }}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(kel.id)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Add Kelompok Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!submitting) setShowAddModal(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3.5">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Tambah Kelompok Baru</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Pilih desa lalu masukkan nama kelompok pembinaan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                disabled={submitting}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer shrink-0"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddKelompok} className="mt-4 space-y-4">
              <div>
                <label htmlFor="region-desa" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Desa
                </label>
                <SelectField
                  id="region-desa"
                  value={newKelompokDesaId}
                  onChange={(e) => setNewKelompokDesaId(e.target.value)}
                  disabled={isDesaAdmin}
                  wrapperClassName="mt-1"
                  className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400"
                  required
                >
                  {visibleDesas.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </SelectField>
              </div>

              <div>
                <label
                  htmlFor="region-kelompok-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Nama Kelompok
                </label>
                <input
                  id="region-kelompok-name"
                  type="text"
                  value={newKelompokName}
                  onChange={(e) => setNewKelompokName(e.target.value)}
                  placeholder="Contoh: Karangmojo 1"
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  required
                  minLength={2}
                  autoFocus
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  disabled={submitting}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span>Batal</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
                >
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{submitting ? 'Menyimpan...' : 'Tambah Kelompok'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
