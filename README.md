# HackRadar · Vercel + Supabase

This version runs a React dashboard on Vercel with seven Node.js functions and a private Supabase Postgres schema. Existing HackRadar login, invitation codes, per-account boards, editable teams and separate project rosters remain. Authentication uses HackRadar session cookies backed by Postgres. No Supabase Auth setup or browser database keys are needed.

## Deploy in three steps

### 1. Set up Supabase

Use a new Supabase project or back up an existing project first. In SQL Editor, run these files in order.

1. `supabase/migrations/001_hackradar.sql` creates the private schema and base tables. Running this migration again is safe.
2. `supabase/migrations/002_phase01b_rbac.sql` adds trusted DB-backed RBAC tables (`admins`, `team_memberships`, `project_memberships`). Safe to re-run; never deletes or promotes existing accounts.
3. `supabase/runtime-role.sql` creates a dedicated backend login with limited rights. Run this file once. Save the returned database password privately. This account cannot grant admin or reviewer access.

In **Connect → Transaction pooler**, copy the PostgreSQL URI. Keep the supplied host, project reference, port and database. Replace the username prefix `postgres` with `hackradar_app` and use the password from step 2. The result follows this format.

```text
postgresql://hackradar_app.PROJECT_REF:GENERATED_PASSWORD@POOLER_HOST:6543/postgres
```

Use the exact pooler host from your dashboard. Leave the hackradar schema outside the exposed Data API schemas. The backend uses TLS verification and unnamed parameterized queries. If your connection needs a private CA, set SUPABASE_DB_CA to the certificate supplied by Supabase. Keep certificate verification enabled.

### 2. Configure Vercel

Extract this ZIP into a clean directory. Use the folder containing package.json and vercel.json as the project root. Import the folder through a private Git repository or Vercel CLI. For an existing repo, remove old Worker-specific install and deployment steps. Select **Other** and Node.js 24. Keep build settings from vercel.json. No cron, separate worker, public API key or additional scheduler is required.

Add server-side environment variables before deploying.

- `DATABASE_URL` holds the **transaction pooler** URI above.
- `REGISTRATION_POLICY` controls signup: `invite` (default), `open`, or `disabled`. Existing users can always sign in even when set to `disabled`.
- `SIGNUP_INVITE` holds a long random invitation code (24–128 chars). Required when `REGISTRATION_POLICY=invite`. Missing or short code fails closed for new signups while existing logins continue. Never store or expose it in browser storage.
- `SUPABASE_DB_CA` is optional. It supports a PEM certificate with line breaks or literal `\n` (the public Supabase Root 2021 CA is bundled in `db/supabase-ca.ts`).

To generate your invitation code locally, run the following in a private terminal.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use separate credentials and data for previews. Never expose these values using browser environment prefixes. Redeploy after changing Vercel environment variables. Only the static shell and public assets are accessible before sign-in.

### 3. Launch and verify

Open `/login` on your Vercel URL. Register with the invitation code (when `REGISTRATION_POLICY=invite`) and a password of 8–128 characters containing at least one uppercase letter, one lowercase letter, and one number. Use an existing account instead if you completed the optional migration in MIGRATION.md. Check that saved changes survive reload, another account has a separate board and sign-out revokes access.

Open **Feed activity → Sync now** to refresh early. After a failed check the dashboard may call this button **Check feed**. Confirm the latest attempt, verified count and last successful check. A 200 response alone does not mean providers were reachable. If the feed fails, check Vercel logs and try again after the cooldown.

## Exactly when updates run

- Signing in, opening the signed-in app, returning to a visible tab or reconnecting while visible triggers a freshness check. Saved events render first. The server checks external sources if the shared successful scan is at least 12 hours old or no scan has succeeded.
- There are no scheduled jobs. If no one visits, or the same page stays visible continuously, the next automatic scan waits for the next qualifying visit. When due, the browser requests a separate refresh. Keep the tab open until completion.
- A manual scan bypasses the 12-hour wait. A shared 60-second cooldown limits repeated scans. The countdown appears on the button. A successful manual scan starts a fresh 12-hour window.
- Concurrent visitors share a database lock. A second visitor polls saved results briefly instead of starting another scan. A scan with no verified events leaves the last successful timestamp unchanged. Automatic retries wait at least five minutes after a failed attempt and still require a visit. A reviewer edit never postpones a freshness check.
- Each scan checks a rotating batch. Feed updates are shared. Bookmarks, team details, project notes and deliverables belong to each signed-in account. The app uses IST for published cutoff times and keeps registration and submission windows distinct.

The earlier Cloudflare deployment and any ChatGPT Sites automation are independent. Neither is changed by this ZIP. See MIGRATION.md before retiring an old deployment.

## Local development

