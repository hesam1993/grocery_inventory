# Grocery Inventory

A web app for tracking groceries and stock levels in a shared household. The app uses Next.js, TypeScript, and Supabase.

## Run locally

Use Node.js 22.13 or later in the Node 22 series, or Node.js 24 LTS. Start Docker before running the local Supabase stack.

Run the following from the repository root.

```sh
cd grocery-pwa
npm ci
npx supabase start
```

Copy `.env.example` to `.env.local` if you do not already have one. Use the local API URL and publishable key from `npx supabase status` for `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Keep environment values in your local file.

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000).

The product inventory migration installs the shared, read-only category catalog in every environment. It includes common grocery categories and **Other**. Existing categories are kept, and a separate seed file is unnecessary for product setup.

Before upgrading a database with imported products, check that their stock units and quantities match the supported rules. Use whole quantities for **each** and up to three decimal places for **g**, **kg**, **mL**, and **L**. Resolve incompatible values against the source records before applying the migration.

## Checks

Run these commands from `grocery-pwa`.

```sh
npm run lint
npm run typecheck
npm run build
```

## Repository layout

- `grocery-pwa/src/app/` contains routes, layouts, and route handlers.
- `grocery-pwa/src/features/` contains feature components and actions.
- `grocery-pwa/src/lib/` and `grocery-pwa/src/types/` contain shared tooling and types.
- `grocery-pwa/public/` contains static assets.
- `grocery-pwa/supabase/` contains local Supabase configuration and versioned SQL migrations.
