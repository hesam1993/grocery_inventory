# Grocery Inventory

A shared pantry for households. Members track stock, see what needs restocking, and record purchases from a shared shopping list. The dashboard shows recent activity and lets members manage their household and opt in to low-stock emails.

## Architecture diagram

```mermaid
flowchart TD
    Client["Browser or installed web app"] -->|HTTPS| App["Next.js on Vercel"]
    App -->|Sign-in and sessions| Auth["Supabase Auth"]
    App -->|Household queries and actions| API["Supabase Data API"]
    Auth -->|Account emails| SMTP["SMTP"]
    API --> DB[("PostgreSQL")]
    Cron["Supabase Cron"] -->|Every 5 minutes| Digest["reminder-digests Edge Function"]
    Digest -->|Claim and record deliveries| API
    Digest -->|Low-stock emails| Resend["Resend"]
```

- **Household data** — [Next.js routes](src/app/) and [feature actions](src/features/) use the signed-in member’s session. [Database policies and functions](supabase/migrations/) enforce household access and apply stock changes.
- **Reminders** — The [Edge Function](supabase/functions/reminder-digests/) checks for eligible deliveries. An owner confirms the household time zone, then each member can opt in to a daily digest around 6 p.m. local time.

## Run locally

Use Node.js 22.13+ in the 22.x series or Node.js 24 LTS. Start Docker, then run these commands from the repository root.

```sh
npm ci
npx supabase start
npx supabase status
```

Copy [`.env.example`](.env.example) to `.env.local` if it doesn’t already exist. Fill in the values from the local Supabase CLI.

| Variable                               | Local value                                    |
| -------------------------------------- | ---------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Project URL                                    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key                                |
| `SUPABASE_SECRET_KEY`                  | Secret key for server-side account email flows |

Keep the secret key server-side. Run `npm run dev` and open [localhost:3000](http://localhost:3000). Use the Mailpit URL from `npx supabase status` to read local account emails.

### Optional Google sign-in

Leave `GOOGLE_AUTH_ORIGIN` empty for password-only development. To test Google, create a local web client using the [Google setup and rollout guide](OPERATIONS.md#google-sign-in). Export `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` to the Supabase CLI, enable `auth.external.google.enabled` in your local `supabase/config.jsonc` and restart the local stack. Keep the checked-in default disabled. Set `GOOGLE_AUTH_ORIGIN=http://127.0.0.1:3000` in `.env.local` and restart Next.js. Use that exact origin throughout the flow so the browser sends the PKCE cookie.

The release script uses placeholder Google credentials and stops before contacting Google. Complete the real-account checks in staging.

## Checks

```sh
npm run lint
npm run typecheck
npm run build
```

For integration tests, stop the development server and keep Docker running. Free ports 3000 and 55320–55329, then choose one command.

```sh
# Production build and integration tests
bash scripts/check-release.sh

# Include browser tests using locally installed Google Chrome
CHECK_CHROME=1 bash scripts/check-release.sh
```

The [release script](scripts/check-release.sh) applies migrations to a disposable Supabase project and removes it on exit. It replaces `.next`, so rebuild before using `npm start` with your usual database. Pass `--webpack` to the script to troubleshoot build issues.

See [Profile product saves and stock adjustments](OPERATIONS.md#profile-product-saves-and-stock-adjustments) for the repeatable Chrome benchmark and timing baseline.

## Deployment

[GitHub Actions](.github/workflows/ci.yml) runs checks on pushes and pull requests. Successful pushes to `develop` deploy the app to Vercel staging. See the [operations runbook](OPERATIONS.md) for database upgrades, hosted email, reminders, production rollout and recovery.
