# Changelog

## 3.1.0 — 2026-12-20 (Phase 1 Platform Upgrade)

### Added
- **Shared Admin Sync:** Admin edits to events and team directory now sync to all registered users via `shared-workspace-v1` (non-admins stay read-only for events/team with `403` enforcement).
- **Team & Event Chat (`/api/chat`, `Chat` tab):** Shared Team General group chat plus per-hackathon event channels with auto-polling, Lead badge, IST timestamps, rate limiting, and author/admin deletion.
- **Team Hub (`/api/hub`, `Hub` tab):**
  - **Admin / Member Overview & My Next 7 Days** with real KPI cards, overdue tasks, feed health, IST countdowns, and saved-event schedule conflict detection.
  - **Team Announcements** (admin posts/deletes; everyone reads).
  - **Participation Requests:** `Interested` button inside every event modal; admin approves/declines requests in Hub.
  - **Ideas & Voting:** Submit ideas per event, 1 vote per member per idea, admin finalizes winning idea.
  - **Team Knowledge Vault:** Shared resource links (PPT templates, previous projects, code, abstracts, certificates, design assets, registration docs).
  - **Expense Tracker:** Track registration fees, travel, accommodation, food, other, and prize money with accurate Spent / Prize / Net totals.
  - **Admin Activity Log:** Server-recorded audit trail (visible only to admin).
- **Submission Readiness Tracker:** Automatic completion percentage bar inside Project Editor.
- **Availability Tracker:** Status selector (`Available`, `Busy with exams`, `Already participating`, `Available for online events only`, `Unavailable`) added to profile and member schema.
- **Account Security:** Added `POST /api/auth/logout-all` (**Sign out all devices**) and `POST /api/auth/password` (**Change password** with session rotation).
- **Profile / Resume Fields:** Personal details (phone, location, education) and resume fields (bio, skills, experience, GitHub, LinkedIn, portfolio, resume link).
- **Calendar Export & Registration Packet:** Google Calendar link, RFC 5545 `.ics` download (IST → UTC), and full registration packet clipboard copy.
- **Dark Mode & Mobile PWA:** Theme toggle persisted in `localStorage` + `public/manifest.json`.
- **Manage Team Table View:** Wide searchable table with inline add, edit, and remove.

### Fixed
- **Restore file size mismatch:** Client-side limit updated from `2 MB` to `1.4 MB` to match `PUT /api/board`.
- **Team-size filter:** Unrestricted events (blank / "No limit" / "Any") are no longer hidden when filtering by team size.
- **Supabase TLS verification:** Bundled public **Supabase Root 2021 CA** in `db/supabase-ca.ts` keeping `rejectUnauthorized: true`.

### Phase 2 (Requires External Services / Future Migration)
- **Email verification & password recovery:** Requires connecting an email provider (e.g., Resend / SMTP credentials).
- **Binary PDF/PPT file uploads:** Requires creating a private Supabase Storage bucket and configuring signed URLs (Knowledge Vault currently supports validated `https://` links).
- **Normalized relational schema migration:** Optional future migration away from JSON workspace rows in `hackradar.boards`.
- **Additional external scrapers:** Unstop, MLH, KnowAFest, and HackIndia remain research shortcuts to avoid violating anti-bot / ToS restrictions.
