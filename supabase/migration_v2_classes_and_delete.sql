-- ============================================================================
-- Migrasi Tambahan: Pembagian Kelas Generus + Target Kelas Acara + Hapus Acara
-- Jalankan skrip ini di Supabase SQL Editor untuk memperbarui database yang sudah ada.
-- ============================================================================

-- 1. Tambah kolom class_level pada tabel generus
alter table public.generus
  add column if not exists class_level text not null default 'muda_mudi';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'generus_class_level_check'
  ) then
    alter table public.generus
      add constraint generus_class_level_check
      check (class_level in ('pra_remaja', 'remaja', 'muda_mudi'));
  end if;
end $$;

create index if not exists idx_generus_class on public.generus(class_level);

-- 2. Tambah kolom target_classes pada tabel events
alter table public.events
  add column if not exists target_classes text[] not null default array['pra_remaja', 'remaja', 'muda_mudi']::text[];

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'events_target_classes_check'
  ) then
    alter table public.events
      add constraint events_target_classes_check
      check (cardinality(target_classes) >= 1 and target_classes <@ array['pra_remaja', 'remaja', 'muda_mudi']::text[]);
  end if;
end $$;

-- 3. Izinkan penyelenggara acara & Super Admin menghapus acara
drop policy if exists "events_delete_scoped" on public.events;
create policy "events_delete_scoped" on public.events
  for delete to authenticated
  using (
    public.get_my_role() = 'super_admin'
    or (public.get_my_role() = 'admin_daerah' and level = 'daerah')
    or (public.get_my_role() = 'admin_desa' and level = 'desa' and desa_id = public.get_my_desa_id())
    or (public.get_my_role() = 'admin_kelompok' and level = 'kelompok' and kelompok_id = public.get_my_kelompok_id())
  );
