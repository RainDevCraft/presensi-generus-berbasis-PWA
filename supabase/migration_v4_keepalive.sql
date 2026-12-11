-- ============================================================================
-- Migrasi v4: Fungsi Keep-Alive Ringan untuk Mencegah Supabase Free Auto-Pause
-- Jalankan skrip ini 1x di Supabase SQL Editor.
-- ============================================================================

create or replace function public.keep_alive()
returns boolean
language sql
security definer
set search_path = public
as $$
  select true;
$$;

grant execute on function public.keep_alive() to anon, authenticated;
