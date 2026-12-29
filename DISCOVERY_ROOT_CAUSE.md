# HackRadar / HackFinder — Discovery Root Cause Analysis

**Audit Date:** 2026-12-29 (IST)  
**Target Codebase:** Original HackRadar/HackFinder (`d:\HACK\HackRadar-Vercel-Supabase`, NOT any 3.1.0 redesign branch)  
**Local Branch:** `hackradar-v2` @ `b02f0aa` (+ uncommitted discovery upgrades)  
**Remote Deployed Branch:** `origin/main` @ `d831a85` (`Measure active nav button for pixel-perfect responsive pill glide`)

---

## 1. Exact Root Cause Why `MechNova: New Year Edition` Was Missing

`MechNova: New Year Edition` (ASME VIT Chennai Student Section, `unstop-1894842`) was **live, public, and open on Unstop** starting `2026-12-27T15:30:00+05:30` (registration deadline `2027-01-06T12:00:00+05:30`, hybrid, 1–5 members, free).

**Direct evidence from Unstop public API (`2026-12-29T22:25 IST`):**
- Listing ID: `1894842`
- URL: `https://unstop.com/hackathons/mechnova-new-year-edition-vellore-institute-of-technology-vit-chennai-1894842`
- Pagination position: **Page 2** of Unstop's `open` hackathons (`per_page=20`, total `297` open hackathons across `15` pages)

### Why it was missing on the deployed app (`origin/main` @ `d831a85`):
1. **Primary Root Cause — No Unstop discovery adapter existed:** In `origin/main`, the only live new-event discovery source was **`https://devpost.com/api/hackathons`**. `Unstop`, `Devfolio`, `MLH`, `KnowAFest`, and `HackIndia` were either static `<a href>` shortcut links (`app/extras.tsx`) or verification-only for hardcoded starter URLs (`app/catalog.ts`). MechNova was **never discovered**.
2. **Secondary Bug Found & Fixed During Audit — Unstop `address_with_country_logo.country` object & `isPaid` field:**
   - Unstop's live API returns `country` as an object (`{ id: 94, name: "India", alpha_2: "in" }`), not a plain string.
   - Unstop's live API signals free/paid via `isPaid: false`, not only inside `details`.
   - Both bugs are now fixed in `app/discovery.ts`, along with reading `row.filters` (`type === "eligible"`) when `regnRequirements.eligibility` is generic.
3. **Deployment Gap:** The local discovery fixes on `hackradar-v2` have **not yet been pushed to `origin/main`**, so the live hosted Vercel deployment still runs `d831a85` (Devpost-only) until you approve deployment.

## 2. General Root Causes Affecting All Missing Hackathons
- **Single live source (`Devpost`)** capped at 2 pages (24 raw items/refresh) and 14 new candidates verified/refresh.
- **No Unstop, Devfolio, KnowAFest, HackerEarth, MLH, HackIndia, Techsnap, EventNews, Hack2skill, Reskilll, or HackQuest discovery.**
- **No permitted search adapter or URL submission queue** for LinkedIn, Instagram, `.ac.in`/`.edu.in`, and college symposiums.
- **Over-strict `candidate()` filters** dropped valid hybrid/virtual/TBD locations in `app/providers.ts`.
- **Schema omitted `organizer`, `providerId`, `sourceListingId`, `edition`, `officialUrl`, `verificationStatus`.**
- **Rigid 650-event storage cap** in `app/feed.ts`.
