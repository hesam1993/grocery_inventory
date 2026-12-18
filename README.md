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

Configure Supabase Auth with your app's HTTPS Site URL and SMTP. Use the confirmation,
recovery, and password-change templates under `supabase/templates/`, enable the password-change
notification, and set the email OTP expiration to 3,600 seconds. Apply the migrations before
enabling the account flows. Existing sessions created by a confirmation link before the
session-approval migration may require signing in again.

## Checks

```sh
npm run lint
npm run typecheck
npm run build
```

## Repository layout

- `src/app/` contains routes, layouts, and route handlers.
- `src/features/` contains feature components and actions.
- `src/lib/` and `src/types/` contain shared tooling and types.
- `public/` contains static assets.
- `supabase/` contains local Supabase configuration and versioned SQL migrations.
