-- ============================================================================
-- Migrasi v6: Pengetatan RLS Log Audit Kehadiran & Search Path Trigger
-- Jalankan skrip ini 1x di Supabase SQL Editor.
-- ============================================================================

-- 1. Amankan search_path pada fungsi trigger whitelist
create or replace function public.preserve_whitelist_created_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.created_at := old.created_at;
  return new;
end;
$$;

-- 2. Perketat kebijakan INSERT pada attendance_logs:
--    Hanya aktor yang memang berhak mengubah kehadiran pada acara tersebut
--    yang dapat menulis log audit, dan attendance_id/event_id/generus_id wajib cocok.
drop policy if exists "logs_insert_actors" on public.attendance_logs;
create policy "logs_insert_actors" on public.attendance_logs
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and exists (
      select 1
      from public.attendances a
      join public.events e on e.id = a.event_id
      where a.id = attendance_logs.attendance_id
        and a.event_id = attendance_logs.event_id
        and a.generus_id = attendance_logs.generus_id
        and (
          public.get_my_role() = 'super_admin'
          or (public.get_my_role() = 'admin_daerah' and e.level = 'daerah')
          or (public.get_my_role() = 'admin_desa' and e.level = 'desa' and e.desa_id = public.get_my_desa_id())
          or (public.get_my_role() = 'admin_kelompok' and e.level = 'kelompok' and e.kelompok_id = public.get_my_kelompok_id())
          or (e.status = 'open' and public.get_my_role() = 'pamong' and public.get_my_scope_level() = 'daerah' and e.level = 'daerah')
          or (e.status = 'open' and public.get_my_role() = 'pamong' and public.get_my_scope_level() = 'desa' and e.level = 'desa' and e.desa_id = public.get_my_desa_id())
        )
    )
  );
