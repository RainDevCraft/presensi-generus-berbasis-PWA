-- ============================================================================
-- Migrasi v3: Dukungan 1 Akun 2 Peran (Admin merangkap Pamong / Switch Role)
-- Jalankan skrip ini di Supabase SQL Editor untuk database yang sudah ada.
-- ============================================================================

-- 1. Tambah kolom peran tambahan Pamong pada user_whitelist & profiles
alter table public.user_whitelist
  add column if not exists extra_pamong_scope text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'user_whitelist_extra_pamong_scope_check'
  ) then
    alter table public.user_whitelist
      add constraint user_whitelist_extra_pamong_scope_check
      check (extra_pamong_scope is null or extra_pamong_scope in ('daerah', 'desa'));
  end if;
end $$;

alter table public.profiles
  add column if not exists extra_pamong_scope text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_extra_pamong_scope_check'
  ) then
    alter table public.profiles
      add constraint profiles_extra_pamong_scope_check
      check (extra_pamong_scope is null or extra_pamong_scope in ('daerah', 'desa'));
  end if;
end $$;

alter table public.profiles
  add column if not exists active_role_mode text not null default 'primary';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_active_role_mode_check'
  ) then
    alter table public.profiles
      add constraint profiles_active_role_mode_check
      check (active_role_mode in ('primary', 'pamong'));
  end if;
end $$;

-- 2. Perbarui helper RLS agar mengikuti mode peran aktif user (primary / pamong)
create or replace function public.get_my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when active_role_mode = 'pamong' and extra_pamong_scope is not null then 'pamong'
    else role
  end
  from public.profiles
  where id = auth.uid() and is_active = true;
$$;

create or replace function public.get_my_scope_level()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when active_role_mode = 'pamong' and extra_pamong_scope is not null then extra_pamong_scope
    else scope_level
  end
  from public.profiles
  where id = auth.uid() and is_active = true;
$$;

-- 3. Perbarui sync_my_profile() untuk menyinkronkan extra_pamong_scope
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

-- 4. RPC untuk switch peran 1 klik bagi akun yang memiliki peran tambahan Pamong
create or replace function public.switch_my_role_mode(p_mode text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;

  if p_mode not in ('primary', 'pamong') then
    raise exception 'Mode peran tidak valid.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_uid and is_active = true;

  if not found then
    raise exception 'Akun pengguna tidak aktif.';
  end if;

  if p_mode = 'pamong' and (v_profile.extra_pamong_scope is null or v_profile.role in ('pamong', 'super_admin')) then
    raise exception 'Akun ini tidak memiliki peran tambahan Pamong.';
  end if;

  update public.profiles
  set active_role_mode = p_mode,
      updated_at = now()
  where id = v_uid
  returning * into v_profile;

  return to_jsonb(v_profile);
end;
$$;

grant execute on function public.switch_my_role_mode(text) to authenticated;

-- 5. Pastikan hierarki whitelist menjaga siapa yang boleh memberi peran tambahan Pamong
drop policy if exists "whitelist_insert_scoped" on public.user_whitelist;
create policy "whitelist_insert_scoped" on public.user_whitelist
  for insert to authenticated
  with check (
    public.get_my_role() = 'super_admin'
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
    public.get_my_role() = 'super_admin'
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
    public.get_my_role() = 'super_admin'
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
