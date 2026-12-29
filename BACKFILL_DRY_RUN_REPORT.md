# HackRadar / HackFinder — Backfill Dry-Run Report

**Run Timestamp:** `2026-12-29T16:57 UTC` (`22:27 IST`)  
**Mode:** `dry-run` (zero database writes — production Supabase untouched)  
**Command:** `node --import tsx scripts/backfill.mjs`  
**Output Artifact:** [VERIFIED_DISCOVERY_RESULTS.json](file:///d:/HACK/HackRadar-Vercel-Supabase/VERIFIED_DISCOVERY_RESULTS.json)

## Exact Measured Results
- **Execution Duration:** `19,701 ms`
- **Total Raw Listings Discovered:** `347`
- **Unique New Verified (auto-publish to dashboard):** `177`
- **Unique New Partially Verified (auto-publish with clear status):** `40`
- **Unique New Pending Review (HTML/unverified):** `120`
- **Total Unique New Events:** `337`
- **Already Present in 52-Event Starter Catalog:** `10`
- **Cross-Provider Duplicates Filtered:** `0`
- **New Tamil Nadu Events Found:** **`41`**
- **`MechNova: New Year Edition` Found:** **`YES`** (`unstop-1894842`, `Chennai`, `India`, `Hybrid`, `1–5`, `Free`, deadline `2027-01-06 12:00 IST`, `VERIFIED`)

## Resumability
- Saved Unstop pagination checkpoint in output: `page: 7`, `categoryIndex: 0`, `totalKnown: 297`.
- Running additional batches automatically continues from page 7 across all 297 open hackathons, then rotates into `ideathons` and `innovation-challenges`.
- Does **not** overwrite personal bookmarks, notes, categories, projects, or intentionally muted URLs.
