-- Minimal Supabase auth shim for a plain PostgreSQL test database.
--
-- The Step 5 and Step 9 suites need only Postgres plus the few Supabase objects
-- the migration references: the `auth` schema, `auth.users`, `auth.uid()`, and the
-- client roles that RLS policies are granted to. Running the whole Supabase stack
-- to get them makes the gate fragile — it depends on the API gateway, storage,
-- and edge runtime, none of which these suites touch.
--
-- This is for local and CI test databases only. Real environments get these
-- objects from Supabase itself. It intentionally lives outside `supabase/tests`;
-- `supabase test db` treats every SQL file in that directory as a pgTAP suite.

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now()
);

-- RLS policies call this; in tests the request context is set per connection.
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    create role supabase_admin nologin noinherit bypassrls;
  end if;
end
$$;

-- The migration configures a private Storage bucket (Step 4). Only the row shape
-- matters here; Storage itself is exercised by its own suite against the real
-- Supabase stack.
create schema if not exists storage;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  created_at timestamptz not null default now()
);

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema storage to anon, authenticated, service_role;
