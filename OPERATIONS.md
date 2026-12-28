# Grocery Inventory operations

See the [README](README.md) for local setup, architecture and release checks.

## Upgrading an existing database

Before upgrading a database with imported products, check that their stock units and quantities match the supported rules. Use whole quantities for **each** and up to three decimal places for **g**, **kg**, **mL**, and **L**. Resolve incompatible values against the source records before applying the migration.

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

## Google sign-in

1. Apply migrations through `20261228101000_pilot_signup.sql` before enabling the provider. Keep signup closed during setup. Google must be the only enabled OAuth provider. The database checks the session's OAuth method and a verified Google identity matching the account email. Review that check before adding other providers.
2. Follow [Supabase's Google setup](https://supabase.com/docs/guides/auth/social-login/auth-google). Configure consent and a separate Google Cloud **Web application** client per environment. Limit scopes to openid, email and profile. Add designated testers when using Google's testing mode. Register the app origin as an authorized JavaScript origin and the Supabase callback as Google's authorized redirect URI. In Supabase Auth set Site URL to the app origin and add the exact app callback to Redirect URLs.

| Environment | Google redirects to Supabase | Supabase redirects to the app |
|---|---|---|
| Local | `http://127.0.0.1:54321/auth/v1/callback` | `http://127.0.0.1:3000/auth/google` |
| Staging and production | `https://<project-ref>.supabase.co/auth/v1/callback` | `https://<app-host>/auth/google` |

3. Use the actual callback shown by the matching Supabase project. Store the client ID and secret in its Google provider settings. For local credentials see [README](README.md#optional-google-sign-in). Keep secrets out of client variables and Git. Configure log redaction for auth query strings, invitation path tokens and cookies at the hosting layer.
4. Before permitting restricted registration, populate `private.pilot_signup_emails` with approved lowercase addresses via the SQL editor. Enable **Authentication → Hooks → Before User Created** using `public.check_pilot_signup`. An empty list denies all new users while the hook is active. Keep email confirmation enabled. Test the hook for both methods independently of SMTP filtering. Removing a pilot address does not revoke an existing account. Leave the hook enabled until public signup has separate approval.
5. Enable Google in Supabase. Set the server variable `GOOGLE_AUTH_ORIGIN` to the exact app origin without a trailing slash and redeploy. The app checks Supabase provider availability before offering or starting Google sign-in. Test staging first. Obtain separate owner approval before activating production.

### Google acceptance and rollback

- While signup is closed, verify existing linked users can sign in and new accounts are refused. During restricted signup, check an approved new Google account skips email confirmation, uses its Google name and reaches household setup. Check an unlisted address fails through both methods even with an invitation.
- Sign in with Google using a verified password account's email. Compare user ID, profile name, membership, history and preferences before and after. Confirm password login still works. A different Google account must have no access to that household. Set a first password through Forgot Password for a Google-only user and verify both methods reach the same account.
- On desktop, mobile and installed PWA check account choice, cancellation, retry, explicit invitation acceptance, shopping list returns, sign-out and rejected callback replay. Verify recovery alone cannot read household data. Record results with #31.
- To roll back, clear `GOOGLE_AUTH_ORIGIN`, redeploy and disable Google in Supabase. Keep the signup policy, identities and migrations intact. Existing sessions can remain active until revoked. Users can use password recovery. Pause new registrations separately during an incident.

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

## Automatic staging deployments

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

Record the commit SHA, CI run, environment, date, tester, expected and actual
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
   (`/invitations/*`), recovery (`/reset-password?token=*`) and configured Google
   (`/auth/google`) destinations.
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

## Profile product saves and stock adjustments

Run from the repo root with Docker and Chrome available, ports 3000 and 55320–55329 free and the dev server stopped. This replaces `.next`. The release script creates a disposable Supabase stack and removes it on exit. The profiler only accepts loopback endpoints. It never uses the linked project.

```sh
node --test scripts/profile/metrics.test.mjs
PROFILE_SAVES=1 bash scripts/check-release.sh --webpack
```

This opt-in mode runs the benchmark instead of the integration suite. For a smoke test set `PROFILE_WARM=2` as well. Use the default 20 or more for comparisons. Each JSON line gives one flow. Every array contains the first observation, warm median and nearest-rank warm p95, in that order. Timings are milliseconds, fields ending in `Calls` count requests. Missing operations count as zero. Never retain a HAR, cookies, action payloads, query strings, screenshots or household data. The temporary server trace contains allowlisted operation labels and process-relative timing offsets only.

### Measurement boundaries

- Chrome starts at the first captured click. The first animation frame with a visible Saving or Updating message, or the result if it arrives first, approximates feedback. This measures a paint opportunity, not display hardware latency. The current stock message is shared across the page.
- Confirmation requires the expected row name and final quantity, cleared pending state, closed dialog and an enabled Restock or Bought control. Three rapid clicks are one sample from first click through the final result. Each accepted tap must have a matching POST and write. Setup, opening forms, typing and waiting for the page to settle are outside the timing.
- Browser `post` and `get` cover fetch/XHR traffic started during the sample through response completion. `browser` merges intersecting intervals. A stream can finish after the UI changes. Server `action` and `navigation` time Inventory and Shopping list POST and GET requests until response finish. `overlap` is their intersection. Keep browser and server clocks separate.
- The profiling-only Node preload times Next's middleware span (`proxy`, including the proxy claims check) and Supabase HTTP calls through response trailers. `beforeWrite` includes the proxy, action setup and session validation. `preflightSession` isolates the session RPC inside this window. Total session RPCs also include rendering. Mutation timings include transport and database work. `refresh` is the POST's remaining server render and streaming window after the mutation response, including data reads and framework overhead. It is an upper bound on render work. `backend` merges all Supabase calls across requests. Concurrent requests and nested stages must not be added together.
- Check the preload after Next or Node upgrades. It uses Next's bundled OpenTelemetry API and Node HTTP and Undici diagnostics channels. Time windows assume an otherwise idle, single-browser server. Automatic prefetch can contribute calls. No application instrumentation runs in a normal deployment.

### Baseline for #59

Measured 2026-12-28 on `bc05fd5` with Next.js 16.5.2 in production mode using Webpack, Node 26.13.0 and headless Chrome 159 on macOS arm64 at 1366 × 900. Chrome, Next and Docker Supabase ran on one machine over loopback with no throttling or simulated delays. Instrumentation and local disk overhead are included. Compare runs with the same build and fixture.

The test starts with 10 Products. It adds 21, then runs the remaining flows with 31. Rename changes only the name. The stock form records a restock of one. The Inventory button applies one step per click. The Shopping list has **Bought** and no + button in this revision, so single and triple + there are unavailable. Bought measures confirming a purchase of one, with enough headroom to stay on the list throughout. Each row has one first submission and 20 warm submissions. The first is per flow in a shared process after authentication and page setup, not a cold deployment. The p95 is the 19th sorted warm observation.

Staging routing was checked separately. An anonymous Inventory request to staging passed through `fra1` and `iad1` per [Vercel's region header](https://vercel.com/docs/headers/response-headers#x-vercel-id). The linked Supabase project reports `eu-west-1`. A US function calling Europe could amplify sequential work. Confirm the authenticated POST region before changing infrastructure. The linked database is marked production and no dedicated staging test account was available. No hosted writes were made. To compare staging, use an approved synthetic Household, the same sample sequence and Chrome frame checks, and correlate the POST and follow-up GET with hosting spans. Retain only operation labels, counts and durations. Never point the local admin fixture at a hosted database.

**Click to UI, ms** (first / warm median / warm p95)

| Flow | First feedback | Confirmed and usable |
|---|---:|---:|
| Add | 45.7 / 14.2 / 15.5 | 96.9 / 64.9 / 66.5 |
| Rename | 12.2 / 13.9 / 14.8 | 63 / 63.9 / 65.6 |
| Stock form | 14.2 / 14.8 / 15.6 | 64.5 / 64.7 / 70.3 |
| Inventory + | 14.1 / 14.9 / 15.6 | 48.1 / 48.7 / 49.1 |
| Inventory + ×3 | 14.3 / 15.1 / 15.5 | 80.8 / 81.9 / 82.3 |
| Bought | 14.8 / 13.8 / 14.6 | 65.4 / 64.3 / 65 |

**Warm median time, ms**. Proxy and session columns span all requests. The pre-write check is a subset of both total session time and time before the write.

| Flow | Proxy | All sessions | Pre-write check | Before write | Write RPC | POST render + stream | GET server | POST/GET overlap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Add | 2.1 | 11.9 | 5.2 | 9.7 | 4.8 | 27 | 32 | 22.9 |
| Rename | 2 | 11.6 | 4.9 | 10.5 | 4.9 | 27.6 | 31 | 23.3 |
| Stock form | 1.9 | 12.5 | 5.8 | 11.2 | 4.8 | 24.7 | 30.7 | 20.5 |
| Inventory + | 0.8 | 8.2 | 5.3 | 9.6 | 4.4 | 19.3 | 0 | 0 |
| Inventory + ×3 | 3.4 | 19.2 | 8.2 | 21.8 | 9.5 | 48.1 | 0 | 0 |
| Bought | 2.1 | 12.9 | 5.9 | 11 | 4.5 | 28 | 31.5 | 24.1 |

**Warm median request durations, ms**. Each column merges concurrent work within its own layer.

| Flow | Browser POST | Browser GET | All browser fetches | Supabase HTTP | Extra POST time from overlap |
|---|---:|---:|---:|---:|---:|
| Add | 42.2 | 32.6 | 51.7 | 36.6 | 0 |
| Rename | 44.2 | 31.7 | 51.8 | 36.8 | 0 |
| Stock form | 41.3 | 31.3 | 52.3 | 38.4 | 0 |
| Inventory + | 34.7 | 0 | 34.7 | 24.2 | 0 |
| Inventory + ×3 | 59.9 | 0 | 59.9 | 49.4 | 36.9 |
| Bought | 44 | 32.1 | 51.6 | 38.4 | 0 |

**Warm median call counts**. Session and mutation counts are HTTP requests to Supabase RPCs. Members counts membership lookups. List counts Shopping list reads.

| Flow | POST | GET | Proxy | Session | Write | Members | Products | Categories | List | Latest change |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Add | 1 | 1 | 2 | 3 | 1 | 2 | 4 | 1 | 0 | 2 |
| Rename | 1 | 1 | 2 | 3 | 1 | 2 | 5 | 1 | 0 | 2 |
| Stock form | 1 | 1 | 2 | 3 | 1 | 2 | 3 | 0 | 1 | 2 |
| Inventory + | 1 | 0 | 1 | 2 | 1 | 1 | 2 | 0 | 0 | 1 |
| Inventory + ×3 | 3 | 0 | 3 | 6 | 3 | 3 | 6 | 0 | 0 | 3 |
| Bought | 1 | 1 | 2 | 3 | 1 | 2 | 0 | 0 | 4 | 2 |

### What to improve next

- **#58 — Refresh and navigation.** Form saves spend 24.7–28 ms in the POST after the write. The follow-up GET overlaps that work by 20.5–24.1 ms. Removing a 32 ms request therefore need not save 32 ms. A typical add looks up membership twice and reads Products four times. Each Inventory list read also asks for the next page until it gets an empty batch. Edit adds one Product lookup. Bought reads the Shopping list four times. Aim for one list render and one membership lookup per form save, with warm median confirmation under 55 ms and p95 under 65 ms on the same fixture.
- **#60 — Before the write.** The single tap's session RPC takes 5.3 ms of 9.6 ms before the write. The write takes 4.4 ms. A burst makes three pre-write checks and three more during rendering. The first target is a 25% reduction in median pre-write time with no p95 regression in confirmation. Keep authorization checks intact. Measure authenticated staging round trips and database execution separately before attributing cost to placement or locks.
- **#61 — Per-Product feedback.** Three rapid taps take about 82 ms to confirm. Their three server responses overlap by 36.9 ms in aggregate (sum of POST durations less their union). The 48.1 ms render and stream window overlaps later writes. Despite a fast shared message, the row itself has no pending indicator. Target row-specific feedback by the next paint for each accepted tap, p95 within 33 ms at 60 Hz with the response held open. Keep final confirmed stock and history authoritative. Target a warm p95 under 75 ms for burst confirmation after the other improvements.

Use these as local comparison targets. The sample size is small and the server already handled setup requests. The browser and app measurements cannot isolate database CPU or lock waits. Collect multiple runs before treating small differences as improvements.
