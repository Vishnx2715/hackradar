-- Phase 01B additive migration: trusted DB-backed RBAC & membership isolation.
-- Safe to re-run. Does NOT delete, alter, or overwrite existing tables or rows.
-- Run as the project database owner in Supabase SQL Editor AFTER 001_hackradar.sql.
-- Does NOT automatically grant admin privileges or promote any existing user.
begin;

create table if not exists hackradar.admins (
  user_id text primary key references hackradar.users(id) on delete cascade,
  granted_at text not null,
  granted_by text not null default 'db-owner'
);

create table if not exists hackradar.team_memberships (
  user_id text primary key references hackradar.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null default 'active' check (status in ('active', 'removed')),
  updated_at text not null
);
create index if not exists team_memberships_status_idx on hackradar.team_memberships(status);

create table if not exists hackradar.project_memberships (
  event_id text not null,
  user_id text not null references hackradar.users(id) on delete cascade,
  role text not null default 'member' check (role in ('leader', 'member')),
  status text not null default 'approved' check (status in ('pending', 'approved', 'removed')),
  updated_at text not null,
  primary key (event_id, user_id)
);
create index if not exists project_memberships_user_idx on hackradar.project_memberships(user_id);
create index if not exists project_memberships_event_status_idx on hackradar.project_memberships(event_id, status);

revoke all on hackradar.admins from public;
revoke all on hackradar.team_memberships from public;
revoke all on hackradar.project_memberships from public;

alter table hackradar.admins enable row level security;
alter table hackradar.team_memberships enable row level security;
alter table hackradar.project_memberships enable row level security;

-- Revoke access from Supabase Data API roles when present.
do $$
declare r text;
begin
  for r in select rolname from pg_roles where rolname in ('anon','authenticated','service_role') loop
    execute format('revoke all on table hackradar.admins from %I', r);
    execute format('revoke all on table hackradar.team_memberships from %I', r);
    execute format('revoke all on table hackradar.project_memberships from %I', r);
  end loop;
end $$;

-- Grant least-privilege runtime rights to hackradar_app when present.
-- Note: hackradar_app can ONLY SELECT hackradar.admins (cannot self-promote).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'hackradar_app') then
    grant select on hackradar.admins to hackradar_app;
    grant select, insert, update on hackradar.team_memberships to hackradar_app;
    grant select, insert, update on hackradar.project_memberships to hackradar_app;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'hackradar' and tablename = 'admins' and policyname = 'server_admins'
    ) then
      create policy server_admins on hackradar.admins for select to hackradar_app using (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'hackradar' and tablename = 'team_memberships' and policyname = 'server_team_memberships'
    ) then
      create policy server_team_memberships on hackradar.team_memberships to hackradar_app using (true) with check (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'hackradar' and tablename = 'project_memberships' and policyname = 'server_project_memberships'
    ) then
      create policy server_project_memberships on hackradar.project_memberships to hackradar_app using (true) with check (true);
    end if;
  end if;
end $$;

commit;
