# HackRadar Discovery Audit

**Audit Date:** 2026-12-26 (IST)  
**Branch / Commit Audited:** `hackradar-v2` @ `b02f0aa`  
**Mode:** Strictly read-only audit. Zero source code changes, zero production DB changes, zero deployments.  
**Production DB Limitation:** Direct access to live hosted Supabase production database (`nlajlslvalmdmvrhwhmi`) was not executed in this read-only audit. All catalog comparisons are against the authoritative bundled starter catalog (`initialCatalog()` — 52 events) and actual code paths in the repository.

---

## 1. Executive Summary

**Why so many real hackathons (Unstop, Tamil Nadu, India, LinkedIn) are missing from HackRadar:**

HackRadar currently has **only ONE live new-event discovery source implemented**: `https://devpost.com/api/hackathons` (`app/feed.ts:102`). Every other platform listed in the app (`Unstop`, `Devfolio`, `MLH`, `KnowAFest`, `HackIndia`) is either a **static external `<a href>` shortcut** in `app/extras.tsx` or **verification-only** for URLs already hardcoded in `app/catalog.ts`.

Even within the single working Devpost discovery source:
1. Only **2 pages** are fetched per refresh (`jobs = [1, nextPage]`, capped at **12 items/page = 24 raw listings/refresh**).
2. Only **14 new candidates** are verified per refresh (`queue.slice(0, 14)`).
3. Feed storage has a **650-event hard cap** (`events.size >= 650`).
4. **No background jobs / cron exist** — `vercel.json` configures only `api/discover.ts` (`maxDuration: 60`), so refreshes run only on login / visible tab visit / reconnect / manual click (12-hour freshness interval, 60-second manual cooldown).

---

## 2. End-to-End Data Flow & Drop Points

```
External Source (Devpost API only)
  → app/feed.ts: collect() [jobs = [1, nextPage], slice(0, 12)]
      Drop #1: All non-Devpost platforms (Unstop, Devfolio, MLH, KnowAFest, HackIndia, LinkedIn, etc.) are never queried.
      Drop #2: Devpost pages beyond [1, nextPage] wait across 12-hour visits.
  → app/providers.ts: candidate()
      Drop #3: Rejects invite_only !== false, open_state not in [open, upcoming], non-safePost() URLs, missing themes, hybrid/virtual/TBD location strings, or titles >140 chars.
  → app/feed.ts: plan queue [queue.slice(0, 14), dynamic.slice(0, 8), rotated(fixed, 37 - plan.length)]
      Drop #4: At most 14 newly discovered candidates are verified per refresh; budgetMs (20s) defers overflow.
  → app/providers.ts: devpost() / devfolio() / organizer() + accept()
      Drop #5: Missing required fields (eligibility, submission, submissionTime, start/end, exact mode, "Join hackathon" / "Public" text) sends candidate to cache.pending (NOT Events).
  → app/verification.ts: validateSchedule() + validateEventIdentity()
      Drop #6: Invalid/contradictory dates or edition mismatches stay in review.
  → app/sync.ts: writeCacheIfLeaseOwner() → public-feed-v3
      Drop #7: events.size >= 650 stops accepting new listings.
  → app/api/board/route.ts: GET /api/board
      Drop #8: muted[] events, approved aliases[], and unconfirmed items are excluded from Events.
  → app/page.tsx: Dashboard filter bar
      No default hidden exclusion on verified events, but Tamil Nadu / India / Mode / Deadline filters narrow client view.
```

---

## 3. Sample-Based Discovery Coverage (Audited Public Reference Sample)

| Segment | Eligible Reference Events Found | Present in Bundled Catalog (52) | Missing | Sample Coverage |
|---------|----------------------------------|----------------------------------|---------|-----------------|
| **Unstop** | 13 | 3 (`ASIA Hackathon 2027`, `HackNexus '27`, `AI-Agentathon`)* | 10 | **23.1%** |
| **Tamil Nadu** | 10 | 4 (`HackSprint 3.0`, `DeFy '27`, `AI-Agentathon`, `HackCelerate '27`, `HackNexus '27`)* | 5–6 | **40.0%–50.0%** |
| **Devfolio (India)** | 6 | 3 (`HackSprint 3.0`, `Innerve 11.0`, `HackCelerate '27`) | 3 | **50.0%** |
| **LinkedIn / Annual TN Flagships** | 2 | 0 | 2 | **0.0%** |
| **Overall Audited Missing + Matched Sample** | 22 | 6 | 16 | **27.3%** |

\* *Note: `ASIA Hackathon 2027`, `HackNexus '27`, `AI-Agentathon`, `DeFy '27`, and `ChaiAndCode` are present ONLY because they were manually hardcoded into `app/catalog.ts` — NOT because Unstop discovery fetched them. Sample coverage reflects only the audited public search sample, not guaranteed total platform coverage.*

---

## 4. Refresh Engine Behavior Summary

- **Runs on login / visible dashboard / reconnect?** YES (`app/page.tsx` calls `POST /api/discover`).
- **12-hour interval?** YES (`FRESH_MS = 12 * 60 * 60 * 1000` in `app/timing.ts`).
- **Manual refresh discovers new hackathons?** YES, from **Devpost only** (respecting 60s shared cooldown and provider `Retry-After`).
- **Runs when nobody visits?** NO (zero cron jobs; `vercel.json` has no `crons` key).
- **One successful event hides failures?** NO (fixed in Phase 02B.1 — partial runs return `PARTIAL_SUCCESS`, not 12h `SUCCESS`).
- **Fresh source skipped during partial retry?** YES (fixed in Phase 02B.3.2 & 02B.3.3 follow-up — `devpost:discovery`, `devpost:verify`, `devfolio:verify`, `organizer:verify` enforce `nextEligibleAt` before fetching).
- **Lease fencing against expired worker?** YES (`writeCacheIfLeaseOwner()` in `app/sync.ts`).
