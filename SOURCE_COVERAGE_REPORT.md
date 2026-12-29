# HackRadar Source Coverage Report

**Audit Date:** 2026-12-26 (IST)  
**Branch / Commit:** `hackradar-v2` @ `b02f0aa`

| Source | Classification | Auto-Discover New? | Verifies Existing? | Implementation Evidence | Notes / Limitations |
|--------|----------------|--------------------|--------------------|-------------------------|---------------------|
| **Devpost** | `WORKING` | **YES** | **YES** | `app/feed.ts` (`endpoint = "https://devpost.com/api/hackathons"`), `app/providers.ts` (`candidate()`, `devpost()`, `registrationRules()`) | Only live new-event discovery source. Max 2 pages × 12 items = 24 raw listings/refresh; max 14 verified/refresh; 650-event cap. |
| **Devfolio** | `VERIFICATION_ONLY` | NO | **YES** | `app/providers.ts` (`devfolio()`), `app/feed.ts` (`df` regex), `app/extras.tsx` (link) | Re-checks `/schedule` on hardcoded starter URLs only. Does not discover new Devfolio hackathons. |
| **Unstop** | `SEARCH_SHORTCUT_ONLY` | NO | NO | `app/extras.tsx` (`https://unstop.com/hackathons`), `app/catalog.ts` (6 hardcoded starters) | **Highest-priority gap.** Zero live Unstop API/listing discovery or verification parser. |
| **Major League Hacking (MLH)** | `SEARCH_SHORTCUT_ONLY` | NO | NO | `app/extras.tsx` (`https://www.mlh.com/seasons/2027/events`), `app/catalog.ts` (7 hardcoded starters) | Static shortcut link only. |
| **KnowAFest** | `SEARCH_SHORTCUT_ONLY` | NO | NO | `app/extras.tsx` (`https://www.knowafest.com/`) | Static shortcut link only. |
| **HackIndia** | `SEARCH_SHORTCUT_ONLY` | NO | NO | `app/extras.tsx` (`https://hackindia.xyz/`) | Static shortcut link only. |
| **Official college websites** | `VERIFICATION_ONLY` | NO | **PARTIAL** | `app/providers.ts` (`organizer()`), `app/feed.ts` (hash-change alert) | Only re-checks hardcoded starter URLs (e.g. `makeathon.in`). No discovery. |
| **Techsnap.in** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **EventNews.in** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **HackerEarth** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **Hack2skill** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **Reskilll** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **HackQuest** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **DoraHacks** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **Devnovate** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **AllEvents** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **Eventbrite** | `NOT_IMPLEMENTED` | NO | NO | None | Not configured anywhere. |
| **Luma** | `VERIFICATION_ONLY` | NO | NO | `app/catalog.ts` (1 hardcoded starter `bridge`) | No Luma discovery or parser. |
| **AICTE / Smart India Hackathon / IIC** | `NOT_IMPLEMENTED` | NO | NO | None | No government innovation portal integration. |
| **LinkedIn (posts/events)** | `NOT_IMPLEMENTED` | NO | NO | None | Requires permitted search API (e.g. Brave Search API) or user-submitted post URLs; never scrape behind login. |
| **Instagram / Facebook / X** | `NOT_IMPLEMENTED` | NO | NO | None | Access-restricted/auth-walled without official APIs or search index. |
| **Reddit / Public Telegram** | `NOT_IMPLEMENTED` | NO | NO | None | Public RSS/search feasible as Phase 02C+ candidates. |

**Summary:** **1** source auto-discovers new events (`Devpost`), **2** verify existing hardcoded URLs only (`Devfolio`, `official organizer pages`), **4** are external search shortcuts only (`Unstop`, `MLH`, `KnowAFest`, `HackIndia`), and **17+** requested platforms are `NOT_IMPLEMENTED`.
