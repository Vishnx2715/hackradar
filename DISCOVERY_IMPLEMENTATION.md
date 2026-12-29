# HackRadar / HackFinder — Discovery Implementation Summary

**Date:** 2026-12-29 (IST)  
**Branch:** `hackradar-v2` (baseline `b02f0aa`, local working tree — no push, no deploy, no production DB writes)

## Changes Implemented

| File | Description |
|------|-------------|
| `app/discovery.ts` | Full multi-provider discovery engine: **Unstop** (`hackathons` → `ideathons` → `innovation-challenges` with persistent pagination, `country.name` object parsing, `isPaid` fee extraction, `filters` eligibility parsing), **Devfolio** (`application_open` JSON API with offset cursor), **HackerEarth** (JSON feed), **KnowAFest** (public RSS `feed.xml` + HTML fallback), **MLH**, **HackIndia**, **Techsnap.in**, **EventNews.in**, **Hack2skill**, **Reskilll**, **HackQuest**, optional **Brave Search API** (rolling 30/60/90/180-day queries, zero hardcoded years/months), `TAMIL_NADU_COLLEGES` (25 flagship institutions), `isRelevantEventFormat()` (English + Tamil), `parseJsonLdEvents()`, SSRF-safe `validateSubmittedUrl()`, duplicate guard, and `PROVIDER_REGISTRY`. |
| `app/data.ts` | Backward-compatible optional identity/verification fields (`organizer`, `providerId`, `sourceListingId`, `edition`, `officialUrl`, `discoveredAt`, `lastVerifiedAt`, `verificationStatus`) + all 38 `TAMIL_NADU_DISTRICTS` and `isTamilNaduEvent()`. |
| `app/providers.ts` | Relaxed `candidate()` drops for hybrid, loose virtual/online, and TBD locations; attaches `providerId`, `sourceListingId`, `officialUrl`. |
| `app/feed.ts` | Wired multi-provider adapters into `collect()` with independent `SourceState`, persistent `cursors`, automatic insertion of verified/partial API listings into `cache.events`, `pending_review` routing for unverified/social hits, muted URL protection, cross-provider duplicate detection, and `MAX_CATALOG_EVENTS = 2500` safe retention (pruning oldest closed unprotected events only). |
| `app/api/discover/route.ts` | Exposes `cursors`, `submissionsCount`, and `providerHealth`. |
| `app/api/submissions/route.ts` + `api/submissions.ts` | Authenticated `GET`/`POST` and reviewer-only `PATCH` endpoints for manual URL/social-post reporting with SSRF protection and `409` duplicate rejection. |
| `app/extras.tsx` | Clear headlines distinguishing *"No new hackathons found"*, *"Discovery could not check all sources"*, and *"N new events awaiting verification"*, plus compact **Submit Event URL or Social Post** form inside the existing `Discover` modal. |
| `scripts/backfill.mjs` | Resumable dry-run backfill script generating `VERIFIED_DISCOVERY_RESULTS.json` with live provider stats and MechNova verification (no database writes). |
| `tests/discovery.test.mjs` | 13 regression tests including permanent **MechNova: New Year Edition** Unstop API regression test (zero hardcoding), English/Tamil format classification, TN college registry, SSRF blocking, pagination, auto-insertion, muting, outages, and `/api/submissions` RBAC. |
