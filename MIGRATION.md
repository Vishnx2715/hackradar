# Optional migration from Cloudflare D1

Skip this file for a fresh start. Back up D1 and keep the old deployment private while testing. A new Vercel deployment cannot read old Cloudflare cookies or private data automatically. Choose one method per account.

## Simple transfer using the dashboard

1. In the old app, use the profile menu to export data. Inspect the JSON privately. If you used a version with one shared workspace, separate every person's information before restoring it.
2. Set up the Vercel version and register with your invitation code. Under your own account, open **Restore data**, choose your JSON and review counts. Restore replaces the destination board. Export any existing destination data first.
3. Confirm profile, events, notes, saved items, members and project rosters. This method moves the board only. Use the new account password.

## Keep a verified account and its existing password

Use only for accounts you independently verified. Earlier signup accepted unverified email addresses. Run this before registering that account in Supabase. The optional importer accepts the earlier HackRadar D1 user format with all four profile fields. It refuses duplicate account IDs or emails and never imports sessions, reviewer permissions, rate limits, shared feed records or the old shared team board.

1. In D1 Studio identify the verified account's UUID. From the **old Cloudflare project** export only this account with Wrangler. Replace DATABASE_NAME and OWNER_UUID. Store the output outside both repositories. The export contains a password hash and private data. Never commit or share it.

```sh
npx wrangler d1 execute DATABASE_NAME --remote --json --command "SELECT u.id,u.email,u.name,u.role,u.college,u.team,u.password_hash,u.created_at,b.id AS board_id,b.payload FROM users u LEFT JOIN boards b ON b.id = 'user:' || u.id WHERE u.id = 'OWNER_UUID'" > ../account.d1.json
```

2. Ensure the file is plain UTF-8 JSON. In the **new project** install dependencies and set DATABASE_URL in .env.local to your new database. Run validation first.

```sh
npm run db:import -- ../account.d1.json OWNER_UUID
```

3. If the account and expected board are confirmed, commit the transfer.

```sh
npm run db:import -- ../account.d1.json OWNER_UUID --apply
```

The write is transactional. A collision fails without overwriting an existing account. A missing personal row imports the login only. Sign in again to upgrade legacy password hashes. If the old data was stored under the shared team key, follow the dashboard method for the verified owner's data after sign-in.

Keep validated backups secure. Remove temporary exports when no longer needed. Review reviewer permissions separately. Retire old deployments or independent schedules only after checking the new site. No infrastructure changes run automatically.
