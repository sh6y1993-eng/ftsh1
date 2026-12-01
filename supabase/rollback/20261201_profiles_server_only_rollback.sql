-- ROLLBACK for 20261201_profiles_server_only.sql
-- Restores the access model observed in production on 2026-11-30 (public read/insert/update policies
-- and SELECT/INSERT/UPDATE for anon + authenticated). WARNING: this re-opens the vulnerabilities.
-- Use only if a critical feature breaks, then re-apply the migration after fixing it.
begin;

grant select, insert, update on table public.profiles to anon, authenticated;

drop policy if exists "Allow public insert profiles" on public.profiles;
drop policy if exists "Allow public read profiles" on public.profiles;
drop policy if exists "Allow public update profiles" on public.profiles;
create policy "Allow public insert profiles" on public.profiles for insert with check (true);
create policy "Allow public read profiles" on public.profiles for select using (true);
create policy "Allow public update profiles" on public.profiles for update using (true);

commit;
