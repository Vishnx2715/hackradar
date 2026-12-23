-- Optional single-use provisioning after 001_hackradar.sql, run by the project owner.
-- Copy the returned password directly to a password manager. Never commit the result.
-- A second run fails safely if this role already exists.
create or replace function pg_temp.create_hackradar_login() returns text
language plpgsql security invoker as $setup$
declare generated text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  execute format('create role hackradar_app login password %L', generated);
  grant usage on schema hackradar to hackradar_app;
  grant select, insert, update (password_hash) on hackradar.users to hackradar_app;
  grant select, insert, delete on hackradar.sessions to hackradar_app;
  grant select, insert, update on hackradar.boards to hackradar_app;
  grant select on hackradar.reviewers to hackradar_app;
  grant select, insert, update, delete on hackradar.rate_limits to hackradar_app;
  -- Backend alone is allowed. The application checks owner IDs and reviewer grants.
  create policy server_users on hackradar.users to hackradar_app using(true) with check(true);
  create policy server_sessions on hackradar.sessions to hackradar_app using(true) with check(true);
  create policy server_boards on hackradar.boards to hackradar_app using(true) with check(true);
  create policy server_reviewers on hackradar.reviewers for select to hackradar_app using(true);
  create policy server_limits on hackradar.rate_limits to hackradar_app using(true) with check(true);

  -- Phase 01B RBAC tables (idempotent when run after 002_phase01b_rbac.sql).
  if exists (select 1 from information_schema.tables where table_schema = 'hackradar' and table_name = 'admins') then
    grant select on hackradar.admins to hackradar_app;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'hackradar' and tablename = 'admins' and policyname = 'server_admins'
    ) then
      create policy server_admins on hackradar.admins for select to hackradar_app using(true);
    end if;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'hackradar' and table_name = 'team_memberships') then
    grant select, insert, update on hackradar.team_memberships to hackradar_app;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'hackradar' and tablename = 'team_memberships' and policyname = 'server_team_memberships'
    ) then
      create policy server_team_memberships on hackradar.team_memberships to hackradar_app using(true) with check(true);
    end if;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'hackradar' and table_name = 'project_memberships') then
    grant select, insert, update on hackradar.project_memberships to hackradar_app;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'hackradar' and tablename = 'project_memberships' and policyname = 'server_project_memberships'
    ) then
      create policy server_project_memberships on hackradar.project_memberships to hackradar_app using(true) with check(true);
    end if;
  end if;
  return generated;
end;
$setup$;
select pg_temp.create_hackradar_login() as database_password;
