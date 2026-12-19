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
