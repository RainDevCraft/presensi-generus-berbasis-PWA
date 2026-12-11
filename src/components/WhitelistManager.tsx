import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Edit2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {useRegisterPageAction} from '../context/PageActionContext';
import {useToast} from '../context/ToastContext';
import {supabase} from '../lib/supabase';
import {
  ROLE_LABELS,
  type Desa,
  type Kelompok,
  type PamongExtraScope,
  type ScopeLevel,
  type UserRole,
  type UserWhitelist,
} from '../types/database';
import {SelectField} from './SelectField';

type WhitelistRoleOption = {
  role: UserRole;
  label: string;
  fixedScope?: ScopeLevel;
};

export const WhitelistManager: React.FC = () => {
  const {profile} = useAuth();
  const {showToast} = useToast();
  const [addTriggerEl, setAddTriggerEl] = useState<HTMLButtonElement | null>(null);
  const [entries, setEntries] = useState<UserWhitelist[]>([]);
  const [desas, setDesas] = useState<Desa[]>([]);
  const [kelompoks, setKelompoks] = useState<Kelompok[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');

  // Form Modal state
  const [showForm, setShowForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState<UserWhitelist | null>(null);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedRoleKey, setSelectedRoleKey] = useState<string>('');
  const [desaId, setDesaId] = useState<string>('');
  const [kelompokId, setKelompokId] = useState<string>('');
  const [extraPamongScope, setExtraPamongScope] = useState<'' | PamongExtraScope>('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedMobileId, setExpandedMobileId] = useState<string | null>(null);

  const primarySuperAdminId = useMemo(() => {
    const superAdmins = entries.filter((e) => e.role === 'super_admin');
    if (superAdmins.length === 0) return null;
    superAdmins.sort((a, b) => {
      const timeDiff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
    });
    return superAdmins[0].id;
  }, [entries]);

  const isCurrentUserPrimarySuperAdmin = useMemo(() => {
    if (!profile || profile.role !== 'super_admin' || !primarySuperAdminId) return false;
    const primaryEntry = entries.find((e) => e.id === primarySuperAdminId);
    return Boolean(
      primaryEntry && primaryEntry.email.toLowerCase() === profile.email.toLowerCase(),
    );
  }, [profile, entries, primarySuperAdminId]);

  const allowedOptions: WhitelistRoleOption[] = useMemo(() => {
    if (!profile) return [];
    if (profile.role === 'super_admin') {
      return [
        ...(isCurrentUserPrimarySuperAdmin
          ? [{role: 'super_admin' as UserRole, label: 'Super Admin (Semua Wilayah)', fixedScope: 'daerah' as ScopeLevel}]
          : []),
        {role: 'admin_daerah', label: 'Admin Daerah (Karanganyar Barat)', fixedScope: 'daerah'},
        {role: 'admin_desa', label: 'Admin Desa', fixedScope: 'desa'},
        {role: 'admin_kelompok', label: 'Admin Kelompok', fixedScope: 'kelompok'},
        {role: 'pamong', label: 'Pamong Daerah', fixedScope: 'daerah'},
        {role: 'pamong', label: 'Pamong Desa', fixedScope: 'desa'},
      ];
    }
    if (profile.role === 'admin_daerah') {
      return [
        {role: 'admin_desa', label: 'Admin Desa', fixedScope: 'desa'},
        {role: 'pamong', label: 'Pamong Daerah', fixedScope: 'daerah'},
      ];
    }
    if (profile.role === 'admin_desa') {
      return [
        {role: 'admin_kelompok', label: 'Admin Kelompok', fixedScope: 'kelompok'},
        {role: 'pamong', label: 'Pamong Desa', fixedScope: 'desa'},
      ];
    }
    return [];
  }, [profile, isCurrentUserPrimarySuperAdmin]);

  const optionKey = (opt: WhitelistRoleOption) => `${opt.role}::${opt.fixedScope ?? 'daerah'}`;

  const currentOption = useMemo(() => {
    return (
      allowedOptions.find((o) => optionKey(o) === selectedRoleKey) ?? allowedOptions[0] ?? null
    );
  }, [allowedOptions, selectedRoleKey]);

  const allowedExtraPamongOptions = useMemo<{value: '' | PamongExtraScope; label: string}[]>(() => {
    if (!profile || !currentOption) return [];
    if (
      currentOption.role === 'pamong' ||
      currentOption.role === 'super_admin' ||
      currentOption.role === 'admin_daerah'
    ) {
      return [];
    }
    if (currentOption.role === 'admin_kelompok') {
      if (profile.role === 'super_admin') {
        return [
          {value: '', label: 'Tidak ada (1 peran saja)'},
          {value: 'desa', label: 'Merangkap Pamong Desa'},
          {value: 'daerah', label: 'Merangkap Pamong Daerah'},
        ];
      }
      if (profile.role === 'admin_desa') {
        return [
          {value: '', label: 'Tidak ada (1 peran saja)'},
          {value: 'desa', label: 'Merangkap Pamong Desa'},
        ];
      }
    }
    if (currentOption.role === 'admin_desa') {
      if (profile.role === 'super_admin' || profile.role === 'admin_daerah') {
        return [
          {value: '', label: 'Tidak ada (1 peran saja)'},
          {value: 'daerah', label: 'Merangkap Pamong Daerah'},
        ];
      }
    }
    return [];
  }, [profile, currentOption]);

  useEffect(() => {
    if (allowedExtraPamongOptions.length === 0) {
      if (extraPamongScope !== '') setExtraPamongScope('');
      return;
    }
    const valid = allowedExtraPamongOptions.some((o) => o.value === extraPamongScope);
    if (!valid) {
      setExtraPamongScope('');
    }
  }, [allowedExtraPamongOptions, extraPamongScope]);

  const loadData = useCallback(async (silent = false) => {
    if (!supabase || !profile) return;
    if (!silent) {
      setLoading(true);
    }
    setError(null);

    const [wlRes, desaRes, kelRes] = await Promise.all([
      supabase.from('user_whitelist').select('*').order('created_at', {ascending: false}),
      supabase.from('desas').select('*').order('name'),
      supabase.from('kelompoks').select('*').order('name'),
    ]);

    if (wlRes.error || desaRes.error || kelRes.error) {
      setError(
        wlRes.error?.message ??
          desaRes.error?.message ??
          kelRes.error?.message ??
          'Gagal memuat data pengurus.',
      );
      setLoading(false);
      return;
    }

    setEntries((wlRes.data ?? []) as UserWhitelist[]);
    setDesas((desaRes.data ?? []) as Desa[]);
    setKelompoks((kelRes.data ?? []) as Kelompok[]);
    setLoading(false);
  }, [profile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (
      allowedOptions.length > 0 &&
      (!selectedRoleKey || !allowedOptions.some((o) => optionKey(o) === selectedRoleKey))
    ) {
      setSelectedRoleKey(optionKey(allowedOptions[0]));
    }
  }, [allowedOptions, selectedRoleKey]);

  useEffect(() => {
    if (profile?.role === 'admin_desa' && profile.desa_id) {
      setDesaId(profile.desa_id);
    } else if (!desaId && desas.length > 0) {
      setDesaId(desas[0].id);
    }
  }, [profile, desas, desaId]);

  const filteredKelompoksForDesa = useMemo(() => {
    return kelompoks.filter((k) => k.desa_id === desaId);
  }, [kelompoks, desaId]);

  useEffect(() => {
    if (currentOption?.fixedScope === 'kelompok') {
      const exists = filteredKelompoksForDesa.some((k) => k.id === kelompokId);
      if (!exists) {
        setKelompokId(filteredKelompoksForDesa[0]?.id ?? '');
      }
    }
  }, [currentOption, filteredKelompoksForDesa, kelompokId]);

  const desaMap = useMemo(() => new Map(desas.map((d) => [d.id, d.name])), [desas]);
  const kelompokMap = useMemo(() => new Map(kelompoks.map((k) => [k.id, k.name])), [kelompoks]);

  const closeFormModal = () => {
    if (submitting) return;
    setShowForm(false);
    setEditingEntry(null);
    setEmail('');
    setFullName('');
    if (allowedOptions.length > 0) {
      setSelectedRoleKey(optionKey(allowedOptions[0]));
    }
    if (profile?.role === 'admin_desa' && profile.desa_id) {
      setDesaId(profile.desa_id);
    } else if (desas.length > 0) {
      setDesaId(desas[0].id);
    }
    setKelompokId('');
    setExtraPamongScope('');
  };

  const openCreateModal = () => {
    setEditingEntry(null);
    setEmail('');
    setFullName('');
    if (allowedOptions.length > 0) {
      setSelectedRoleKey(optionKey(allowedOptions[0]));
    }
    if (profile?.role === 'admin_desa' && profile.desa_id) {
      setDesaId(profile.desa_id);
    } else if (desas.length > 0) {
      setDesaId(desas[0].id);
    }
    setKelompokId('');
    setExtraPamongScope('');
    setError(null);
    setShowForm(true);
  };

  const handleStartEdit = (entry: UserWhitelist) => {
    setEditingEntry(entry);
    setEmail(entry.email);
    setFullName(entry.full_name);
    setSelectedRoleKey(`${entry.role}::${entry.scope_level}`);
    setDesaId(entry.desa_id ?? (profile?.desa_id ?? desas[0]?.id ?? ''));
    setKelompokId(entry.kelompok_id ?? '');
    setExtraPamongScope(entry.extra_pamong_scope ?? '');
    setError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !profile || !currentOption) return;

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    if (!cleanEmail.includes('@') || cleanName.length < 2) {
      setError('Masukkan nama lengkap dan email Google yang valid.');
      return;
    }

    const scopeLevel = currentOption.fixedScope ?? 'daerah';
    const targetDesaId =
      scopeLevel === 'daerah'
        ? null
        : profile.role === 'admin_desa'
          ? profile.desa_id
          : desaId || null;

    const targetKelompokId = scopeLevel === 'kelompok' ? kelompokId || null : null;

    if ((scopeLevel === 'desa' || scopeLevel === 'kelompok') && !targetDesaId) {
      setError('Silakan pilih Desa untuk role ini.');
      return;
    }
    if (scopeLevel === 'kelompok' && !targetKelompokId) {
      setError('Silakan pilih Kelompok di tab Wilayah & Kelompok terlebih dahulu.');
      return;
    }

    const isEditingPrimarySuperAdmin = Boolean(
      editingEntry && editingEntry.id === primarySuperAdminId,
    );

    if (
      currentOption.role === 'super_admin' &&
      !isCurrentUserPrimarySuperAdmin
    ) {
      setError('Hanya Super Admin Utama yang dapat mendaftarkan atau mengelola akun Super Admin.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const nextExtraPamong =
      allowedExtraPamongOptions.length > 0 && extraPamongScope ? extraPamongScope : null;

    if (editingEntry) {
      const updatePayload = isEditingPrimarySuperAdmin
        ? {
            full_name: cleanName,
            updated_at: new Date().toISOString(),
          }
        : {
            email: cleanEmail,
            full_name: cleanName,
            role: currentOption.role,
            scope_level: scopeLevel,
            desa_id: targetDesaId,
            kelompok_id: targetKelompokId,
            extra_pamong_scope: nextExtraPamong,
            updated_at: new Date().toISOString(),
          };

      const {error: updateErr} = await supabase
        .from('user_whitelist')
        .update(updatePayload)
        .eq('id', editingEntry.id);

      setSubmitting(false);
      if (updateErr) {
        if (updateErr.code === '23505') {
          const visibleMatch = entries.find(
            (item) => item.id !== editingEntry.id && item.email.toLowerCase() === cleanEmail,
          );
          setError(
            visibleMatch
              ? `Email ${cleanEmail} sudah terdaftar di daftar pengurus Anda sebagai ${ROLE_LABELS[visibleMatch.role]}.`
              : 'Email Google tersebut sudah digunakan oleh akun pengurus di tingkat atau wilayah lain. Gunakan email Google lain atau hubungi admin tingkat atas.',
          );
        } else {
          setError(updateErr.message);
        }
        return;
      }
      showToast(`Data pengurus ${cleanName} berhasil diperbarui.`);
      setShowForm(false);
      setEditingEntry(null);
      await loadData(true);
      return;
    }

    const {error: insertErr} = await supabase.from('user_whitelist').insert({
      email: cleanEmail,
      full_name: cleanName,
      role: currentOption.role,
      scope_level: scopeLevel,
      desa_id: targetDesaId,
      kelompok_id: targetKelompokId,
      extra_pamong_scope: nextExtraPamong,
      is_active: true,
      created_by: profile.id,
    });

    setSubmitting(false);
    if (insertErr) {
      if (insertErr.code === '23505') {
        const visibleMatch = entries.find(
          (item) => item.email.toLowerCase() === cleanEmail,
        );
        setError(
          visibleMatch
            ? `Email ${cleanEmail} sudah terdaftar di daftar pengurus Anda sebagai ${ROLE_LABELS[visibleMatch.role]}.`
            : 'Email Google tersebut sudah digunakan oleh akun pengurus di tingkat atau wilayah lain. Gunakan email Google lain atau hubungi admin tingkat atas.',
        );
      } else {
        setError(insertErr.message);
      }
      return;
    }

    showToast(`Akun ${cleanEmail} berhasil didaftarkan sebagai ${currentOption.label}.`);
    setShowForm(false);
    await loadData(true);
  };

  const handleToggleActive = async (entry: UserWhitelist) => {
    if (!supabase || !profile) return;
    if (entry.id === primarySuperAdminId) {
      setError('Akun Super Admin Utama dikunci dan tidak dapat dinonaktifkan.');
      return;
    }
    if (entry.role === 'super_admin' && !isCurrentUserPrimarySuperAdmin) {
      setError('Hanya Super Admin Utama yang dapat mengelola akun Super Admin.');
      return;
    }
    if (entry.email.toLowerCase() === profile.email.toLowerCase()) {
      setError('Anda tidak dapat menonaktifkan akun Anda sendiri.');
      return;
    }

    setError(null);
    const {error: updateErr} = await supabase
      .from('user_whitelist')
      .update({
        is_active: !entry.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq('id', entry.id);

    if (updateErr) {
      setError(updateErr.message);
      return;
    }
    showToast(
      `Akses ${entry.full_name} berhasil ${entry.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`,
    );
    await loadData(true);
  };

  const handleDelete = async (entry: UserWhitelist) => {
    if (!supabase || !profile) return;
    if (entry.id === primarySuperAdminId) {
      setError('Akun Super Admin Utama dikunci dan tidak dapat dihapus.');
      setConfirmDeleteId(null);
      return;
    }
    if (entry.role === 'super_admin' && !isCurrentUserPrimarySuperAdmin) {
      setError('Hanya Super Admin Utama yang dapat menghapus akun Super Admin.');
      setConfirmDeleteId(null);
      return;
    }
    if (entry.email.toLowerCase() === profile.email.toLowerCase()) {
      setError('Anda tidak dapat menghapus akun Anda sendiri.');
      setConfirmDeleteId(null);
      return;
    }

    setError(null);
    const {error: delErr} = await supabase.from('user_whitelist').delete().eq('id', entry.id);
    if (delErr) {
      setError(delErr.message);
      setConfirmDeleteId(null);
      return;
    }
    setConfirmDeleteId(null);
    setExpandedMobileId(null);
    showToast(`Email ${entry.email} dihapus dari daftar pengurus.`);
    await loadData(true);
  };

  const canManageEntry = (entry: UserWhitelist): boolean => {
    if (!profile) return false;
    if (entry.id === primarySuperAdminId || entry.role === 'super_admin') {
      return isCurrentUserPrimarySuperAdmin;
    }
    if (profile.role === 'super_admin') return true;
    if (profile.role === 'admin_daerah') {
      return (
        entry.role === 'admin_desa' || (entry.role === 'pamong' && entry.scope_level === 'daerah')
      );
    }
    if (profile.role === 'admin_desa') {
      return (
        entry.desa_id === profile.desa_id &&
        (entry.role === 'admin_kelompok' ||
          (entry.role === 'pamong' && entry.scope_level === 'desa'))
      );
    }
    return false;
  };

  const formatEntryScope = (entry: UserWhitelist) => {
    if (entry.role === 'super_admin') return 'Semua Wilayah';
    if (entry.scope_level === 'daerah') return 'Daerah Karanganyar Barat';
    if (entry.scope_level === 'desa') return `Desa ${desaMap.get(entry.desa_id ?? '') ?? '-'}`;
    return `${kelompokMap.get(entry.kelompok_id ?? '') ?? '-'}, Desa ${desaMap.get(entry.desa_id ?? '') ?? '-'}`;
  };

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((item) => {
      if (roleFilter !== 'all' && item.role !== roleFilter) return false;
      if (!q) return true;
      return (
        item.full_name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q)
      );
    });
  }, [entries, search, roleFilter]);

  useRegisterPageAction(
    allowedOptions.length > 0 && !showForm
      ? {
          label: 'Daftarkan Akun',
          shortLabel: 'Akun',
          onClick: openCreateModal,
        }
      : null,
    addTriggerEl,
  );

  if (allowedOptions.length === 0) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Compact Header & Primary Action */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Akun Pengurus &amp; Pamong
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Masuk dengan Google memakai email Gmail terdaftar tanpa password.
            </p>
          </div>

          <button
            ref={setAddTriggerEl}
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Daftarkan Akun</span>
          </button>
        </div>

        {error && !showForm && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Whitelist List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Daftar Pengurus &amp; Pamong
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Menampilkan {filteredEntries.length} dari {entries.length} akun terdaftar
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau email..."
                className="w-full sm:w-56 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <SelectField
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter peran"
              className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Peran</option>
              <option value="super_admin">Super Admin</option>
              <option value="admin_daerah">Admin Daerah</option>
              <option value="admin_desa">Admin Desa</option>
              <option value="admin_kelompok">Admin Kelompok</option>
              <option value="pamong">Pamong</option>
            </SelectField>
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Memuat daftar pengurus...</div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada akun pengurus yang sesuai dengan filter saat ini.
          </div>
        ) : (
          <>
            {/* Mobile Tap-to-Expand List */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
              <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-950 px-4 py-2 border-b border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {filteredEntries.length} akun terdaftar
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">Ketuk nama untuk aksi</span>
              </div>

              {filteredEntries.map((entry) => {
                const editable = canManageEntry(entry);
                const isSelf = entry.email.toLowerCase() === profile?.email.toLowerCase();
                const isExpanded =
                  expandedMobileId === entry.id || confirmDeleteId === entry.id;

                return (
                  <div
                    key={entry.id}
                    className={`transition-colors ${
                      isExpanded ? 'bg-slate-50/70 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setExpandedMobileId((prev) => (prev === entry.id ? null : entry.id));
                      }}
                      aria-expanded={isExpanded}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {entry.full_name}
                          </p>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              entry.is_active
                                ? 'text-emerald-800 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {entry.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {entry.email}
                        </p>
                        <div className="mt-1.5 space-y-0.5 text-xs">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            {entry.id === primarySuperAdminId ? 'Super Admin Utama' : ROLE_LABELS[entry.role]}
                            {entry.extra_pamong_scope && (
                              <span className="font-medium text-emerald-800 dark:text-emerald-400">
                                {' '}
                                / Merangkap Pamong{' '}
                                {entry.extra_pamong_scope === 'daerah' ? 'Daerah' : 'Desa'}
                              </span>
                            )}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">
                            {formatEntryScope(entry)}
                          </p>
                        </div>
                      </div>

                      {editable && (
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70">
                          <ChevronDown
                            className={`h-4 w-4 text-slate-500 dark:text-slate-400 transition-transform duration-150 ${
                              isExpanded ? 'rotate-180 text-emerald-800 dark:text-emerald-400' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </span>
                      )}
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-3.5 space-y-2.5">
                        {!editable ? (
                          <p className="text-xs text-slate-400 dark:text-slate-500">
                            {entry.id === primarySuperAdminId
                              ? 'Akun Super Admin Utama terkunci dan tidak dapat diubah.'
                              : entry.role === 'super_admin'
                                ? 'Akun Super Admin hanya dapat dikelola oleh Super Admin Utama.'
                                : 'Akun tingkat ini hanya dapat diubah oleh atasan wilayah.'}
                          </p>
                        ) : confirmDeleteId === entry.id ? (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2">
                            <span className="text-xs font-medium text-red-800 dark:text-red-300">
                              Hapus akses email ini?
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDelete(entry)}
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
                          <div className={`grid gap-2 ${isSelf ? 'grid-cols-1' : 'grid-cols-3'}`}>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(entry)}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Ubah</span>
                            </button>
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleActive(entry)}
                                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                                >
                                  {entry.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(entry.id)}
                                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Hapus</span>
                                </button>
                              </>
                            )}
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
                    <th className="px-5 py-3">Pengurus</th>
                    <th className="px-4 py-3">Peran</th>
                    <th className="px-4 py-3">Wilayah</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEntries.map((entry) => {
                    const editable = canManageEntry(entry);
                    const isSelf = entry.email.toLowerCase() === profile?.email.toLowerCase();
                    return (
                      <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{entry.full_name}</p>
                          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{entry.email}</p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-medium text-slate-800 dark:text-slate-200">
                            {entry.id === primarySuperAdminId ? 'Super Admin Utama' : ROLE_LABELS[entry.role]}
                          </p>
                          {entry.extra_pamong_scope && (
                            <p className="mt-0.5 text-xs font-medium text-emerald-800 dark:text-emerald-400">
                              + Pamong {entry.extra_pamong_scope === 'daerah' ? 'Daerah' : 'Desa'}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {entry.role === 'super_admin' ? (
                            <span className="text-slate-700 dark:text-slate-300">Semua Wilayah</span>
                          ) : entry.scope_level === 'daerah' ? (
                            <span className="text-slate-700 dark:text-slate-300">Daerah Karanganyar Barat</span>
                          ) : entry.scope_level === 'desa' ? (
                            <span className="text-slate-700 dark:text-slate-300">
                              Desa {desaMap.get(entry.desa_id ?? '') ?? '-'}
                            </span>
                          ) : (
                            <>
                              <p className="font-medium text-slate-800 dark:text-slate-200">
                                {kelompokMap.get(entry.kelompok_id ?? '') ?? '-'}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Desa {desaMap.get(entry.desa_id ?? '') ?? '-'}
                              </p>
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                          {entry.is_active ? (
                            <span className="text-emerald-800 dark:text-emerald-400">Aktif</span>
                          ) : (
                            <span className="text-red-700 dark:text-red-400">Nonaktif</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {!editable ? (
                            <span className="text-xs text-slate-400 dark:text-slate-500">
                              {entry.id === primarySuperAdminId
                                ? 'Terkunci'
                                : entry.role === 'super_admin'
                                  ? 'Khusus Utama'
                                  : 'Hanya lihat'}
                            </span>
                          ) : confirmDeleteId === entry.id ? (
                            <div className="inline-flex items-center gap-2">
                              <span className="text-xs text-red-700 dark:text-red-400">Hapus?</span>
                              <button
                                type="button"
                                onClick={() => handleDelete(entry)}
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
                                onClick={() => handleStartEdit(entry)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Ubah</span>
                              </button>
                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleActive(entry)}
                                    className="inline-flex min-h-[36px] items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                                  >
                                    {entry.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(entry.id)}
                                    className="inline-flex min-h-[36px] items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                                    aria-label={`Hapus ${entry.full_name}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Register / Edit Account Modal Page */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 backdrop-blur-xs"
          onClick={closeFormModal}
        >
          <div
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3.5">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {editingEntry ? `Ubah Akun: ${editingEntry.full_name}` : 'Daftarkan Akun Baru'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Daftarkan email Gmail agar pengurus dapat langsung login tanpa password.
                </p>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                disabled={submitting}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer shrink-0"
                aria-label="Tutup form akun"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="wl-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nama Pengurus
                </label>
                <input
                  id="wl-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Ahmad Sulaiman"
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  required
                  minLength={2}
                  autoFocus
                />
              </div>

              <div>
                <label htmlFor="wl-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email Google (Gmail)
                </label>
                <input
                  id="wl-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={editingEntry?.id === primarySuperAdminId}
                  placeholder="nama@gmail.com"
                  className="mt-1 block w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400"
                  required
                />
              </div>

              <div>
                <label htmlFor="wl-role" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Peran (Role)
                </label>
                <SelectField
                  id="wl-role"
                  value={selectedRoleKey}
                  onChange={(e) => setSelectedRoleKey(e.target.value)}
                  disabled={editingEntry?.id === primarySuperAdminId}
                  wrapperClassName="mt-1"
                  className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400"
                  required
                >
                  {allowedOptions.map((opt) => (
                    <option key={optionKey(opt)} value={optionKey(opt)}>
                      {opt.label}
                    </option>
                  ))}
                </SelectField>
                {editingEntry?.id === primarySuperAdminId && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Email dan peran Super Admin Utama dikunci untuk melindungi akses utama.
                  </p>
                )}
              </div>

              {(currentOption?.fixedScope === 'desa' ||
                currentOption?.fixedScope === 'kelompok') && (
                <div
                  className={`grid grid-cols-1 gap-3 ${
                    currentOption?.fixedScope === 'kelompok' ? 'sm:grid-cols-2' : ''
                  }`}
                >
                  <div>
                    <label htmlFor="wl-desa" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Desa
                    </label>
                    <SelectField
                      id="wl-desa"
                      value={desaId}
                      onChange={(e) => setDesaId(e.target.value)}
                      disabled={profile?.role === 'admin_desa'}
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

                  {currentOption?.fixedScope === 'kelompok' && (
                    <div>
                      <label
                        htmlFor="wl-kelompok"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Kelompok
                      </label>
                      <SelectField
                        id="wl-kelompok"
                        value={kelompokId}
                        onChange={(e) => setKelompokId(e.target.value)}
                        wrapperClassName="mt-1"
                        className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                        required
                      >
                        {filteredKelompoksForDesa.length === 0 ? (
                          <option value="">Belum ada kelompok di desa ini</option>
                        ) : (
                          filteredKelompoksForDesa.map((k) => (
                            <option key={k.id} value={k.id}>
                              {k.name}
                            </option>
                          ))
                        )}
                      </SelectField>
                    </div>
                  )}
                </div>
              )}

              {allowedExtraPamongOptions.length > 0 && (
                <div>
                  <label
                    htmlFor="wl-extra-pamong"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Peran Tambahan Pamong (Switch Role)
                  </label>
                  <SelectField
                    id="wl-extra-pamong"
                    value={extraPamongScope}
                    onChange={(e) => setExtraPamongScope(e.target.value as '' | PamongExtraScope)}
                    wrapperClassName="mt-1"
                    className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-700 dark:focus:border-emerald-500 focus:outline-none"
                  >
                    {allowedExtraPamongOptions.map((opt) => (
                      <option key={opt.value || 'none'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}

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
                  onClick={closeFormModal}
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
                  <span>
                    {submitting
                      ? 'Menyimpan...'
                      : editingEntry
                        ? 'Simpan Perubahan'
                        : 'Daftarkan Akun'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
