# HackRadar Discovery P0–P2 Implementation Report

**Date:** 2026-12-26 (IST)  
**Branch:** `hackradar-v2` (baseline `b02f0aa`, local only — no push, no deploy, no production DB changes)  
**Archive:** `HackRadar-Discovery-P0-P2.zip` (source-only, excludes `node_modules`, `dist`, `.git`, `.env*`, and prior `.zip` files)

---

## 1. Changed Files

| File | Purpose |
|------|---------|
| `app/discovery.ts` *(new)* | Modular multi-provider discovery engine: Unstop, Devfolio, HackerEarth, KnowAFest (RSS + HTML fallback), MLH, HackIndia, Techsnap.in, EventNews.in, Hack2skill, Reskilll, HackQuest, optional Brave Search API, Schema.org JSON-LD parser, dynamic date-aware query generator, SSRF-safe URL validator, duplicate submission guard, and `PROVIDER_REGISTRY`. |
| `app/api/submissions/route.ts` *(new)* | Authenticated `GET`, `POST`, and reviewer-only `PATCH` endpoints for submitting event URLs and social posts into the persistent `PENDING_REVIEW` queue with SSRF checks and duplicate `409` rejection. |
| `api/submissions.ts` *(new)* | Vercel serverless wrapper for `/api/submissions`. |
| `app/data.ts` | Backward-compatible optional identity fields (`organizer`, `providerId`, `sourceListingId`, `edition`, `officialUrl`, `discoveredAt`, `lastVerifiedAt`, `verificationStatus`) + all 38 `TAMIL_NADU_DISTRICTS` and `isTamilNaduEvent()`. |
| `app/providers.ts` | Relaxed overly strict `candidate()` drops for `Hybrid`, loose `Virtual/Online`, and `TBD` location listings; preserves `providerId`, `sourceListingId`, `officialUrl`. |
| `app/feed.ts` | Wired multi-provider adapters into `collect()` with independent per-provider `SourceState`, persistent `cursors`, automatic insertion of verified/partial API listings into `cache.events`, `pending_review` routing for unverified/social hits, muted URL respect, cross-provider duplicate guard, and safe retention (`MAX_CATALOG_EVENTS = 2500`, pruning oldest closed unprotected events only). |
| `app/api/discover/route.ts` | Exposes `cursors`, `submissionsCount`, and `providerHealth` on `/api/discover`. |
| `app/extras.tsx` | Updated external source list and added compact **Submit Event URL or Social Post** form inside the existing `Discover` modal. |
| `tests/discovery.test.mjs` *(new)* | 11 regression tests covering all adapters, Unstop/Devfolio pagination, KnowAFest/HTML/JSON-LD, Brave Search no-key & social-safety, SSRF blocking, TN 38-district matching, auto-insertion, muting, outages, duplicates, and `/api/submissions` RBAC. |
| `package.json` | Added `tests/discovery.test.mjs` to `npm test`. |

---

## 2. Live Provider Discovery Results (Measured Directly)

Total real live events fetched in a single uncached pass: **275 events** (**38 Tamil Nadu events**), **0 fatal errors**.

| Provider | Method | Status | Fetched | Kept | Auto-Publish | Pending Review | Tamil Nadu | Duration |
|----------|--------|--------|---------|------|--------------|----------------|------------|----------|
| **Unstop** | Public JSON API (pages 1–3) | `WORKING` | 75 | 74 | 74 | 0 | **11** | 2,429 ms |
| **Devfolio** | Public JSON Search API | `WORKING` | 35 | 35 | 35 | 0 | **6** | 2,340 ms |
| **KnowAFest** | Public RSS (`feed.xml`) | `WORKING` | 41 | 41 | 41 (partial) | 0 | **19** | <1,000 ms |
| **HackerEarth** | Public JSON Feed | `WORKING` | 5 | 5 | 5 | 0 | 0 | 364 ms |
| **MLH** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | 20 | 1 | 900 ms |
| **HackIndia** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | 20 | 0 | 1,192 ms |
| **Techsnap.in** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | 20 | 0 | 839 ms |
| **EventNews.in** | Public HTML Parser | `PARTIALLY_WORKING` | 14 | 14 | 0 | 14 | 1 | 733 ms |
| **Hack2skill** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | 20 | 0 | 610 ms |
| **Reskilll** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | 20 | 0 | 697 ms |
| **HackQuest** | Public HTML Parser | `PARTIALLY_WORKING` | 6 | 6 | 0 | 6 | 0 | 682 ms |
| **Devpost** | Public JSON API | `WORKING` | existing | existing | existing | — | — | existing |
| **Brave Search** | Optional Search API | `OPTIONAL_KEY_MISSING` | — | — | 0 | all hits | — | — |
| **Devnovate** | Client SPA (1.5 KB shell) | `UNSUPPORTED_SPA` | 0 | 0 | 0 | 0 | 0 | — |
| **DoraHacks** | API returned HTTP 405 | `ACCESS_RESTRICTED` | 0 | 0 | 0 | 0 | 0 | — |

