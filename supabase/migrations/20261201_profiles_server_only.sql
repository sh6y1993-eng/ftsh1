-- =============================================================================================
-- profiles: server-only access (Fatteshha)
--
-- Why: production currently has three public policies (read/insert/update with USING/WITH CHECK
-- true) and table + column privileges for anon/authenticated. Anyone holding the public anon key
-- could read every player's e-mail and password hash and rewrite any row (coins, hints, progress,
-- password hash), and the game server imported some of those values.
--
-- After this migration only the game server (service_role, which bypasses RLS) can read or write
-- public.profiles. The app does not access this table directly any more (see supabaseClient.ts /
-- realtimeSync.ts). Supabase Auth (auth.users) and Realtime broadcast channels are not affected.
--
-- Data: NO rows are read, changed or deleted. room_cache_* / social_cache_* rows are kept as-is.
-- Idempotent: safe to run more than once. Rollback: supabase/rollback/20261201_profiles_server_only_rollback.sql
-- =============================================================================================
begin;

alter table public.profiles enable row level security;

-- Remove every policy that exposes the table to clients (current production names + earlier ones)
drop policy if exists "Allow public insert profiles" on public.profiles;
drop policy if exists "Allow public read profiles" on public.profiles;
drop policy if exists "Allow public update profiles" on public.profiles;
drop policy if exists "Enable read access for all users" on public.profiles;
drop policy if exists "Enable insert for all users" on public.profiles;
drop policy if exists "Enable update for all users" on public.profiles;
drop policy if exists "Public profiles are viewable by everyone" on public.profiles;
drop policy if exists "Allow anon read profiles" on public.profiles;
drop policy if exists "Allow anon write profiles" on public.profiles;
drop policy if exists "Users can insert their own profile" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;

-- Table-level privileges (SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER)
revoke all on table public.profiles from anon, authenticated, public;

-- Column-level privileges are separate from table privileges in PostgreSQL: revoke them per column
do $$
declare col record;
begin
  for col in
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
  loop
    execute format('revoke all (%I) on table public.profiles from anon, authenticated, public', col.column_name);
  end loop;
end $$;

-- The game server keeps full access
grant all on table public.profiles to service_role;

commit;
