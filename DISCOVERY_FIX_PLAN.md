# HackRadar Discovery Fix Plan

**Status:** Proposal only — awaiting approval before modifying any source code.  
**Target Stack:** Existing Vercel + Supabase + React 19 + TypeScript (zero paid infrastructure required for P0/P1).

---

## Priority P0 — Discovery Gaps (Completely Missing Sources)

### P0.1: Add Unstop Public Discovery Adapter (`unstop:discovery`)
- **Root cause:** Unstop is only a static `<a href>` shortcut in `app/extras.tsx`.
- **Fix:** Add a modular provider adapter (`app/providers/unstop.ts`) querying permitted public Unstop listing API/pages for `hackathons`, `ideathons`, and `innovation-challenges` (with pagination, online/offline/hybrid filters, Tamil Nadu & India priority, and strict separation of registration vs submission deadlines).
- **Cost:** `$0/month` (permitted public endpoints; graceful backoff/restricted handling on HTTP 403/429).
- **Effort:** Medium (1–2 focused phases).

### P0.2: Add Devfolio Public Discovery Adapter (`devfolio:discovery`)
- **Root cause:** `app/providers.ts` (`devfolio()`) only verifies hardcoded starter URLs; it never discovers new events.
- **Fix:** Add discovery fetching of public Devfolio open/upcoming India hackathon listings, feeding directly into the existing `collect()` → `verification.ts` → `conflicts.ts` → `deduplication.ts` pipeline.
- **Cost:** `$0/month`.
- **Effort:** Small–Medium.

---

## Priority P1 — Valid Hackathons Silently Missed

### P1.1: Add Permitted Public Search Discovery (Tamil Nadu + LinkedIn + `.edu.in`/`.ac.in`)
- **Root cause:** LinkedIn, Instagram, college symposiums, and TN Police / government hackathons cannot be scraped directly (auth/anti-bot restrictions).
- **Fix:** Add an optional search-API provider adapter (e.g., **Brave Search API** free tier — 2,000 queries/month — behind an env var `SEARCH_API_KEY`) executing date-aware queries (`site:linkedin.com/posts "hackathon" "Tamil Nadu"`, `site:edu.in "hackathon" "2027"`, etc.). Route results strictly into `cache.pending` (`PENDING_REVIEW`) — NEVER auto-publish social posts without finding/confirming the official organizer or registration page!
- **Alternative ($0 zero-key):** Add a **"Submit Event URL / Social Post"** flow for authenticated team members that submits directly into the reviewer queue.
- **Cost:** `$0/month` (Brave free tier or user-submitted queue).

### P1.2: Add MLH 2027 & KnowAFest / HackIndia Adapters
- **Root cause:** Currently static shortcut links in `app/extras.tsx`.
- **Fix:** Implement lightweight adapters honoring `robots.txt` and rate limits, reusing existing `SourceState` freshness and exponential backoff.

### P1.3: Relax Over-Strict Candidate Drop Filters in `app/providers.ts`
- **Root cause:** `candidate()` discards valid hybrid/virtual/TBD-location events, and `devpost()` drops events missing exact eligibility text instead of showing them as `PARTIALLY_VERIFIED` / `PENDING_VERIFICATION`.
- **Fix:** Allow verified partial listings into `PENDING_VERIFICATION` / review queue with explicit `"Unknown"` labels instead of silently dropping them.

---

## Priority P2 — Throughput & Schema Completeness

### P2.1: Retain `organizer` / `providerId` / `sourceListingId` in `app/data.ts` Schema
- **Root cause:** Currently `schema.shape.events.element` drops `organizer`, lowering cross-platform duplicate detection accuracy.
- **Fix:** Add optional `organizer`, `providerId`, `sourceListingId`, `edition` fields to `app/data.ts` schema (backward-compatible).

### P2.2: Increase Per-Refresh Throughput Safely Within Vercel 60s Limit
- **Current limit:** `jobs = [1, nextPage]` (24 listings/refresh), `queue.slice(0, 14)`, `events.size >= 650`.
- **Fix:** Raise per-source budget and cap with configurable constants once multi-provider rotation is live, keeping existing `budgetMs` + `deferred` handling intact.

---

## Priority P3 — Optional Enhancements
- **Scheduled refresh:** Only if later upgraded off Hobby/no-cron constraints; keep current visit/login-triggered 12h smart refresh otherwise.
- **Browser E2E tests:** Install `@playwright/test` + Chromium in a clean dev environment to verify desktop + mobile viewports.

---

## Cost Summary
| Option | Monthly Cost | Key Notes |
|--------|--------------|-----------|
| Unstop + Devfolio + MLH + User-submitted URL queue | **$0/mo** | Works within existing Vercel + Supabase free tier |
| + Brave Search API (free tier, 2,000 queries/mo) | **$0/mo** | Unlocks indexed LinkedIn / `.edu.in` / TN college discovery |
| Paid search/proxy services (e.g. SerpAPI) | $50+/mo | **Not recommended** for free-tier project |