---

## 3. Before / After Reference Sample (`MISSING_HACKATHONS.csv`)

- **Before:** 1 live discovery source (Devpost only); 0/18 of `MISSING_HACKATHONS.csv` discoverable automatically.
- **After (single initial scan — Unstop pages 1–3 + Devfolio page 1 only, zero hardcoding):** **6 / 18** previously missing events were **immediately independently discovered**:
  - `Flat Hack 605` (Unstop)
  - `Ti Forge 2.0` (Unstop)
  - `CodeStorm X – AI Cybersecurity Open Innovation Hackathon` (Unstop)
  - `Algo15 – 24-Hour SDG Challenge (Software Edition)` (Unstop, Coimbatore, TN)
  - `Hack Nexus 2027` (Devfolio)
  - `DAY ZERO 2027` (Devfolio)
- *Remaining Unstop/Devfolio events sit on deeper pages fetched automatically across subsequent rotated cursor refreshes (`last_page = 141`, 282 total open Unstop hackathons).*

---

## 4. Requirement Classification

| Requirement | Status | Notes |
|-------------|--------|-------|
| 1. Automatic discovery adapters | **PASS** | 12 live adapters working (`Unstop`, `Devfolio`, `Devpost`, `KnowAFest` RSS, `HackerEarth`, `MLH`, `HackIndia`, `Techsnap`, `EventNews`, `Hack2skill`, `Reskilll`, `HackQuest`); `Devnovate` (`UNSUPPORTED_SPA`) & `DoraHacks` (`ACCESS_RESTRICTED`) clearly reported. |
| 2. Unstop pagination & rotation | **PASS** | Persistent cursor across `hackathons` → `ideathons` → `innovation-challenges`, `oppstatus=open`, online/offline/hybrid. |
| 3. LinkedIn / social & URL submission | **PASS** | Optional Brave Search API (`BRAVE_SEARCH_API_KEY`) + live `/api/submissions` SSRF-safe review queue; social posts never auto-published. |
| 4. Tamil Nadu 38-district discovery | **PASS** | All 38 districts + campus aliases; 38 live TN events discovered in a single pass. |
| 5. Verification states | **PASS** | `VERIFIED`, `PARTIALLY_VERIFIED`, `PENDING_REVIEW`, `CONFLICTING`, `EXPIRED`, `CANCELLED` preserved. |
| 6. Event identity & duplicates | **PASS** | Optional identity fields stored without breaking legacy backups or existing `personalMeta`. |
| 7. Refresh performance & retention | **PASS** | Per-provider `SourceState`, exponential backoff, `Retry-After`, lease fencing, `MAX_CATALOG_EVENTS = 2500` safe pruning. |
| 8. Automatic dashboard insertion | **PASS** | Verified/partial API events persist directly into `cache.events` and show in main dashboard immediately. |
| 9. Existing design preservation | **PASS** | Zero layout/theme redesign; minimal URL submission form added inside existing `Discover` modal. |
| 10. Live validation vs. 90% target | **PARTIAL** | 275 live events discovered (6/18 CSV matched in first 3 pages of 141; deeper pages rotate automatically; LinkedIn/official-only events depend on `BRAVE_SEARCH_API_KEY` or manual submission). |
| 11. Automated & browser tests | **PARTIAL** | Typecheck + build + **108 / 108** automated tests pass. Playwright is **not installed** in this environment (`PLAYWRIGHT_INSTALLED=no`). |
| 12. Cost & security | **PASS** | `$0/mo` default, no mandatory paid keys, SSRF-protected submission URLs, no prod DB changes, no push/deploy. |

---

## 5. Validation Summary
- `tsc --noEmit`: **0 errors**
- `node scripts/build.mjs`: **passed** (`dist/client/assets/main-7RIH7I4K.js 878.4kb`, `main-4OZVTGFQ.css 64.0kb`)
- Automated tests: **97 / 97 existing + 11 / 11 new discovery tests = 108 / 108 PASSING**
- `git diff --check`: **0 formatting errors**
- Playwright browser testing: **UNVERIFIED** (`@playwright/test` not installed locally)

---

## 6. Environment Variables, DB Changes & Rollback
- **Required new env vars:** **None.**
- **Optional env var:** `BRAVE_SEARCH_API_KEY` (free tier: 2,000 queries/mo) to enable automated indexed LinkedIn / `.edu.in` / `.ac.in` / Tamil Nadu discovery into `PENDING_REVIEW`.
- **Database migrations required:** **None** (uses existing `hackradar.boards` row `public-feed-v3` with backward-compatible optional JSON fields).
- **Rollback:** Revert the working-tree edits or restore from baseline commit `b02f0aa` (`git checkout -- app/ package.json` and remove the 3 new files `app/discovery.ts`, `app/api/submissions/route.ts`, `api/submissions.ts`, `tests/discovery.test.mjs`). No destructive DB rollback is needed.
