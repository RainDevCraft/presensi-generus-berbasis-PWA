-- ============================================================================
-- Migrasi v5: Penguncian Super Admin Utama & Perbaikan Status Akun Terhapus
-- Jalankan skrip ini 1x di Supabase SQL Editor.
-- ============================================================================

-- 1. Perbaiki sync_my_profile() agar akun yang SUDAH DIHAPUS dari user_whitelist
--    selalu mengembalikan reason = 'not_whitelisted' (bukan 'inactive').
--    Sebelumnya, UPDATE public.profiles menimpa variabel FOUND di PL/pgSQL.
create or replace function public.sync_my_profile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_wl public.user_whitelist%rowtype;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null or v_email = '' then
    return jsonb_build_object('authorized', false, 'reason', 'unauthenticated');
  end if;

  select * into v_wl
  from public.user_whitelist
  where lower(email) = v_email
  limit 1;

  if v_wl.id is null or v_wl.is_active = false then
    update public.profiles set is_active = false, updated_at = now() where id = v_uid;
    return jsonb_build_object(
      'authorized', false,
      'reason', case when v_wl.id is null then 'not_whitelisted' else 'inactive' end,
      'email', v_email
    );
  end if;

  insert into public.profiles (
    id, email, full_name, role, scope_level, desa_id, kelompok_id,
    extra_pamong_scope, active_role_mode, is_active, updated_at
  )
  values (
    v_uid, v_email, v_wl.full_name, v_wl.role, v_wl.scope_level, v_wl.desa_id, v_wl.kelompok_id,
    case when v_wl.role in ('pamong', 'super_admin') then null else v_wl.extra_pamong_scope end,
    'primary',
    true,
    now()
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = excluded.full_name,
    role = excluded.role,
    scope_level = excluded.scope_level,
    desa_id = excluded.desa_id,
    kelompok_id = excluded.kelompok_id,
    extra_pamong_scope = excluded.extra_pamong_scope,
    active_role_mode = case
      when excluded.extra_pamong_scope is null then 'primary'
      else public.profiles.active_role_mode
    end,
    is_active = true,
    updated_at = now()
  returning * into v_profile;

  return jsonb_build_object(
    'authorized', true,
    'profile', to_jsonb(v_profile)
  );
end;
$$;

grant execute on function public.sync_my_profile() to authenticated;

-- 2. Tentukan Super Admin Utama berdasarkan akun super_admin paling awal didaftarkan
create or replace function public.get_primary_super_admin_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.user_whitelist
  where role = 'super_admin'
  order by created_at asc, id asc
  limit 1;
$$;

create or replace function public.is_primary_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.get_my_role() = 'super_admin'
    and exists (
      select 1
      from public.user_whitelist w
      where w.id = public.get_primary_super_admin_id()
        and lower(w.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and w.is_active = true
    );
$$;

-- Jaga agar created_at pada user_whitelist tidak bisa dimanipulasi lewat API
create or replace function public.preserve_whitelist_created_at()
returns trigger
language plpgsql
as $$
begin
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists trg_preserve_whitelist_created_at on public.user_whitelist;
create trigger trg_preserve_whitelist_created_at
  before update on public.user_whitelist
  for each row
  execute function public.preserve_whitelist_created_at();

-- 3. Perbarui RLS user_whitelist:
--    - Super Admin Utama tidak bisa dihapus, dinonaktifkan, diturunkan perannya,
--      atau diganti emailnya oleh siapa pun (termasuk Super Admin lain).
--    - Hanya Super Admin Utama yang dapat mendaftarkan, mengubah, atau menghapus akun super_admin lain.
drop policy if exists "whitelist_insert_scoped" on public.user_whitelist;
create policy "whitelist_insert_scoped" on public.user_whitelist
  for insert to authenticated
  with check (
    (
      public.get_my_role() = 'super_admin'
      and (role <> 'super_admin' or public.is_primary_super_admin())
    )
    or (
      public.get_my_role() = 'admin_daerah'
      and (
        (role = 'admin_desa' and (extra_pamong_scope is null or extra_pamong_scope = 'daerah'))
        or (role = 'pamong' and scope_level = 'daerah' and extra_pamong_scope is null)
      )
    )
    or (
      public.get_my_role() = 'admin_desa'
      and desa_id = public.get_my_desa_id()
      and (
        (role = 'admin_kelompok' and scope_level = 'kelompok' and kelompok_id is not null and (extra_pamong_scope is null or extra_pamong_scope = 'desa'))
        or (role = 'pamong' and scope_level = 'desa' and extra_pamong_scope is null)
      )
    )
  );

drop policy if exists "whitelist_update_scoped" on public.user_whitelist;
create policy "whitelist_update_scoped" on public.user_whitelist
  for update to authenticated
  using (
    (
      public.get_my_role() = 'super_admin'
      and (
        (role <> 'super_admin' and id is distinct from public.get_primary_super_admin_id())
        or public.is_primary_super_admin()
      )
    )
    or (
      public.get_my_role() = 'admin_daerah'
      and (role = 'admin_desa' or (role = 'pamong' and scope_level = 'daerah'))
    )
    or (
      public.get_my_role() = 'admin_desa'
      and desa_id = public.get_my_desa_id()
      and (role = 'admin_kelompok' or (role = 'pamong' and scope_level = 'desa'))
    )
  )
  with check (
    (
      id = public.get_primary_super_admin_id()
      and public.is_primary_super_admin()
      and role = 'super_admin'
      and scope_level = 'daerah'
      and is_active = true
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
    or (
      id is distinct from public.get_primary_super_admin_id()
      and (
        (
          public.get_my_role() = 'super_admin'
          and (role <> 'super_admin' or public.is_primary_super_admin())
        )
        or (
          public.get_my_role() = 'admin_daerah'
          and (
            (role = 'admin_desa' and (extra_pamong_scope is null or extra_pamong_scope = 'daerah'))
            or (role = 'pamong' and scope_level = 'daerah' and extra_pamong_scope is null)
          )
        )
        or (
          public.get_my_role() = 'admin_desa'
          and desa_id = public.get_my_desa_id()
          and (
            (role = 'admin_kelompok' and scope_level = 'kelompok' and kelompok_id is not null and (extra_pamong_scope is null or extra_pamong_scope = 'desa'))
            or (role = 'pamong' and scope_level = 'desa' and extra_pamong_scope is null)
          )
        )
      )
    )
  );

drop policy if exists "whitelist_delete_scoped" on public.user_whitelist;
create policy "whitelist_delete_scoped" on public.user_whitelist
  for delete to authenticated
  using (
    id is distinct from public.get_primary_super_admin_id()
    and (
      (
        public.get_my_role() = 'super_admin'
        and (role <> 'super_admin' or public.is_primary_super_admin())
      )
      or (public.get_my_role() = 'admin_daerah' and (role = 'admin_desa' or (role = 'pamong' and scope_level = 'daerah')))
      or (public.get_my_role() = 'admin_desa' and desa_id = public.get_my_desa_id() and (role = 'admin_kelompok' or (role = 'pamong' and scope_level = 'desa')))
    )
  );
