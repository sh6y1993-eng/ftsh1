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
-- Idempotent: safe to run more than once.
-- Fail-closed: the final check aborts the WHOLE migration (nothing is changed) if anon, authenticated
-- or PUBLIC still has any access afterwards (e.g. a privilege granted by another role, or one inherited
-- through role membership). Investigate with the read-only queries in docs/SECURITY_AUDIT_2026_12.md.
-- Rollback: supabase/rollback/20261201_profiles_server_only_rollback.sql
-- =============================================================================================
begin;

alter table public.profiles enable row level security;

-- 1) Drop EVERY policy on public.profiles, whatever its name (no hard-coded list).
--    With no policies and RLS enabled, only roles that bypass RLS (service_role, the table owner) see rows.
do $$
declare pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'profiles'
  loop
    execute format('drop policy %I on public.profiles', pol.policyname);
  end loop;
end $$;

-- 2) Table-level privileges (SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER)
revoke all on table public.profiles from anon, authenticated, public;

-- 3) Column-level privileges are separate from table privileges in PostgreSQL: revoke them per column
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

-- 4) The game server keeps full access
grant all on table public.profiles to service_role;

-- 5) Verification: abort (and roll back everything above) unless the table is really closed.
do $$
declare
  problems text[] := '{}';
  r text;
  p text;
  n int;
begin
  -- RLS must be enabled and no policy may remain
  if not (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass) then
    problems := problems || 'RLS is not enabled on public.profiles';
  end if;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename = 'profiles';
  if n > 0 then
    problems := problems || format('%s policy(ies) still exist on public.profiles', n);
  end if;

  -- Effective privileges of the client roles (includes PUBLIC grants and privileges inherited
  -- through role membership, whoever granted them)
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        if has_table_privilege(r, 'public.profiles', p) then
          problems := problems || format('%s still has %s on public.profiles', r, p);
        end if;
      end loop;
      foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] loop
        if has_any_column_privilege(r, 'public.profiles', p) then
          problems := problems || format('%s still has column-level %s on public.profiles', r, p);
        end if;
      end loop;
    end if;
  end loop;

  -- Direct grants to PUBLIC (grantee oid 0) on the table or on any column
  select count(*) into n
  from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  where c.oid = 'public.profiles'::regclass and a.grantee = 0;
  if n > 0 then
    problems := problems || format('PUBLIC still has %s table privilege(s) on public.profiles', n);
  end if;
  select count(*) into n
  from pg_attribute att, aclexplode(att.attacl) a
  where att.attrelid = 'public.profiles'::regclass and att.attacl is not null and a.grantee = 0;
  if n > 0 then
    problems := problems || format('PUBLIC still has %s column privilege(s) on public.profiles', n);
  end if;

  if array_length(problems, 1) > 0 then
    raise exception 'profiles lockdown verification FAILED, nothing was changed: %', array_to_string(problems, '; ');
  end if;
  raise notice 'profiles lockdown verified: no policies, no client privileges';
end $$;

commit;
