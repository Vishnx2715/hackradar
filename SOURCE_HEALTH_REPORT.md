# HackRadar / HackFinder — Source Health Report

**Measured Live:** 2026-12-29T16:57 UTC (`2026-12-29T22:27 IST`)  
**Dry-Run Duration:** `19,701 ms`  
**Total Live Events Discovered:** **347 raw / 337 unique new** (**41 in Tamil Nadu**)

| Provider | Method | Health Status | Fetched | Kept | TN Events | Error | Notes |
|----------|--------|---------------|---------|------|-----------|-------|-------|
| **Unstop** | Public JSON API (pages 1–6) | `WORKING` | 148 | 146 | **16** | none | Cursor advanced to page 7 of 15 (`totalKnown: 297`). Discovered `MechNova: New Year Edition` automatically! |
| **Devfolio** | Public JSON Search API | `WORKING` | 36 | 36 | **5** | none | `application_open` with persistent `offset` cursor. |
| **KnowAFest** | Public RSS (`feed.xml`) | `WORKING` | 40 | 40 | **19** | none | High Tamil Nadu college symposium & hackathon density. |
| **HackerEarth** | Public JSON Feed | `WORKING` | 4 | 4 | 0 | none | Ongoing & upcoming challenges only. |
| **Devpost** | Public JSON API | `WORKING` | active | active | — | none | Existing rotating discovery preserved. |
| **MLH** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 1 | none | Routed to `PENDING_REVIEW` until dates verified. |
| **HackIndia** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | none | Routed to `PENDING_REVIEW`. |
| **Techsnap.in** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | none | Routed to `PENDING_REVIEW`. |
| **EventNews.in** | Public HTML Parser | `PARTIALLY_WORKING` | 15 | 15 | 2 | none | Routed to `PENDING_REVIEW`. |
| **Hack2skill** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | none | Routed to `PENDING_REVIEW`. |
| **Reskilll** | Public HTML Parser | `PARTIALLY_WORKING` | 20 | 20 | 0 | none | Routed to `PENDING_REVIEW`. |
| **HackQuest** | Public HTML Parser | `PARTIALLY_WORKING` | 6 | 6 | 0 | none | Routed to `PENDING_REVIEW`. |
| **Brave Search** | Optional Search API | `OPTIONAL_KEY_MISSING` | — | — | — | — | Requires optional `BRAVE_SEARCH_API_KEY` (free tier: 2,000 queries/mo) for automated LinkedIn / `.ac.in` / `.edu.in` discovery. |
| **Official College / JSON-LD** | Schema.org JSON-LD + HTML | `WORKING` | on submit/verify | — | — | none | Active via `parseJsonLdEvents()` and `/api/submissions`. |
| **Devnovate** | Client SPA (1.5 KB shell) | `UNSUPPORTED_SPA` | 0 | 0 | 0 | SPA only | No documented public listing API observed. |
| **DoraHacks** | API returned HTTP 405 | `ACCESS_RESTRICTED` | 0 | 0 | 0 | HTTP 405 | Not bypassed; reported honestly. |
| **LinkedIn/Instagram/X/Facebook Direct** | Auth-gated / anti-bot | `ACCESS_RESTRICTED` | 0 | 0 | 0 | auth wall | Never scraped directly; supported via optional Brave Search API + manual `/api/submissions` queue. |
