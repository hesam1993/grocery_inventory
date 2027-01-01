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
upload and again before switching the staging URL. Pull requests and manual runs run checks only. A push to `main` runs the separate migration job below.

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

## Automatic production migrations

A push to `main`, including a merged pull request, runs `migrate-production` after
the release checks pass. The job targets Grocery (`tvdeowcypzjlmeflupgt`).
It serializes runs, skips superseded commits, previews pending migrations with
the locked CLI, applies them without updating Vault and checks the resulting
migration history. It leaves Auth settings, Edge Functions and Vercel unchanged.

Restrict the GitHub `production` environment to the `main` branch. Store a
Supabase access token with access to Grocery as its `SUPABASE_ACCESS_TOKEN`
environment secret. Rotate it before expiry. Review migration SQL and workflow
changes before merging. Keep migrations compatible with the running app.
Changes on `develop` deploy the staging app before the production database
receives new migrations, so test schema-dependent changes against local Supabase.

If a job fails, inspect the remote history and pending changes before retrying
the failed job for the current main commit. Resolve drift explicitly. Use a
forward migration to correct applied changes. Reverting app code leaves the
database unchanged.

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
  SHA. Verify the main migration job and production history before deploying
  functions or publishing the production app. Keep signup closed. Enforce a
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
PROFILE_SAVES=1 PROFILE_PRODUCTS=1001 bash scripts/check-release.sh --webpack
```

This opt-in mode runs the benchmark instead of the integration suite. For a smoke test set `PROFILE_WARM=2` as well. Use the default 20 or more for comparisons. Each JSON line gives one flow. Every array contains the first observation, warm median and nearest-rank warm p95, in that order. Timings are milliseconds, fields ending in `Calls` count requests. Missing operations count as zero. Never retain a HAR, cookies, action payloads, query strings, screenshots or household data. The temporary server trace contains allowlisted operation labels and run-relative timing offsets and row counts only.

### Measurement boundaries

- Chrome starts at the first captured click. The first animation frame with a visible Saving message or a Pending quantity on the affected Product, or the result if it arrives first, approximates feedback. This measures a paint opportunity, not display hardware latency. The original baseline used a shared Updating message.
- Confirmation requires the expected row name and final quantity, cleared pending state, closed dialog and an enabled Restock or Bought control. Three rapid clicks are one sample from first click through the final result. Each accepted tap must have a matching POST and write. Setup, opening forms, typing and waiting for the page to settle are outside the timing.
- Browser `post` and `get` cover fetch/XHR traffic started during the sample through response completion. `browser` merges intersecting intervals. A stream can finish after the UI changes. Server `action` and `navigation` time Inventory and Shopping list POST and GET requests until response finish. `overlap` is their intersection. With a Server Action redirect, Next fetches the destination internally during the POST. This registers as server `navigation` with no browser `get`.
- `afterWrite` estimates time from the final mutation response trailers to the first usable frame. Chrome and Node use their high-resolution time origins on the same host. This includes any gap between the last visible Saving frame and the usable frame. `pendingAfterWrite` counts only intervals from a visible pending frame to the next sampled frame, clipped to start at the last write response. `rows` sums Product and Shopping list rows using PostgREST Content-Range, excluding HEAD counts. Each sample checks for one membership lookup and one complete list traversal per write, with no editor or history reads. The fixture starts with 10 or 1,001 Products and keeps every Product on the list.
- The profiling-only Node preload times Next's middleware span (`proxy`, including the proxy claims check) and Supabase HTTP calls through response trailers. `beforeWrite` includes the proxy, action setup and session validation. `preflightSession` isolates the session RPC inside this window. Total session RPCs also include rendering. Mutation timings include transport and database work. `refresh` is the POST's remaining server render and streaming window after the mutation response, including data reads and framework overhead. It is an upper bound on render work. `backend` merges all Supabase calls across requests. Concurrent requests and nested stages must not be added together.
- Check the preload after Next or Node upgrades. It uses Next's bundled OpenTelemetry API and Node HTTP and Undici diagnostics channels. Time windows assume an otherwise idle, single-browser server. Automatic prefetch can contribute calls. The profiler rejects standalone session RPCs before a mutation and still requires the session check during rendering. No application instrumentation runs in a normal deployment.

### Baseline for #59

Measured 2026-12-28 on `bc05fd5` with Next.js 16.5.2 in production mode using Webpack, Node 26.13.0 and headless Chrome 159 on macOS arm64 at 1366 × 900. Chrome, Next and Docker Supabase ran on one machine over loopback with no throttling or simulated delays. Instrumentation and local disk overhead are included. Compare runs with the same build and fixture.

The test starts with 10 Products. It adds 21, then runs the remaining flows with 31. Rename changes only the name. The stock form records a restock of one. The Inventory button applies one step per click. The Shopping list has **Bought** and no + button in this revision, so single and triple + there are unavailable. Bought measures confirming a purchase of one, with enough headroom to stay on the list throughout. Each row has one first submission and 20 warm submissions. The first is per flow in a shared process after authentication and page setup, not a cold deployment. The p95 is the 19th sorted warm observation.

Staging routing was checked separately. An anonymous Inventory request to staging passed through `fra1` and `iad1` per [Vercel's region header](https://vercel.com/docs/headers/response-headers#x-vercel-id). The linked Supabase project reports `eu-west-1`. A US function calling Europe could amplify sequential work. Confirm the authenticated POST region before changing infrastructure. The linked database is marked production and no dedicated staging test account was available. No hosted writes were made. To compare staging, use an approved synthetic Household, the same sample sequence and Chrome frame checks, and correlate the POST and follow-up GET with hosting spans. Retain only operation labels, counts and durations. Never point the local admin fixture at a hosted database.

**Click to UI, ms** (first / warm median / warm p95)

| Flow | First feedback | Confirmed and usable |
|---|---:|---:|
| Add | 47 / 13.8 / 14.6 | 116.6 / 64.8 / 81.1 |
| Rename | 14.4 / 13.4 / 14.1 | 81.7 / 64.3 / 80.7 |
| Stock form | 14.5 / 13.9 / 15.1 | 67.2 / 65.5 / 96.2 |
| Inventory + | 14.7 / 15.2 / 15.7 | 47.5 / 48.4 / 48.7 |
| Inventory + ×3 | 14.1 / 14.7 / 15.7 | 81.4 / 66.4 / 82.5 |
| Bought | 13.4 / 13.7 / 14.2 | 64.1 / 64.3 / 80.7 |

**Warm median time, ms**. Proxy and session columns span all requests. The pre-write check is a subset of both total session time and time before the write.

| Flow | Proxy | All sessions | Pre-write check | Before write | Write RPC | POST render + stream | GET server | POST/GET overlap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Add | 2.3 | 13.2 | 6.3 | 12.3 | 5.3 | 30.7 | 34 | 25.8 |
| Rename | 2.2 | 12.6 | 5.8 | 11.5 | 5.7 | 29.1 | 32.9 | 24.8 |
| Stock form | 2.2 | 12.8 | 6.2 | 12.3 | 4.7 | 26.7 | 32.3 | 21.7 |
| Inventory + | 0.8 | 6.3 | 3.2 | 8.2 | 3.6 | 19.4 | 0 | 0 |
| Inventory + ×3 | 3.8 | 19.1 | 8.3 | 23.9 | 9.1 | 49.6 | 0 | 0 |
| Bought | 2.2 | 13 | 5.9 | 11.2 | 4.8 | 28.5 | 34.1 | 24.3 |

**Warm median request durations, ms**. Each column merges concurrent work within its own layer.

| Flow | Browser POST | Browser GET | All browser fetches | Supabase HTTP | POST overlap removed |
|---|---:|---:|---:|---:|---:|
| Add | 48.6 | 34.7 | 56.9 | 41 | 0 |
| Rename | 46 | 33.6 | 55.7 | 40.8 | 0 |
| Stock form | 45.5 | 33 | 54.9 | 38.7 | 0 |
| Inventory + | 31.7 | 0 | 31.7 | 20.9 | 0 |
| Inventory + ×3 | 61.6 | 0 | 61.6 | 50.3 | 38.3 |
| Bought | 45 | 34.9 | 54.9 | 39.7 | 0 |

**Warm median call counts**. Session and mutation counts are HTTP requests to Supabase RPCs. Members and List count membership lookups and Shopping list reads respectively.

| Flow | POST | GET | Proxy | Session | Write | Members | Products | Categories | List | Latest change |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Add | 1 | 1 | 2 | 3 | 1 | 2 | 4 | 1 | 0 | 2 |
| Rename | 1 | 1 | 2 | 3 | 1 | 2 | 5 | 1 | 0 | 2 |
| Stock form | 1 | 1 | 2 | 3 | 1 | 2 | 3 | 0 | 1 | 2 |
| Inventory + | 1 | 0 | 1 | 2 | 1 | 1 | 2 | 0 | 0 | 1 |
| Inventory + ×3 | 3 | 0 | 3 | 6 | 3 | 3 | 6 | 0 | 0 | 3 |
| Bought | 1 | 1 | 2 | 3 | 1 | 2 | 0 | 0 | 4 | 2 |

### Save navigation results for #58

The original action revalidated four paths and rendered the open form. The browser then requested the destination. Both renders checked membership, fetched header data and looked up the latest change. Add and edit read categories and the full Inventory in the POST, then the full Inventory again in the GET. Edit also read the selected Product. The large edit trace registered two browser GETs and three total list traversals. The stock form POST read the Product, history and Shopping list count before the GET loaded Inventory. Bought read the entire Shopping list twice.

Successful saves now redirect with replacement history. The POST includes the destination render, with one pre-write session check and one session and membership verification for that render. All four invalidations remain. Stock taps and Undo continue to refresh in place. Both lists stop at a short batch under the configured 1,000-row API limit. An exact multiple still needs a final empty read.

Comparison on the same local setup as #59, with 20 warm samples per flow. Small baseline timings come from #59. Large baseline timings use the same app at `4d127b6` with the larger fixture. Treat small timing differences as noise.

| Start | Flow | Browser requests | Reads | Rows | Before (ms) | After (ms) | After write (ms) | Pending (ms) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 10 | Add | 2 → 1 | 4 → 1 | 43 → 21.5 | 64.8 / 81.1 | 51.5 / 65.4 | 32.8 | 32.7 |
| 10 | Rename | 2 → 1 | 5 → 1 | 63 → 31 | 64.3 / 80.7 | 53.7 / 64.7 | 35.7 | 35.3 |
| 10 | Stock form | 2 → 1 | 4 → 1 | 32 → 31 | 65.5 / 96.2 | 57.6 / 65 | 39.3 | 39.2 |
| 10 | Inventory + | 1 → 1 | 2 → 1 | 31 → 31 | 48.4 / 48.7 | 48.4 / 49.2 | 31.2 | 30.7 |
| 10 | Inventory + ×3 | 3 → 3 | 6 → 3 | 93 → 93 | 66.4 / 82.5 | 65.5 / 66.6 | 26.1 | 25.7 |
| 10 | Bought | 2 → 1 | 4 → 1 | 62 → 31 | 64.3 / 80.7 | 47.7 / 50.7 | 30.5 | 30.4 |
| 1001 | Add | 2 → 1 | 6 → 2 | 2025 → 1012.5 | 200.2 / 222.4 | 181.4 / 188.8 | 178.4 → 164.7 | 162.8 |
| 1001 | Rename | 3 → 1 | 10 → 2 | 3067 → 1022 | 189.4 / 205.6 | 178.6 / 185.6 | 172.4 → 159.9 | 157.9 |
| 1001 | Stock form | 2 → 1 | 5 → 2 | 1023 → 1022 | 269.6 / 289.4 | 252.8 / 268.8 | 251.6 → 234.7 | 232.9 |
| 1001 | Inventory + | 1 → 1 | 3 → 2 | 1022 → 1022 | 147.3 / 160.7 | 142.5 / 163.7 | 89.9 → 87 | 84.1 |
| 1001 | Inventory + ×3 | 3 → 3 | 9 → 6 | 3066 → 3066 | 172.8 / 187.1 | 167.2 / 183.5 | 88.5 → 86.3 | 83.6 |
| 1001 | Bought | 2 → 1 | 6 → 2 | 2044 → 1022 | 118 / 130.7 | 113.4 / 117.4 | 101 → 96 | 95 |

Browser counts include POSTs and GETs. Read counts combine Products and Shopping list requests, including empty batches and the stock form's HEAD count. Baseline rows follow from the observed traversals and fixture size. After rows come from response headers. Add shows the warm median as the fixture grows. Other flows have 31 or 1,022 Products. Time columns show warm median / p95 in milliseconds from click to usable UI. After write shows median time from write response to usable UI. Only the larger fixture has a before measurement for that interval. Pending shows the final build’s median visible Saving or Updating time after the last write.

For small forms the target was below 55 ms median and below 65 ms p95. Rename and Bought met both. Add missed p95 by 0.4 ms. The stock form missed the median by 2.6 ms and reached exactly 65 ms at p95. The large single tap's p95 increased by 3 ms.

In the final form traces the internal destination GET took 26.9–29.8 ms at the median on the small fixture and 40.9–43.1 ms on the large fixture. It ran entirely within the POST's respective 28.4–31.4 ms and 42.8–44.3 ms post-write windows. The remaining large Inventory delay extends well beyond the server response. The whole list still reaches the browser, and the frame observer itself scans the page. A client rendering profile would help separate those costs.

### Remaining targets

- **#60 — Before the write.** The single tap's session RPC takes 3.2 ms of 8.2 ms before the write. The write takes 3.6 ms. A burst makes three pre-write checks and three more during rendering. The first target is a 25% reduction in median pre-write time with no p95 regression in confirmation. Keep authorization checks intact. Measure authenticated staging round trips and database execution separately before attributing cost to placement or locks.
- **#61 — Per-Product feedback.** Three rapid taps take 66.4 ms at the median and 82.5 ms at p95 to confirm. Their three server responses overlap by 38.3 ms in aggregate (sum of POST durations less their union). The 49.6 ms render and stream window overlaps later writes. Despite a fast shared message, the row itself has no pending indicator. Target row-specific feedback by the next paint for each accepted tap, p95 within 33 ms at 60 Hz with the response held open. Keep final confirmed stock and history authoritative. Target a warm p95 under 75 ms for burst confirmation after the other improvements.

Use these as local comparison targets. The sample size is small and the server already handled setup requests. The browser and app measurements cannot isolate database CPU or lock waits. Collect multiple runs before treating small differences as improvements.

### Product write results for #60

Product saves, stock forms and taps check the submitted actor against signed claims. PostgREST runs `private.enforce_household_session` in the same request as the mutation. The mutation checks and locks membership for `auth.uid()` before receipt replay. Keep the authenticator's `pgrst.db_pre_request` setting and run the revoked-session integration test when changing that hook. Read, archive and Undo checks are unchanged.

Compared with `7725092` using the local #59 production procedure, 10 starting Products and 20 warm samples per flow. Each write still makes one mutation RPC and one render session RPC. Standalone session calls fell from one to zero per write (three to zero per burst). The browser still makes one POST per write.

| Flow | Median before write, ms (old → new) | Confirmation median / p95, ms (old → new) |
| --- | --- | --- |
| Add | 11.0 → 5.1 | 51.2 / 65.0 → 49.0 / 64.9 |
| Rename | 11.1 → 4.4 | 51.3 / 96.4 → 48.1 / 64.7 |
| Stock form | 11.4 → 4.2 | 54.4 / 64.9 → 51.1 / 64.4 |
| Single tap | 7.1 → 4.1 | 32.1 / 48.5 → 33.5 / 48.9 |
| Three taps | 20.1 → 12.1 | 65.2 / 66.1 → 65.4 / 67.1 |
| Bought | 10.4 → 4.2 | 47.9 / 64.7 → 48.1 / 49.8 |

The isolated repeat cut median pre-write time by at least 39% across the six flows. The strict p95 goal was missed for taps by 0.4 ms for one and 1.0 ms for three. Confirmation still includes the mutation and rendering. Single-tap mutation HTTP time rose from 2.8 to 6.2 ms at the median as the mutation became the first RPC. The data support fewer round trips and faster median form saves for Add, Rename and Stock, with no demonstrated improvement in tap confirmation. An earlier run overlapping a Chrome suite recorded 46.3 / 48.7 ms for one tap and 73.7 / 97.9 ms for three. Keep other workloads idle when comparing tails.

The baseline single-tap standalone session call took 2.9 ms at the median. PostgreSQL statement execution averaged 0.53 ms for session validation and 0.90 ms for stock writes in a baseline snapshot, then 0.45 and 0.94 ms in the isolated repeat (`pg_stat_statements`). HTTP timings also include transport, gateway work and authentication. The aggregate SQL means cannot isolate network latency by subtraction. A late sample of 242 lock snapshots at 100 ms intervals in the earlier run found no ungranted locks. Short waits and earlier contention remain unmeasured.

The anonymous region observation under #59 does not establish authenticated placement. No hosted writes or infrastructure changes were made.

### Product save profiling after #61

On 2026-12-29 the linked Supabase project still reported `eu-west-1`. An anonymous staging Inventory GET returned only `lhr1` in the Vercel region header. Neither that response nor the earlier anonymous route establishes where signed-in mutations execute. No approved staging Household was available for writes. Confirm placement using authenticated request spans before attributing latency to distance.

Run the default `PROFILE_SAVES=1` command above to reproduce the eight flows. The Shopping list now offers + alongside Bought. For `shopping-single` and `shopping-burst`, Chrome clicks Restock once or three times and waits for the final quantity in the Shopping list summary and an enabled Restock button. Bought still measures a purchase through the dialog. Even at 100 warm samples the final balance is at most 1,011 units, below the fixture minimum of 1,050.

The application was at `0523171` with the profiler changes in this branch. The local production run used Next.js 16.5.2, Webpack, Node 26.13.0 and headless Chrome 159 at 1366 × 900 on macOS arm64. Chrome, Next and Docker Supabase used loopback without throttling or simulated delay. Add grew the Household from 10 to 31 Products. All later flows used 31. Add measures new Products independently. Rename and every stock flow use the same seeded Product so its low-stock threshold and starting balance are known. Each row reports one first submission in the shared process after setup, then the median and nearest-rank p95 of 20 warm submissions.

| Flow | Feedback in ms (first / median / p95) | Confirmed and usable in ms (first / median / p95) |
|---|---:|---:|
| Add | 51.8 / 13.3 / 14.3 | 99.5 / 52.1 / 78.4 |
| Rename | 13.9 / 13.1 / 13.9 | 64.7 / 51.2 / 64.2 |
| Stock form | 13.6 / 14 / 14.8 | 64.3 / 60.7 / 65.4 |
| Inventory + | 13.9 / 14.6 / 16 | 30.4 / 31.8 / 44.1 |
| Inventory + ×3 | 14.3 / 15.3 / 16.1 | 83.3 / 48.8 / 65.8 |
| Bought | 13.8 / 13.6 / 14.3 | 50.2 / 48 / 64.4 |
| Shopping list + | 14.2 / 13.9 / 15.4 | 33.8 / 31.6 / 32.6 |
| Shopping list + ×3 | 11.7 / 15.4 / 15.9 | 64.3 / 49.4 / 54.3 |

Warm median durations in milliseconds. Browser POST and render times merge overlapping intervals within each column. POST concurrency is the sum of server POST durations less their union. The server GET runs inside the form POST. Avoid adding these columns.

| Flow | Browser POST | Proxy | Session | Before write | Write RPC | Render + stream | Server GET | GET overlap | POST concurrency |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Add | 48 | 1.9 | 4 | 6.2 | 7.6 | 32.3 | 30.4 | 30.4 | 0 |
| Rename | 46 | 1.8 | 3.7 | 5.4 | 8 | 30 | 28.3 | 28.3 | 0 |
| Stock form | 46.3 | 1.9 | 3.7 | 5.8 | 8.9 | 30.7 | 29 | 29 | 0 |
| Inventory + | 32 | 1.3 | 3.3 | 5.2 | 5.9 | 19.8 | 0 | 0 | 0 |
| Inventory + ×3 | 52.5 | 3.2 | 10.1 | 12.8 | 10.4 | 44 | 0 | 0 | 33.2 |
| Bought | 44.1 | 1.7 | 4 | 5.1 | 8 | 31.1 | 29.5 | 29.5 | 0 |
| Shopping list + | 28.5 | 1.1 | 2.9 | 5 | 4.6 | 17.5 | 0 | 0 | 0 |
| Shopping list + ×3 | 51.2 | 2.9 | 9.3 | 12.3 | 10.2 | 42.5 | 0 | 0 | 25.5 |

Each write produced one browser POST, one mutation RPC, one render session check and one list traversal. No browser follow-up GET or standalone pre-write session RPC appeared. Forms including Bought had two proxy calls and one internal GET. Taps had one proxy call per tap and no internal GET. Bursts therefore had three POSTs and three writes.

The largest measured window was rendering and streaming after the write. For forms, the internal GET occupied 28.3–30.4 ms of that window at the median. For bursts, rendering overlapped subsequent writes. Target a median form render and stream time below 25 ms on this fixture, while keeping warm feedback p95 below 33 ms and burst confirmation p95 below 75 ms on both lists. Both lists met those last two targets locally. Repeat runs before drawing conclusions about small differences.

### Signed-in navigation profiling (#67)

Use the disposable release environment described under Product save profiling. Keep Chrome in the foreground with a single tab. Run on an idle machine with no other traffic to the app. Use a fresh browser context for each comparison, keep the same Product count, and record the application commit, Chrome version, viewport, build mode and network conditions. Keep the default router cache and link prefetching enabled. A first link click may already benefit from prefetch.

For staging, first obtain an approved synthetic Household and match the deployed commit and fixture. Sign in normally. Never point the release script or its admin fixture at staging. Correlate a signed-in document and subsequent route requests with the deployment's function execution logs and verify the database region for the project that deployment actually uses. An anonymous response or an edge location alone cannot establish function placement. Retain only aggregate timings, operation names, counts and region codes. Avoid HARs, request headers, cookies, query strings, screenshots and payloads.

```sh
git rev-parse --short HEAD
PROFILE_NAVIGATION=1 bash scripts/check-release.sh --webpack
```

The same `PROFILE_WARM` and `PROFILE_PRODUCTS` options as the save profiler apply. Use one runner at a time. The #90 save command also sets PROFILE_NAVIGATION for claims instrumentation. Only the save runner executes. This run uses the production build and opts into verbose Next spans and local claims timing. It replaces the integration phase of the release script. Run the normal release check separately.

- Start with a direct Dashboard visit, then click the visible header links to Inventory, Shopping list, Activity and My Pantry. Repeat that circuit in one tab. Link arrays show first click, warm median and nearest-rank warm p95 in milliseconds or counts. Dashboard's first click is a return. Back, Forward and other direct entries are individual observations. Since #90, synthetic focus and browser offline → online each have their own first and warm series.
- The clock starts at captured click, document time origin, history command, focus or online event. Sample animation frames for the first visible pending destination link, loading message or access check. Only message frames count toward fallback duration. If no feedback frame appears, feedback equals usable time. Require the destination path, visible header link and enabled Household button, plus the restocking section, enabled Restock or Bought for the seeded Product, or an Activity entry link. This approximates a paint opportunity and control availability. It cannot prove hydration or physical display time. Update the detectors when loading UI changes.
- Count successful document, fetch and XHR requests through settling (all tracked requests finished and 300 ms quiet after readiness). Separate router prefetch requests from ordinary destination traffic. `priorPrefetch` indicates an earlier completed prefetch for that exact destination in this document, ignoring only the internal _rsc parameter. `noFetch` counts link samples with such a prefetch and no further ordinary destination request. This is a proxy for full reuse. Partial shell hits and internal cache decisions are opaque. Direct navigation resets this tracking.
- Server timings cover all route work during that sample, including background prefetch. Compare call counts before interpreting timings. `navigation` covers HTTP serving, `proxyClaims` runs inside Proxy, and `claims` measures page-side getClaims. `render` merges Next BaseServer.renderToResponseWithComponents spans including awaited work. Session validation and membership are separate Supabase requests shared by request-scoped access consumers. `reads` merges remaining page read intervals. `readOverlap` is the summed read time saved by concurrency. Timings for nested operations cannot be added. No pure React CPU or database-only time is inferred.

#### Local baseline, 2026-12-29

Commit `746f87d` (identical profiler on PR branch at `bc6d55d`), Next 16.5.2 Webpack production server, Node 26.13.0 (installed locally, outside the README’s recommended 22/24 versions), headless Chrome 159.0.8154.113 at 1366 × 900 on macOS arm64. One synthetic Owner, ten Products on both lists. Local Chrome, Next and Docker Supabase over loopback without throttling. Fresh browser context with default caching. Each cell below gives first link / warm median / warm p95 in ms, one first and 20 warm observations per route.

| Destination | Feedback | Full-page fallback | Usable | Destination request |
| --- | --- | --- | --- | --- |
| Inventory | 65.5 / 27.6 / 31.8 | 260.5 / 299.8 / 300.1 | 326.0 / 327.3 / 331.5 | 46.1 / 45.5 / 60.9 |
| Shopping list | 29.3 / 27.4 / 30.8 | 299.8 / 299.9 / 300.7 | 329.1 / 327.1 / 329.7 | 43.2 / 42.7 / 52.7 |
| Activity | 25.0 / 27.8 / 28.6 | 299.7 / 299.9 / 300.5 | 324.7 / 327.7 / 328.4 | 50.7 / 41.3 / 47.2 |
| Dashboard | 29.1 / 27.9 / 30.1 | 299.3 / 299.6 / 300.4 | 328.4 / 327.0 / 330.7 | 61.5 / 51.1 / 57.3 |

Single observations in ms, feedback / fallback / usable. Direct Dashboard started cold at 63.5 / 314.4 / 377.9. Later direct Inventory was 38.5 / 305.3 / 343.8, Shopping list 46.1 / 302.3 / 348.4 and Activity 31.4 / 314.2 / 345.6. Back to Activity took 5.6 and Forward to Dashboard 7.0 with no fallback or destination request. Dashboard focus was 3.8 / 88.3 / 92.1 and reconnect 15.9 / 50.3 / 66.2, each with one successful access recheck.

Warm median elapsed ms by operation. Proxy includes its own claims check. Rendering includes page claims and data waits.

| Destination | Proxy (claims) | Render | Page claims | Session | Membership | Page reads (overlap) |
| --- | --- | --- | --- | --- | --- | --- |
| Inventory | 2.6 (1.7) | 36.6 | 1.4 | 7.2 | 4.3 | 9.4 (7.7) |
| Shopping list | 2.5 (1.4) | 34.7 | 1.3 | 6.9 | 4.0 | 8.6 (7.0) |
| Activity | 2.1 (1.4) | 34.0 | 1.4 | 6.0 | 3.7 | 9.8 (13.2) |
| Dashboard | 2.2 (1.4) | 44.1 | 1.3 | 6.9 | 4.1 | 12.7 (16.3) |

Median link counts were one destination request, one Proxy check, one page claims check, one session RPC and one membership read despite multiple consumers. Inventory and Shopping list each had four page reads, Activity five and Dashboard seven. Prefetch was observed before the three non-Dashboard destinations. Zero of 84 link clicks showed full request avoidance after prefetch.

1. The roughly 300 ms visible fallback dominates locally. All four warm usable p95s miss 200 ms even with destination request p95 at or below 60.9 ms. The delay after a quick response warrants a controlled comparison of Suspense reveal timing and client rendering. These observations cannot establish the cause. Prioritize #68 and #69 for a continuous pantry background and usable navigation. Keep p95 feedback under 100 ms and first usable under 500 ms. For #72 compare repeat p95 against 200 ms and check access freshness.
2. Dashboard has the largest page read window. For #70 measure whether deferring secondary panels brings its median render below 35 ms and changes visible timing. For #71 check hosted session and membership round trips before combining reads. Keep one access check per protected render. Repeat with 1001 Products before prioritizing #73.
3. The linked Supabase project reported `eu-west-1` via the management CLI. No approved staging Household or authenticated function trace was available. Staging database identity, function region and network latency remain unverified. No hosted writes or infrastructure changes.

### Dashboard panel timing (#70)

The first usable Dashboard requires verified access, the Household name and Product count, the Shopping list count and preview, and working links to Inventory and Shopping list. Member details, reminders, invitations, recent activity and the latest Undo can arrive separately. A person without a Household still needs the create-or-join screen.

Before changing the page, the #67 navigation profile on `4d9e517` with the same ten-Product fixture and Chrome version measured 329.0 ms to the first usable Dashboard link visit and 330.0 ms median / 331.7 ms p95 over 20 warm visits. Median destination completion was 39.6 ms, render 34.6 ms and full-page fallback 299.8 ms. Inventory and Shopping list reads ran together (3.1 and 3.5 ms median). The subsequent member, reminder, activity and latest action reads took 3.5, 3.8, 4.5 and 4.9 ms respectively. Invitations took another 2.3 ms and started only after the sidebar resolved. Member and reminder data each required one request. These overlapping durations cannot explain the entire visible wait.

Run `PROFILE_DASHBOARD=1 bash scripts/check-release.sh --webpack` separately to hold each secondary response until Chrome checks the essential links and loading status. The disposable server then simulates a failed read. Retry refreshes the verified route, so the checks also cover preserving the open Members dialog and a draft Household name. The Dashboard and #90 authorization modes intercept requests only to the local Supabase origin.

In a controlled comparison with the same 1.8 s delay followed by an error for each read, Chrome could act on both overview links after 2.36–2.40 s before streaming and 0.87–0.90 s after streaming (one direct visit per read, including Playwright actionability checks). This isolated recent activity, invitations, reminders, member details and latest action individually. The automated test uses an explicit release signal instead of depending on this time budget.

The #67 navigation profiler now excludes panel messages from full-page fallback. Dashboard `complete` is the later of destination response completion and the first usable frame showing member controls, reminder summary, activity and latest action. This includes delivery of data for closed dialogs, without measuring opening them. The original #67 page waited for all reads together, so its usable frame is the closest available comparison for completion.

| Dashboard link, ms | First usable | Warm usable median / p95 | Warm complete median / p95 | Warm render median | Warm destination median |
| --- | ---: | ---: | ---: | ---: | ---: |
| #67 | 328.4 | 327.0 / 330.7 | 327.0 / 330.7 (proxy) | 44.1 | 51.1 |
| Before #70 | 329.0 | 330.0 / 331.7 | 330.0 / 331.7 (proxy) | 34.6 | 39.6 |
| With streaming (`40cca7e`) | 330.6 | 330.6 / 332.2 | 330.6 / 332.2 | 34.8 | 40.2 |

The unthrottled run used the same conditions as above. First link completion was 330.6 ms. Member and reminder reads still occurred once each. The 300 ms median fallback persisted. Streaming isolated slow panels but did not improve normal local link timing. Hosted latency remains unmeasured.

### Measuring partial prefetch (#72)

Run `PROFILE_PREFETCH=1 bash scripts/check-release.sh --webpack` under the same local-only conditions as #67. This replaces the integration phase. Run `CHECK_CHROME=1 bash scripts/check-release.sh --webpack` separately to verify access and freshness.

The profiler compares two fresh Chrome contexts per starting page on the same production server. It delays IntersectionObserver registration for anchors until the direct document settles. In the prefetch group it then exposes the initial anchors to Chrome’s native observer. In the control it leaves them unobserved. Both groups keep native link clicks, HTTP caching and the service worker. Subsequent links stay unobserved to isolate the initial shell. This simulates a visit without a completed prefetch and avoids failed requests or a second build. It does not measure a slow network or change the deployed app.

- Starting on Dashboard, run the #67 circuit. Separately start on Activity and alternate Dashboard and Activity so the first Dashboard click visits a new destination. Exclude returns to each starting document from the comparison. Repeat visits may reuse client state from earlier clicks in either group.
- Require successful prefetched responses for the bare destinations before the first click in the enabled group and none in the control. A completed request proves delivery, not a cache hit. Check the visible loading messages in shell payloads and reject synthetic private names. Keep only aggregate sizes, public labels and route categories.
- Isolate viewport entry, keyboard focus by Tab, hover and touch start followed by cancellation, waiting for tracked requests and 300 ms of quiet per stage. The last three probes target Inventory after viewport processing. They measure incremental requests in this order, not scheduling priority during an in-flight download.
- Measure click to usable with the same frame observer as #67. Count encoded response body bytes for document, fetch and XHR traffic, excluding headers and static assets. Separate prefetch bytes from ordinary navigation. Fail on unexpected background Supabase Auth or database calls, actions, non-GET traffic, unsuccessful responses or additional prefetches during measured clicks. Proxy claims checks are separate from Household queries. The sessions are fresh. This test does not exercise token renewal near expiration.

#### Results on the application at `7e69969`

Next.js 16.5.2 Webpack production build, Node 26.13.0, macOS arm64, Chrome 159.0.8154.113 headless at 1366 × 900 with touch enabled. One synthetic Owner and ten Products per context. Local Docker Supabase and Next over loopback, no throttling. The prefetch group ran first. Each cell gives first link / median of 20 repeats / nearest-rank p95. First visits share a server process and are single observations.

| Destination | Usable ms with prefetch | Usable ms without | Click bytes with prefetch | Click bytes without |
| --- | ---: | ---: | ---: | ---: |
| Inventory | 330.7 / 331.0 / 332.1 | 327.8 / 331.3 / 332.0 | 6116 / 6106 / 6119 | 6472 / 6470.5 / 6473 |
| Shopping list | 330.8 / 330.9 / 332.3 | 330.8 / 330.4 / 332.3 | 5838 / 5847.5 / 5941 | 6212 / 6120 / 6210 |
| Activity | 331.0 / 331.1 / 332.2 | 331.5 / 331.0 / 332.2 | 6649 / 6609 / 6668 | 6935 / 6934 / 6972 |
| Dashboard | 329.2 / 331.0 / 332.0 | 328.2 / 331.1 / 332.5 | 7582 / 7734 / 7921 | 7586 / 7589 / 7935 |

Exposing links on Dashboard triggered ten GETs (10,542 bytes) with Inventory, Shopping list and Activity loading messages. Starting on Activity triggered nine GETs (10,192 bytes) including the Dashboard placeholder. Each GET incurred a Proxy claims check. Neither batch triggered a session validation RPC, membership lookup, page query or write. In the control, viewport processing cost zero requests. Keyboard focus, hover and touch added zero requests in either group. Every measured click in both groups still sent one destination request with one session validation and one membership lookup.

**Decision.** Keep default partial prefetch and the existing access checks. The first three destinations used slightly smaller click responses after shell delivery, but the up-front bytes also count. No warm median or p95 usability difference exceeded 0.5 ms. Like #67, both groups had roughly 300 ms of visible fallback even though median pending feedback took 13.7–14.3 ms. This comparison does not establish a cause for the delay. Extra speculative requests or caching private reads would need separate evidence of benefit. Results do not cover hosted latency or real mobile networks.

The Chrome suite checks another member’s stock change after prefetch, navigation after a write and Undo, direct links, Enter, Back/Forward, sign-out, removal during navigation, focus and reconnect. It also checks the offline cache allowlist and empty local storage and IndexedDB in a fresh context. Physical device and staging checks remain tracked in #21.

## Profile dialog and Inventory interactions (#83)

Use the save profiler prerequisites above. Run one mode at a time. Each command builds the app, runs the SQL checks and replaces the normal browser suite with this benchmark.

```sh
node --test scripts/profile/metrics.test.mjs
PROFILE_INTERACTIONS=1 bash scripts/check-release.sh --webpack
PROFILE_INTERACTIONS=1 PROFILE_PRODUCTS=1001 bash scripts/check-release.sh --webpack
```

The app at `3700ea0` ran on an Apple M4 Pro, macOS 27.3.1, Node 26.13.0 (outside the README’s recommended Node 22/24 versions), Next 16.5.2 Webpack production build and headless Chrome 159.0.8154.113. Each size uses one synthetic Owner with all Products running low in Pantry. Chrome visits 1440 × 900 then 390 × 844, each on loopback then with Chrome DevTools network latency set to 100 ms and unlimited throughput. Next and Docker Supabase stay on loopback. A narrow desktop browser uses the same keyboard, mouse and CPU. Physical phones, virtual keyboards and hosted service latency remain unmeasured (#87, #89).

Each flow starts on a settled document in the same browser context. First means the first interaction on that document, with shared caches and server process. Each subsequent 20-sample series excludes the first value. JSON arrays give first / warm median / nearest-rank warm p95. Use `PROFILE_WARM=2` only for smoke tests.

- Timing starts at captured click or keydown. Feedback is the first animation frame with a visible dialog, ready is the first with an enabled, visible, focused input. Type measures a separate keydown to the first frame with the added digit in that field. Escape measures disappearance then focus back on the initiating control. No submission takes place.
- Inventory search types 1 and waits for the matching seeded row and removal of the nonmatch. In stock filters out every row. Reset each control outside timing, then switch to Grid and back to List, observing the pressed button. The published baseline used that signal. A subsequent regression check also requires the visible list’s computed layout to match. These are frame opportunities. They exclude hardware presentation delay.
- Rendering sums Chrome style recalculation and layout CPU deltas around dispatch through observation. This includes automation overhead and excludes paint and compositing. Server time is the union of tracked GET spans through response finish. These intervals can overlap. Bytes count encoded fetch/XHR response bodies including shell prefetches, excluding headers and static assets. Rows count Product and Shopping list records from Content-Range, including Edit’s extra detail row.
- For each routed open or Escape, require one ordinary browser GET, one session validation and one membership lookup. For typing, settings and Inventory controls require zero of each. Count shell requests separately via the Next prefetch header. Allow at most one shell prefetch on a routed open and none elsewhere. Check tracked server GETs against the combined count, list pages against fixture size and returned rows against the list plus any Edit detail. Initial page loads, control resets and traffic starting after the observation window are outside the sample.
- The [complete results](scripts/profile/interactions.csv) give all three statistics for every step and condition. Times are milliseconds. `navigation` is server time, `rendering` is browser work and `requests` excludes prefetches. Each dialog’s open and Escape values describe separate actions.

### Time to the focused field

| Products | Width | Latency ms | Settings | Add | Edit | Bought |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1440 | 0 | 47.2/14.6/15.9 | 47.2/34.4/48.9 | 44.3/32.6/48.8 | 35.2/32.1/48.9 |
| 10 | 1440 | 100 | 13.4/14.5/15.7 | 116.5/115.4/132.1 | 120/116.7/132.3 | 131.6/116/131.3 |
| 10 | 390 | 0 | 13.8/14.8/15.7 | 33.4/32.3/49.6 | 47.2/32.6/49.1 | 34.4/32.3/48.3 |
| 10 | 390 | 100 | 14.9/12.9/15.7 | 118.1/116/131.9 | 131.4/115.6/131.4 | 115.1/115.9/131.3 |
| 1001 | 1440 | 0 | 92.7/50.2/50.6 | 173.3/151.7/158.5 | 163.7/152.7/162.1 | 129.9/132/141.3 |
| 1001 | 1440 | 100 | 51.2/50.2/52.4 | 223.7/214.6/219.2 | 225.6/223.1/230.3 | 194.3/194.4/201 |
| 1001 | 390 | 0 | 52.7/50.6/52.2 | 165.3/157.8/163.7 | 162/157.4/163.4 | 139.8/132.2/139.2 |
| 1001 | 390 | 100 | 50.9/50.6/52.8 | 226.2/215.8/223.6 | 224.6/216/224 | 196.7/195/204.1 |

### Priorities and budgets

Ranked by the highest warm p95 across both widths, the large fixture with simulated latency puts Edit opening first (230.3 ms), then Add (223.6), Escape from Add and Edit (220.5 and 220.2), Bought (204.1) and Escape from Bought (192.2). Every routed open and dismissal reread the entire list. Edit read one additional Product. Pursue #84–86 with #90 and #92 before changing protected paths.

On loopback the largest delays were switching to Grid and List (168.8 and 168.5 ms), ahead of Add and Edit (163.7 and 163.4). Style and layout alone reached 107.1 ms p95 on Grid without network work. Even local settings missed the provisional 50 ms feedback target at scale. Investigate browser work in #87 with #73. Across the large runs, search reached 40.5 ms, filtering 24.9 and dialog typing 13.5. Keep a 50 ms p95 goal for those controls and immediate dialog feedback. Target 100 ms for local view changes and 200 ms to usable routed fields pending hosted comparison in #89.

The benchmark enforces looser regression ceilings for ready time on runs with at least 20 repeats. These allow headroom over the measured tails while the slower paths are investigated. Typing always gets 50 ms. With 10 Products allow 50 ms for other local controls and 100 ms for routed steps. With 1,001 allow 100 ms for settings, search and filter, and 250 ms for layout changes and routed steps. Add the configured browser latency only for routed steps. Recheck these limits on comparable hardware before using them in CI.

## Household authorization baseline (#90)

Use this matrix before changing #71 reads, #60 writes or #91 refreshes. The baseline uses application revision `98d962d`. No production access decision changed.

### Request boundaries

1. [Proxy](src/lib/supabase/proxy.ts) calls Auth `getClaims` on matched requests, including shell requests, and propagates refreshed cookies. It makes no Household decision. [Session checks](src/features/auth/session.ts) separately verify the subject. A claims call can use local verification or contact Auth. Count Auth HTTP separately.
2. [Household access](src/features/households/access.ts) uses React cache within a render. `checkSession` adds a standalone `household_session_is_valid` RPC. The subsequent members lookup filters by the verified subject and embeds the Household. Header, verified wrapper, latest change and page consumers share this result. A new endpoint request, action or refresh can check again. No approval carries over to another request.
3. The [Data API hook](supabase/migrations/20261218160000_account_recovery.sql) runs before authenticated PostgREST operations, including the validation RPC itself. [Current session rules](supabase/migrations/20261228100000_google_session.sql) match subject and session ID to a live, unexpired Auth session and confirmed account. Password, approved signup sessions and verified matching Google identities qualify. Recovery alone does not. RLS applies to invoker reads. Definer functions must check their own scope. The session RPC, activity and pantry action functions also call the session predicate internally.
4. [Grant checks](supabase/tests/authorization.sql) verify the hook configuration, public table RLS, invoker Shopping list, stock write restrictions and executable non-extension public RPC inventory by role. The disposable GraphQL endpoint has a disabled extension stub. Its revoked-session request still goes through the hook. Do not extrapolate to enabled GraphQL, direct SQL, Auth, Storage, Realtime or Edge Functions. The app uses user-context PostgREST for Household data. Privileged account operations, reminder jobs and unauthenticated bearer links have separate boundaries below.

### Access matrix

Test names below refer to [shopping-list](supabase/tests/shopping-list.test.mjs), [stock](supabase/tests/stock.test.mjs), [account-recovery](supabase/tests/account-recovery.test.mjs) and [reminders](supabase/tests/reminders.test.mjs). Each authenticated Data API row also requires the hook above.

| Path | Identity, actor and scope checks | Evidence and expected outcome |
| --- | --- | --- |
| Dashboard, Inventory, Shopping list, Activity, direct dialog links | Verified wrapper and page use Household access. `requireMembership` redirects signed-out callers to login and unassigned accounts to setup. Product queries filter by current Household and ID, active or archived state. Shopping list inherits Product policies. Stock history follows Product membership. Activity checks session and membership, roster joins the caller’s membership. Profiles are self-only. Categories are shared. | Shopping-list direct edit, verified setup and removal, stock foreign and unassigned accounts and Activity removal. No foreign Product, history, roster or private page markers. |
| Foreground, reconnect and explicit Retry | [HouseholdView](src/features/households/components/household-view.tsx) hides content and calls [household-access](src/app/household-access/route.ts). Private no-store response gives 401 signed out, 503 unavailable or 200 verified with subject and membership scope, including a valid account with no membership. Changed scope returns home. Same scope refreshes the protected page. | Two pantry sessions, expired cookies, sign-out, slow navigation and the authorization probe below. An outage must hide the header and main content. Retry requires fresh verification. |
| Add, Edit, stock, Bought, single and queued steps | [Product actions](src/features/products/actions.ts) compare the opening actor to verified claims. No separate session RPC before these writes. Create, edit and movement RPCs use the current database actor and lock membership before accepting a request receipt. Product ID must belong to the supplied Household. Unit, version where applicable and request ID protect edits, corrections and retry. Both roles may write. | Stock revoked/former members, concurrent changes and duplicate requests. Switching to another authorized account rejects Edit, stock steps, movement, Bought and archive without changing count, archive state or history. Retrying Edit as the original Member attributes one movement. |
| Direct Product metadata and archive/restore | Member-scoped RLS and column grants also expose metadata writes. Legacy `save_product` checks membership and Product scope but lacks the editor’s version and receipt contract. Archive and restore require explicit session validation and matching actor in the action, membership, Product, version, unit and receipt checks in SQL. | Stock foreign and unassigned, archive, stale versions and restoration. Direct quantity updates denied. Compare the original Product, history and action after denials. Treat direct metadata paths separately in #60. |
| Latest change, Undo, dismiss | Explicit session check on resolution. Latest, Undo and dismiss bind the action to the caller’s membership and session. Undo locks the Product and checks token and saved state. | Stock Undo and shopping-list lost response tests cover removal, stale state, retry and dismissal. A different account cannot undo or dismiss the original action even with its token. |
| Create, join, invitations | [Household](src/features/households/actions.ts) and [invitation actions](src/features/households/invitation-actions.ts) check session. Creation binds a confirmed account as Owner. Redemption locks a live one-use invitation and enforces one membership. Anonymous availability returns a boolean only. Creation and revocation of invitations and listing active invitations require current ownership. | Verified setup, join, downgrade and removal, dashboard pending invitations. After step-down, creation and revocation fail and the remaining Owner can revoke. |
| Rename and membership changes | Explicit session validation. Household update policy checks ownership. Membership RPC locks the Household and checks caller, target, role and last Owner. Promote/remove are Owner actions. Leave and step-down target self. These actions use the current caller and target IDs, without the Product form’s separate opening-actor comparison. | Household dialog downgrade, dashboard stale removal and direct denied rename preserve the Household name. |
| Reminder settings and delivery | Household access and matching membership ID, with Owner role for time zone. Database repeats current actor and role checks. Consent belongs to the caller and requires a verified address to enable. Anonymous unsubscribe uses a consent ID on confirmation. Delivery uses separate service-only claim, authorization and finish RPCs. | Direct downgrade and foreign consent checks preserve zone and subscription. Reminders covers unsubscribe, changed recipients, removed membership and retry. |
| Account lifecycle | Auth confirmation and password reset use restricted server operations for approval and one-use reset. Proxy renewal does not replace active-session checks. | Account-recovery raw tokens after password change and recovery OTP denial, [Google SQL](supabase/tests/google-session.sql) expiry, identity and revocation, app renewal below. Live provider and hosted configuration remain staging checks. |

### Reproduce the checks

Use the disposable release prerequisites from the save profiler above. Run sequentially. The save command enables navigation instrumentation in the same process so claims and Next render spans are visible. Each profiler replaces the integration phase. Run the normal release check separately.

```sh
npm run lint
npm run typecheck
CHECK_CHROME=1 bash scripts/check-release.sh --webpack
PROFILE_AUTHORIZATION=1 bash scripts/check-release.sh --webpack
PROFILE_NAVIGATION=1 PROFILE_WARM=5 bash scripts/check-release.sh --webpack
PROFILE_INTERACTIONS=1 PROFILE_WARM=5 bash scripts/check-release.sh --webpack
PROFILE_SAVES=1 PROFILE_NAVIGATION=1 PROFILE_WARM=5 bash scripts/check-release.sh --webpack
PROFILE_ACTIONS=1 PROFILE_WARM=5 bash scripts/check-release.sh --webpack
```

The authorization probe shortens JWT lifetime to 120 seconds only in the temporary config. It injects a 503 with zero retry delay at each of the session and membership calls in turn, checks the endpoint, direct Inventory response and hidden UI on focus, then releases the fault and clicks Retry. With about 85 seconds left, Proxy returned new cookies. A network-disabled reader verified that the replacement expiry advanced. The next request retained the verified scope without another cookie write. The SQL probe uses a synthetic authenticated session in a rolled-back transaction. One direct call to the pre-request function took 0.938 ms and 1,000 repeats averaged 0.025 ms each. This isolates function execution, excludes HTTP and policy work and does not measure individual production queries.

### Call counts and timing

Local Apple M4 Pro, macOS 27.3.1, Node 26.13.0 (outside recommended 22/24), Next 16.5.2 Webpack and headless Chrome 159.0.8154.113. Loopback with ten low-stock Products and an Owner. Saves grow the fixture to 16. Actions use a fresh Household and page each round. Setup and join use separate new accounts and an empty Household. Membership measures promotion. Unsubscribe uses an anonymous, well-formed unused consent ID to measure a no-op confirmation. The reminder suite separately verifies real opt-out. Browser width was 1366 except dialogs at 1440. Each pair is first / median of five repeats, with equal values printed once. Direct visits and Back/Forward are single observations. Only the initial direct Dashboard starts a cold browser circuit. Other first samples can share server and browser caches. Five repeats establish counts and approximate costs. Use at least 20 for performance budgets.

**Counts** give Proxy claims · server claims · standalone session RPC · membership query · total Data API calls. The last count includes the preceding two database operations and indicates expected hook invocations for these successful authenticated requests. It is derived from completed HTTP spans, not a database counter. Shell traffic contributes Proxy calls. **Times** are milliseconds of merged intervals within each column. Render includes nested work and can include background shells, so do not sum columns. End measures usability for navigation, field or focus readiness for dialogs, confirmation for saves, and server POST completion from set_reminder_time_zone onward. The action profiler waits for the UI outcome and 300 ms of network quiet before collecting spans. Keep only aggregate numbers and operation names.

| Interaction | Counts | Proxy | Claims | Session | Membership | Render | End |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| direct / | 11 · 1 · 1 · 1 · 9 | 35.7 | 8.9 | 8.9 | 6.3 | 150.4 | 376.3 |
| link /inventory | 1 · 1 · 1 · 1 · 6 | 0.6/1.5 | 1.3/0.9 | 4.8/7.2 | 4.1 | 40.7/31.7 | 68/331.3 |
| link /shopping-list | 1 · 1 · 1 · 1 · 6 | 1.9/0.7 | 0.8/0.7 | 5.6/6.3 | 5.5/3.7 | 34.1/30 | 330/331.4 |
| link /activity | 1 · 1 · 1 · 1 · 7 | 0.6/1 | 0.7/0.8 | 4.4/5.5 | 3.7/4.5 | 30.7/32.3 | 331.3/331.1 |
| link / | 1 · 1 · 1 · 1 · 9 | 1.8/1 | 1.8/0.9 | 5.6/8 | 3.3 | 46.6/36.9 | 329.7/331.3 |
| back /activity | 0 · 0 · 0 · 0 · 0 | 0 | 0 | 0 | 0 | 1.5 | 10.8 |
| forward / | 0 · 0 · 0 · 0 · 0 | 0 | 0 | 0 | 0 | 1.7 | 6.8 |
| focus / | 6 · 2 · 2 · 2 · 11 | 7.3/6.4 | 1.3/1.7 | 10.7/11.3 | 6.1/6.2 | 52.7/55.7 | 56.3/60.4 |
| reconnect / | 6 · 2 · 2 · 2 · 11 | 4.9/5.3 | 1/1.4 | 8/9.5 | 8.7/6.4 | 47.7/48.1 | 57/55.1 |
| direct /inventory | 7 · 1 · 1 · 1 · 6 | 6.7 | 2.4 | 5.2 | 6.9 | 47.4 | 345 |
| direct /shopping-list | 7 · 1 · 1 · 1 · 6 | 7.9 | 2.2 | 6.1 | 4.3 | 44.7 | 344.1 |
| direct /activity | 10 · 1 · 1 · 1 · 7 | 11.5 | 2.3 | 5.9 | 3.8 | 40.1 | 328.4 |
| settings open | 0 · 0 · 0 · 0 · 0 | 0 | 0 | 0 | 0 | 0 | 47/15.1 |
| settings escape | 0 · 0 · 0 · 0 · 0 | 0 | 0 | 0 | 0 | 0 | 11/14.2 |
| add open | 2/1 · 1 · 1 · 1 · 7 | 2.4/0.6 | 1.9/0.6 | 5.5/3.8 | 3.8/2.4 | 37.6/26.9 | 46.5/32.3 |
| add escape | 1 · 1 · 1 · 1 · 6 | 0.5/0.6 | 0.6 | 5.5/3.4 | 2.7 | 25.8/24.8 | 30.5/30.8 |
| edit open | 2/1 · 1 · 1 · 1 · 8 | 2.8/0.5 | 0.8/0.6 | 5.5/6.7 | 3.6/3.4 | 43.3/27.7 | 47.2/32 |
| edit escape | 1 · 1 · 1 · 1 · 6 | 0.6/0.5 | 1.6/0.6 | 3.1/3.5 | 2.5 | 28.1/25 | 31.2/30.3 |
| bought open | 2/1 · 1 · 1 · 1 · 6 | 1.1/0.5 | 0.6 | 6.4/6 | 4.1/3.5 | 31.1/27.3 | 35/32.1 |
| bought escape | 1 · 1 · 1 · 1 · 6 | 0.5 | 0.5/0.6 | 3.4/4 | 2.4/3.3 | 26.9/26 | 30.9 |
| add | 2 · 2 · 1 · 1 · 7 | 1.4/1.2 | 9.7/3 | 5.6/4 | 4.7/2.9 | 119.3/51.2 | 113.8/63.8 |
| rename | 2 · 2 · 1 · 1 · 7 | 1.1/1 | 1.7/1.3 | 4.2/3.7 | 5.7/3 | 47.2/43.5 | 51.2/48.6 |
| stock | 2 · 2 · 1 · 1 · 7 | 1 | 1.1/1.3 | 3.7/3.6 | 3.3/2.9 | 41.9/40.8 | 52.9/49.9 |
| single | 1 · 2 · 1 · 1 · 7 | 0.5 | 1.4 | 3/3.1 | 2.7 | 26.5/24.6 | 29.9/32.1 |
| burst | 3 · 6 · 3 · 3 · 21 | 2/3.2 | 5.2/5.9 | 13.2/11.1 | 9.4/9.5 | 56.5/53.4 | 65.7/48.3 |
| bought | 2 · 2 · 1 · 1 · 7 | 1.1/1 | 1.1/1.4 | 3.9/4 | 2.6/3 | 39.5/43.4 | 47.6 |
| shopping-single | 1 · 2 · 1 · 1 · 7 | 0.5 | 1.5 | 3.5/3.6 | 2.8 | 27.9/27.3 | 30.5/32.1 |
| shopping-burst | 3 · 6 · 3 · 3 · 21 | 2.5/2.8 | 7.3/5.9 | 13.9/13.1 | 12.2/11.8 | 60.2/58 | 64.2/48.7 |
| set_reminder_time_zone | 12 · 2 · 2 · 2 · 12 | 18.6/14.3 | 7.2/1.7 | 9/9.5 | 5.8/6.2 | 143.4/81.9 | 108/60.6 |
| set_reminder_consent | 11/12 · 2 · 2 · 2 · 12 | 18.6/14.8 | 3.8/1.6 | 10.7/10.1 | 6.6/5.6 | 124.2/95.2 | 57.4/44.1 |
| households | 12 · 2 · 2 · 1 · 11 | 16.7/13.9 | 4.4/1.6 | 9/8.7 | 2.6/2.2 | 112.7/84.7 | 49.3/36.2 |
| create_household_invitation | 12 · 2 · 2 · 1 · 11 | 18.5/13.2 | 3.8/1.7 | 10.5/9.9 | 2.5/2.4 | 75.9/63.3 | 50.9/40.5 |
| revoke_household_invitation | 12 · 2 · 2 · 1 · 11 | 11.1/14.5 | 2.3/2.1 | 10.2/9.1 | 2.8/2.6 | 70.2/64 | 46.1/41.6 |
| undo_pantry_action | 9 · 2 · 2 · 1 · 8 | 14.3/14 | 3.9/2 | 10.8/9.2 | 2.4/2.6 | 91.9/82.9 | 42.8/36.1 |
| dismiss_pantry_action | 9 · 2 · 2 · 1 · 8 | 9.1/10.3 | 2.5/1.9 | 5.5/10.4 | 1.9/2.8 | 78.9/80.7 | 29.1/39.7 |
| change_product_archive | 9 · 2 · 2 · 1 · 9 | 12/9.8 | 3.9/1.2 | 9.5/10.9 | 3/2.6 | 97.8/87.8 | 62.7/54.3 |
| restore | 9 · 2 · 2 · 1 · 8 | 9.5/11.1 | 2.1/1.9 | 7.1/10.3 | 2.6/2.5 | 83.1/80.4 | 45.9/49.7 |
| create_household | 9 · 2 · 2 · 1 · 11 | 11.7/9 | 1.3/1.4 | 8/10.2 | 4.9/4.8 | 71/52.6 | 62/47.3 |
| redeem_household_invitation | 9 · 2 · 2 · 1 · 10 | 10.7/9.7 | 1.9/1.2 | 9/10.8 | 3.1/2.7 | 58.9/55.7 | 50.9/53.5 |
| change_household_membership | 8 · 2 · 2 · 1 · 11 | 10.2/9.2 | 2.3 | 7.1/9.5 | 2.4/2.6 | 59/61.7 | 38.3/38.1 |
| unsubscribe_reminder_digest | 2 · 0 · 0 · 0 · 1 | 0.1 | 0 | 0 | 0 | 17.2/14.9 | 10.6/8.8 |

Typing, search, filtering and layout changes made no access calls. The first routed open included one shell prefetch. Back and Forward reused the current document in this circuit. Those zero-call observations do not establish fresh authorization. Keep #21 coverage for offline, reconnect and history transitions.

- **#71 reads.** Compare links on the same fixture and inspect `claimsCalls`, `household_session_is_validCalls`, `membersCalls`, `dataApiCalls` and usable time. One protected render already shares one session and membership pair. Focus and reconnect each verified twice across separate requests. The access endpoint adds two calls to the nine-call Dashboard render. Preserve unavailable, signed-out and unassigned outcomes when investigating #91.
- **#60 writes.** All Product submissions and steps had zero `preflightSessionCalls`. The session and membership calls in those rows belong to refresh. Each accepted tap wrote once. Compare the mutation, refresh and confirmed intervals independently. Archive, Undo, invitations and Household rename explicitly verify before the action and again on render. Reminder changes also check membership at both boundaries.
- **Remaining coverage.** The matrix combines direct grants, negative cases and representative browser flows. These local runs cannot establish hosted latency or fully cold per-route performance. The anonymous unsubscribe call has no authenticated session predicate. All six invitation joins completed. Next.js logged a prerendering error about a clock read during Auth initialization on each invitation visit. Investigate the request boundary separately before relying on invitation prerendering. No production code was changed for this baseline. Retest each open dialog and queued action under #92. Use #93 for rollout gates and #89 for hosted comparisons. No authorization optimization follows from these local timings alone.
