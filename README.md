# Grocery Inventory

A web app for tracking groceries and stock levels in a shared household. The app uses Next.js, TypeScript, and Supabase.

## Run locally

Use Node.js 22.13 or later in the Node 22 series, or Node.js 24 LTS. Start Docker before running the local Supabase stack.

Run the following from the repository root.

```sh
npm ci
npx supabase start
```

Copy `.env.example` to `.env.local` if you do not already have one. Use the local API URL and publishable key from `npx supabase status` for `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Set `SUPABASE_SECRET_KEY` to the Supabase secret key for the server-only account email flows. Keep environment values in your local file.

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000).

The product inventory migration installs the shared, read-only category catalog in every environment. It includes common grocery categories and **Other**. Existing categories are kept, and a separate seed file is unnecessary for product setup.

Before upgrading a database with imported products, check that their stock units and quantities match the supported rules. Use whole quantities for **each** and up to three decimal places for **g**, **kg**, **mL**, and **L**. Resolve incompatible values against the source records before applying the migration.

## Household Activity

Activity shows household changes since the viewer signed in as **This session**. It labels older changes **Earlier**. Each entry links to the product’s stock history, including archived products.

The Activity migration imports recorded stock movements with the product names available at migration time. Earlier renames, settings edits, and additions without opening stock had no recorded timestamps and cannot be reconstructed. New changes retain their original names and units.

## Hosted account email setup

Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and the server-only
`SUPABASE_SECRET_KEY` in the hosting environment. The secret key is required for signup
confirmation, confirmation resend, and password reset requests.

Configure Supabase Auth with your app's HTTPS Site URL and SMTP. Use the confirmation,
recovery, and password-change templates under `supabase/templates/`, enable the password-change
notification, and set email OTP expiration to 3,600 seconds. The recovery template must use
the supplied `RedirectTo` URL with the app-issued token. Apply the migrations and templates
before enabling these flows. Users with existing email-confirmation sessions may need to
sign in again.

In staging, verify a resent confirmation, a password reset opened in a different browser,
and receipt of the password-change notice.

## Low-stock digest setup

Apply the reminder migrations and deploy the `reminder-digests` Edge Function to each
Supabase project. The five-minute Cron job calls the function only when both Vault entries
are present. Set `grocery_reminder_project_url` to that project's base URL and
`grocery_reminder_cron_key` to the Supabase secret API key named `reminder_cron`.

Set these Edge Function secrets in each project:

- `REMINDER_ENVIRONMENT` with `staging` or `production`.
- `REMINDER_APP_ORIGIN` with the HTTPS app origin for the same environment.
- `REMINDER_FROM` with a sender on the verified Resend domain.
- `REMINDER_RESEND_API_KEY` with a sending key separate from the Auth SMTP credentials.
- `REMINDER_ALLOWED_RECIPIENTS` with a comma-separated list of approved addresses. Staging
  requires a nonempty list. Production can also use the list during the pilot.
- `REMINDER_DIGESTS_ENABLED` with `true` after verification. Set it to `false` to pause
  digest sends while Auth SMTP continues operating.

Owners confirm the household time zone before members can subscribe. New deliveries
start between 6 and 7 p.m. in that time zone. Temporary failures can retry until midnight.
Each digest includes the full current shopping list. Out-of-stock products show the
suggested purchase when a target exists. Products running low show the quantity left.
Product names and quantities appear in email and in the private delivery payload.
Changes to the displayed list invalidate pending retries.
Before rollout, verify staging allowlist enforcement and the pause control with synthetic
accounts. Inspect Cron runs, the Edge Function outcome counts, and the private
`reminder_deliveries` status and provider ID. Use the Resend dashboard to check inbox delivery
and bounces. Provider acceptance records queuing at Resend.

## Checks

```sh
npm run lint
npm run typecheck
npm run build
```

The standalone typecheck regenerates route types and uses the resulting validator. Production builds also check their per-route webpack guards.

## Repository layout

- `src/app/` contains routes, layouts, and route handlers.
- `src/features/` contains feature components and actions.
- `src/lib/` and `src/types/` contain shared tooling and types.
- `public/` contains static assets.
- `supabase/` contains local Supabase configuration and versioned SQL migrations.

## Release rehearsal

Run `bash scripts/check-release.sh` after lint and typecheck with Docker running and ports
3000 and 55320–55329 free. Stop any local Next.js server first. The script replaces
`.next`, creates a separate temporary Supabase project, replays all migrations on an
empty database, builds the app with that project's keys and runs every integration test
against the production server and local mail inbox. It raises Auth rate limits only in
the disposable copy. It removes that stack on exit. Rebuild before using `npm start`
with your regular database. For local troubleshooting use `bash scripts/check-release.sh --webpack`.

To check signed-in search, filters, and list and grid views at mobile and desktop widths, run
`CHECK_CHROME=1 bash scripts/check-release.sh` with Google Chrome installed.
Playwright Core uses the local browser and the disposable household.

GitHub Actions runs these checks on pushes, pull requests and manual dispatch with
Node 24. The checks run without hosted credentials.

### Automatic staging deployments

After a push to `develop` passes the release job, the staging job builds the tested
commit on Vercel. Deployments run one at a time and skip superseded commits before
upload and again before switching the staging URL. Pull requests, manual runs and other branches run checks only.

- In GitHub Settings → Environments, restrict `staging` to the `develop` branch.
  Add `VERCEL_TOKEN` as an environment secret with the narrowest available access
  to the staging team. Rotate it there before expiry. Review changes to the
  workflow before pushing to `develop`, since that branch can use the credential.
- The team and project IDs in `.github/workflows/ci.yml` pin the target to
  `grocery-staging`. Vercel's `--prod` assigns that project's stable staging URL.
  Keep the project's Git integration disconnected to avoid duplicate builds.
  Manage app variables in Vercel. Supabase migrations, functions, Auth settings
  and production deployments remain separate.
- Verify the staging job, the deployment's `ciCommit` metadata and the
  [staging login page](https://grocery-staging-pied.vercel.app/login). If the job
  fails after deployment, check the active deployment before retrying. Re-run
  failed jobs on the current push after fixing credentials or transient errors.
- To roll back, pause pushes, check for in-flight deployments and use the Vercel
  dashboard for `grocery-staging` to promote the previous compatible deployment.
  Verify login and household access. Revert or fix the change on `develop` before
  resuming pushes. A rollback does not change the database.

## Release runbook

Use [issue #31](https://github.com/hesam1993/grocery_inventory/issues/31) to track the
release. Record the commit SHA, CI run, environment, date, tester, expected and actual
result, redacted evidence and unresolved blockers for each gate. Keep addresses,
invitation and recovery links, keys and household data out of the evidence.

### Provision staging and production separately

1. Choose regions near the pilot households. Check service quotas, daily backup and
   isolated restore support. Obtain owner approval before any paid plan. Create
   separate Supabase and Vercel projects per environment with stable HTTPS origins.
   Disable automatic production publishing from Git. Keep signup closed and digests
   paused during setup.
2. On the reviewed SHA, run `npm ci` and sign in with `npx supabase login`.
   Set `PROJECT_REF` to the **staging** project reference and check it against the
   environment record. Use the pinned CLI to preview changes from a dedicated checkout.

   ```sh
   npx supabase migration list --remote="${PROJECT_REF:?}"
   npx supabase db push --remote="${PROJECT_REF:?}" --dry-run
   ```

   Review the migration history and dry run. Stop on unexpected drift. After
   confirming the target and pending changes, apply them in the same shell.

   ```sh
   npx supabase db push --remote="${PROJECT_REF:?}"
   npx supabase migration list --remote="${PROJECT_REF:?}"
   npx supabase functions deploy reminder-digests --remote="${PROJECT_REF:?}"
   ```

3. Follow the hosted email and digest setup above for each project. Verify sender
   DNS in Resend and use distinct credentials per service and environment. Set the
   Auth Site URL to the exact app origin and allow only that origin's invitation
   (`/invitations/*`) and recovery (`/reset-password?token=*`) destinations.
   Enforce approved addresses for **all** staging SMTP delivery using a recipient
   filtering relay before Resend. Test rejection of a controlled unlisted address
   before enabling mail. Configure and test the digest allowlist independently.
4. Set the three app variables above in the matching Vercel project. Build each
   environment separately from the same SHA because public values are embedded
   during build. Verify HTTPS redirects, the destination of auth links, and the
   actual Supabase host in browser requests. Once both recipient controls pass,
   enable staging signup for allowlisted synthetic accounts only.

### Staging acceptance

- Register, verify a matching profile and test confirmation, resend, invalid links,
  login and local logout with a second session still active. Compare known and
  unknown recovery responses and rapid retries. Preview a reset, complete it in a
  second browser, confirm the change notice and reject reused, expired and
  superseded links. Verify recovery cannot access household data. Both old sessions
  must fail through the app and Data API. Check old and new passwords.
- Use an Owner, Member and outsider. Redeem an invitation once, reject replay,
  revoked and expired offers, check last-Owner protection and deny outsider reads
  and writes. Race consumption and restocking across devices, retry a lost response,
  then verify the balance, attributed history, shopping quantities and dashboard count.
- Install and launch standalone on iOS Safari, Android Chrome and desktop Chrome or
  Edge. Check foreground refresh, offline privacy and retry. Remove access on a
  second device while offline and verify reconnect hides private data. Check keyboard
  navigation, visible focus, contrast, announced form errors and a screen reader.
- Check Auth inbox delivery with digests paused. Enable staging digests for approved
  recipients. Verify local 6 p.m. windows across time zones and daylight saving,
  concurrent runs, ambiguous timeouts, stale retries and both opt-outs. Compare Cron
  results, provider IDs and inbox receipts. Record failures separately for each channel.

### Recovery and rollout

- Configure daily production backups. Before launch restore a backup to an isolated
  project with outbound traffic, Cron and mail disabled. Verify migration versions,
  memberships, balances and history against the backup snapshot. Record restore
  duration, recovery point and checks, then retire the isolated copy.
- Route HTTPS outages, repeated Auth or digest failures and missed or failed backups
  to the owner. Rehearse alert delivery. Inspect Vercel errors, Supabase Auth, Cron
  and backup status, and Resend delivery logs. On an incident disable new signups in
  Supabase Auth and pause digests via `REMINDER_DIGESTS_ENABLED=false`. Confirm a
  fresh signup fails and existing users can still recover accounts. Roll Vercel back
  to the last healthy deployment only if compatible with the current schema.
  Otherwise rehearse a forward migration on staging. Recheck access and stock history
  before the owner resumes service.
- After product blockers close, obtain owner sign-off on the exact staging-tested
  SHA. In a fresh shell set `PROJECT_REF` to the separate production project,
  verify it against the production record and repeat the preview and deployment
  steps with signup closed. Enforce a
  pilot email allowlist at Auth signup and verify rejection outside the list.
  Record separate owner approval for the restricted pilot rollout before admitting
  either real household. Have both households register through the restricted flow.
  Household invitations remain a separate membership check.
- Smoke-test production with digests paused, then enable only for approved opted-in
  pilot addresses. Verify scheduled receipt, duplicate prevention and opt-out.
  Record separate evidence from **two households** for signup, recovery, cross-device
  inventory, shopping and digests. Resolve blockers and obtain explicit owner approval
  before opening public signup and lifting pilot delivery restrictions.
