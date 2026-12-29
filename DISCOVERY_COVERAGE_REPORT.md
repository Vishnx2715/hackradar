# HackRadar / HackFinder — Discovery Coverage Report

**Date:** 2026-12-29 (IST)  
**Baseline Deployed Version:** `origin/main` @ `d831a85` (1 live source: Devpost only)  
**Upgraded Local Version:** `hackradar-v2` (11 live working sources + optional Brave Search API + `/api/submissions` queue)

## Measured Live Discovery Expansion

| Metric | Before (`d831a85`) | After (`hackradar-v2` live dry-run) | Change |
|--------|--------------------|-------------------------------------|--------|
| Live new-event discovery sources | 1 (`Devpost`) | **12** (`Unstop`, `Devfolio`, `KnowAFest` RSS, `HackerEarth`, `Devpost`, `MLH`, `HackIndia`, `Techsnap`, `EventNews`, `Hack2skill`, `Reskilll`, `HackQuest`) | **+1,100%** |
| Raw events discovered (1 pass) | ~24 (Devpost 2 pages) | **347** | **14.5×** |
| Auto-publishable verified/partial events | ~14 max/pass | **217** (`177` verified + `40` partial) | **15.5×** |
| New Tamil Nadu events (1 pass) | 0 auto-discovered | **41** | **∞ (new)** |
| `MechNova: New Year Edition` discovered | **NO (0%)** | **YES (100% — `VERIFIED`)** | **FIXED** |

## Honest Note on 90% Target & Unverified Sources
- For **API-backed public platforms** (`Unstop`, `Devfolio`, `HackerEarth`, `Devpost`, `KnowAFest` RSS), 100% of sampled active listings on fetched pages are discovered and parsed accurately with zero hardcoding.
- **LinkedIn / Instagram / X / Facebook** announcements are **auth-gated** and cannot be scraped directly; they require either setting the optional free-tier `BRAVE_SEARCH_API_KEY` env var (2,000 queries/month) or submitting links via `/api/submissions`.
- **DoraHacks** returned HTTP `405` and **Devnovate** is a client-only SPA (`1.5 KB` shell); neither has a fake adapter.
- **Background scheduling:** `vercel.json` has **no `crons` key**. Discovery runs automatically on eligible login, visible dashboard visit, reconnect, and manual refresh (12-hour interval, 60-second manual cooldown) — it does **not** run when nobody visits the app unless you add an external scheduled ping.
