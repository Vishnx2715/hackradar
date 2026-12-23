# Release checks

Use Node 24. Run `npm ci` and `npm run check` from the folder with `package.json`. This checks TypeScript, builds the frontend, and runs automated tests with disposable PGlite data. Tests do not need Supabase credentials or a network connection after installation.

## Phase 01B Security & Privacy Checks
- Trusted DB-backed RBAC (`hackradar.admins`, `hackradar.reviewers`, `hackradar.team_memberships`, `hackradar.project_memberships`) keyed by immutable `user_id`. Zero hardcoded administrator emails.
- Configurable server-side `REGISTRATION_POLICY` (`invite` default, `open`, `disabled`) with constant-time `SIGNUP_INVITE` verification and no auto-joining of private teams.
- Centralized authorization helpers (`app/permissions.ts`) enforced on `/api/board`, `/api/chat`, `/api/hub`, `/api/review`, and `/api/auth/me`.
- Strict data isolation:
  - Personal data (`profile`, `saved`, `notes`, `projects`) stays isolated per account.
  - Team data (`members` directory, `Team General` chat, `vault`, `expenses`, `announcements`, `pinnedChats`) requires active team membership.
  - Project data (event chat, ideas, voting, event notifications) requires approved project membership or project leadership.
  - Sender email addresses are stripped from chat API responses.
  - Audit logs are restricted to Platform Administrators.
- Member removal (`status = 'removed'`) immediately revokes access across chat, hub, notifications, and directory reads.
- Export/restore privacy excludes credentials, sessions, permissions, and invite secrets; restore cannot grant privileges or transfer ownership.

## Manual Verification Required Before Live Traffic
1. Run `supabase/migrations/002_phase01b_rbac.sql` in Supabase SQL Editor as database owner.
2. Explicitly provision your confirmed Platform Administrator `user_id` into `hackradar.admins` and active team members into `hackradar.team_memberships` (no automatic promotion).
3. Configure `REGISTRATION_POLICY` (`invite` recommended) and `SIGNUP_INVITE` (24–128 chars) in Vercel environment variables.
4. No live Vercel project, Supabase account, or remote repository was modified during Phase 01B verification.
