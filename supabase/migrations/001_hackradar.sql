-- Run once in the Supabase SQL editor as the project database owner.
-- All tables live outside the public REST schema. No client keys are used.
begin;
create schema if not exists hackradar;
revoke all on schema hackradar from public;

create table if not exists hackradar.users (
  id text primary key,
  email text not null unique,
  name text not null default '',
  role text not null default '',
  college text not null default '',
  team text not null default '',
  password_hash text not null,
  created_at text not null
);
create table if not exists hackradar.sessions (
  token_hash text primary key,
  user_id text not null references hackradar.users(id) on delete cascade,
  expires_at bigint not null,
  created_at text not null
);
create index if not exists sessions_user_idx on hackradar.sessions(user_id);
create index if not exists sessions_expire_idx on hackradar.sessions(expires_at);
create table if not exists hackradar.boards (
  id text primary key,
  revision bigint not null check (revision > 0),
  payload text not null
);
create table if not exists hackradar.reviewers (
  user_id text primary key references hackradar.users(id) on delete cascade
);
create table if not exists hackradar.rate_limits (
  bucket text primary key,
  hits integer not null,
  expires_at bigint not null
);
create index if not exists rate_expiry_idx on hackradar.rate_limits(expires_at);
revoke all on all tables in schema hackradar from public;
alter table hackradar.users enable row level security;
alter table hackradar.sessions enable row level security;
alter table hackradar.boards enable row level security;
alter table hackradar.reviewers enable row level security;
alter table hackradar.rate_limits enable row level security;
-- Supabase API roles may have default grants. Standalone test Postgres lacks those roles.
do $$
declare r text;
begin
  for r in select rolname from pg_roles where rolname in ('anon','authenticated','service_role') loop
    execute format('revoke all on schema hackradar from %I',r);
    execute format('revoke all on all tables in schema hackradar from %I',r);
  end loop;
end $$;
commit;