Install Node.js 24 and npm. From this directory run the following.

```sh
npm ci
npm run check
npm start
```

With no DATABASE_URL, the development server uses an embedded PostgreSQL database in .local/postgres. It creates .env.local if missing. Use its SIGNUP_INVITE value for local testing. Open http://127.0.0.1:3000/login. Use npm run dev after edits to rebuild. To use a staging Supabase database locally, fill in .env.local using .env.example as a template. The Vercel backend never falls back to local storage.

## Administrator, team & reviewer provisioning

Role in the registration form describes a team responsibility only — it **never** grants platform permissions. There are no hardcoded administrator emails, and signup never promotes the first user. Only the database owner can grant or revoke `admins`, `reviewers`, or initial `team_memberships`. Verify identity independently because signup does not verify email. In Supabase SQL Editor, replace `VERIFIED_ACCOUNT_UUID` with the confirmed UUID:

```sql
-- 1. Confirm account ID
SELECT id, email FROM hackradar.users WHERE email = 'trusted-person@example.org';

-- 2. Grant Platform Administrator access (explicit owner action)
INSERT INTO hackradar.admins(user_id, granted_at, granted_by)
SELECT id, now()::text, 'db-owner' FROM hackradar.users WHERE id = 'VERIFIED_ACCOUNT_UUID'
ON CONFLICT DO NOTHING;

-- 3. Grant active Team Membership (owner or member)
INSERT INTO hackradar.team_memberships(user_id, role, status, updated_at)
SELECT id, 'owner', 'active', now()::text FROM hackradar.users WHERE id = 'VERIFIED_ACCOUNT_UUID'
ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, status = 'active', updated_at = excluded.updated_at;

-- 4. Optional: grant Catalog Reviewer access separately from Admin
INSERT INTO hackradar.reviewers(user_id)
SELECT id FROM hackradar.users WHERE id = 'VERIFIED_ACCOUNT_UUID'
ON CONFLICT DO NOTHING;
```

To revoke access, delete that ID from `hackradar.admins` / `hackradar.reviewers`, or set `status = 'removed'` in `hackradar.team_memberships` / `hackradar.project_memberships`. Reviewers use authenticated GET and POST requests at `/api/review`. Check official pages independently, submit one confirmed record at a time, and reload the queue on conflict. This private edition has no self-service password recovery or email verification.

### Phase 01B Rollback
Code changes can be reverted cleanly with `git revert`. If you need to roll back the additive schema migration, existing tables and data remain intact:

```sql
DROP TABLE IF EXISTS hackradar.project_memberships, hackradar.team_memberships, hackradar.admins;
```

## Your workspace

- Set a name, role, email, college and optional team name in Edit profile. Use Manage team to maintain a reusable member directory. Existing project rosters are independent copies. Use Plan registration to select participants or add guests. Your name appears in the picker when set. The app provides team-size guidance and can copy participant details. Submit entries yourself through each organizer.
- Add event requires personal confirmation, a registration URL, name, theme, format, start date and registration status. In-person and hybrid events require a location. Fill only known facts. Official listings and personally confirmed records have separate filters. Name and URL checks suppress duplicate editions. Missing fields stay missing.
- The deadline filter uses registration, falling back to submission if only that cutoff is published. Review the exact deadline type in the comparison table or details. No cutoff time means the date remains current through that day in IST.
- Project deadlines, tasks, notes and assignees are private planning choices. Automatic updates do not revise them. Changes to sourced event facts can replace manual edits on later checks. Bookmarks, categories and private notes are retained. Concurrent board edits use version checks. Copy any pending edits before reloading after a save conflict.

## Sources and limits

- Devpost discovery scans the first page and another rotating page, advancing up to page 60. The server only follows constrained official event URLs. It requires corroborating registration, title, format, eligibility, public access and interpretable dates for new entries. Known conflicts are excluded. It does not treat a submission cutoff as registration. Selected shared registration cutoffs are checked against dated rules.
- Devfolio schedule parsing requires a complete Kolkata timetable. Supported organizer pages can supply explicit deadlines and closures. A change in relevant organizer text may prompt review instead of an automatic edit. MLH, KnowAFest, HackIndia and other directory links are research shortcuts. There is no automatic discovery of all events on those sites. Custom personal URLs are never fetched by the server.
- The public cache and private board are separate PostgreSQL records. Source outages keep earlier verified data and are shown as unavailable. Held back counts include pages that could not be parsed. Recheck fees, terms, prizes and eligibility before applying. Organizers can change text, remove pages, block requests or announce changes elsewhere. The tracker cannot guarantee instantaneous or worldwide coverage.

The starter list is a snapshot from December 2026. Live provider results depend on connectivity and source access. Check organizer pages directly before submitting.

[Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js)
