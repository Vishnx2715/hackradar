# Release checks

Use Node 24. Run `npm ci` and `npm run check` from the folder with package.json. This checks TypeScript, builds the frontend and runs 29 automated tests with disposable data. The tests do not need Supabase credentials or a network connection after installation.

## Verified locally

- 17 catalog, import, date conversion, review, deduplication and roster tests.
- 12 API and integration tests cover invitations, login, logout, session expiry, account separation, server-side reviewer grants, URL and body checks, client bundle markers, concurrent requests, manual cooldown, 12-hour timing, source outages and D1 account transfer.
- The refresh test advances the clock to one millisecond before the 12-hour mark and then to the boundary. The earlier visit reuses saved results. The visit at the boundary starts the next batch. Provider fixtures cover both confirmed results and failures.
- Local Chromium checks at 390 and 1440 pixels covered signup, sign-in, saving a profile, reload, feed activity, cooldown and sign-out.
- Vercel's Node builder packaged all seven API functions locally. Anonymous smoke requests returned 401 for protected reads and 405 for unsupported methods.
- A separate local PostgreSQL server tested TLS certificate verification, the restricted runtime role, login, board writes, conflicting revisions, denied review access, concurrent discovery and logout. The portable automated suite uses PGlite for offline testing.

## Check on your deployment

No live Vercel project, Supabase account or remote D1 database was changed. Local checks cannot verify your production environment variables, hosted pooler, network limits, or which provider pages allow requests from your deployment. Check Feed activity after the first sign-in. No new scans run while everyone is away. These checks do not constitute an independent penetration test.
