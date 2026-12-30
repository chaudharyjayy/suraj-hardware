# Suraj Hardware on Netlify

Use the reviewed GitHub branch with the included netlify.toml. Keep the repository root as the base. Every build runs the test suite. Only dist/ is published. The local SQLite database, backups and passwords stay on the shop computer.

## Pages

The public homepage always serves the delivery storefront. Staff go directly to /admin. The two-role offline training tool lives at /tour.html only. The first-visit guide in the storefront stays within the customer experience. Until the database is connected, the catalogue stays empty and all writes and owner access stay locked.

## Connected test shop

Use a dedicated test project. The online preview starts separately from local data. Only the owner-supplied product reference is included as an unverified draft. Use fictional customer data. Payments and rider bookings are simulations.

1. Run the migration in supabase/migrations once against an empty Supabase preview project. The browser has no table permissions.
2. Run `node scripts/prepare-host.mjs` once on the shop computer with Node 24.8 or newer. Store the owner sign-in from `.local/hosted-test/staff.txt` in a password manager and remove that text file. Preserve the vault key securely. Regenerating it would make existing encrypted records unreadable.
3. In Netlify's production context set AWS_LAMBDA_JS_RUNTIME to nodejs24.x. Use the server settings from the ignored functions.env file for SHOP_VAULT_KEY and SHOP_OWNER_HASH. Add SUPABASE_URL (the project HTTPS origin without a trailing slash) and SUPABASE_SECRET_KEY (the project's server secret). Keep secrets out of Git, browser code, chat, logs and untrusted builds. Configure secrets for Functions only where available.
4. Set SHOP_MODE to connected at build and runtime for the production context only. Redeploy. The function accepts only the primary HTTPS URL provided by Netlify. Other deploys show the read-only storefront.
5. Check /api/config for demo mode. Sign in at /admin. Verify the primer is a draft, add a fictional dry product and test zone, place a test order, then verify, pack and simulate the booking. Confirm stock, session and order status survive another request. The separate rehearsal remains available at /tour.html.

## Scope

This is a low-volume test adapter. Each request loads one encrypted Supabase snapshot. A write updates it only if its revision still matches. A conflict returns 409 and requires a refresh. Owner sessions persist in the encrypted snapshot. Expiry is checked on requests. Rate limits and timing samples are local to each warm function. The online preview has no scheduled local backups. Keep the dataset small and use compressed test photos. The encrypted snapshot has a 16 MB guard. Replays and logs accumulate. Before real traffic, move to row-level transactions, dedicated photo storage, shared limits, retention and tested backups. No live payment or courier credentials belong here.
