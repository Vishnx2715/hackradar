# HackRadar / HackFinder — Deployment & Rollback Instructions

## 1. Environment Variables
- **Required new variables:** **None** (`$0/month` default on existing Vercel + Supabase free tier).
- **Optional free-tier variable:** `BRAVE_SEARCH_API_KEY` (2,000 queries/month free tier) to enable automated indexed LinkedIn / `.ac.in` / `.edu.in` / Tamil Nadu search discovery routed strictly into `PENDING_REVIEW`.

## 2. Database Changes
- **Migrations required:** **None.** All new discovery fields (`organizer`, `providerId`, `sourceListingId`, `edition`, `officialUrl`, `verificationStatus`, `cursors`, `submissions`) are backward-compatible optional JSON fields inside the existing `hackradar.boards` row (`public-feed-v3`).
- Zero destructive migrations. Zero existing user data deleted.

## 3. Exact Deployment Steps (When You Approve)
1. Review local changes:
   ```powershell
   git status
   git diff --stat
   ```
2. Run validation locally:
   ```powershell
   npm run check
   ```
3. Commit on `hackradar-v2` (and merge/push to `main` only when ready):
   ```powershell
   git add app/ api/ scripts/backfill.mjs tests/discovery.test.mjs package.json
   git commit -m "Implement multi-provider discovery (Unstop, Devfolio, KnowAFest RSS, HackerEarth, TN colleges) and MechNova regression fix"
   git push origin hackradar-v2
   ```
4. Once merged to `main`, Vercel automatically deploys `api/discover.ts` and `api/submissions.ts`.
5. After deploy, open HackRadar and click **Sync now** (or wait for the next eligible 12h login refresh) to trigger live multi-provider discovery.

## 4. Rollback Instructions
- **Local rollback (before commit):**
  ```powershell
  git checkout -- app/ package.json
  Remove-Item app/discovery.ts, app/api/submissions/route.ts, api/submissions.ts, scripts/backfill.mjs, tests/discovery.test.mjs -Force
  ```
- **Production rollback (after deploy):** Use Vercel Dashboard → Deployments → promote previous `d831a85` deployment instantly. No database rollback is needed because all new fields are optional.
