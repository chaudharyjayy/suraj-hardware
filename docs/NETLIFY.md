# Suraj Hardware on Netlify

Use the reviewed GitHub branch with the included netlify.toml. Keep the repository root as the base. Every build runs the test suite. Only dist/ is published. The local SQLite database, backups and passwords stay on the shop computer.

## Pages

The public homepage always serves the delivery storefront. Staff go directly to /admin. The two-role offline training tool lives at /tour.html only. The first-visit guide in the storefront stays within the customer experience. Until the database is connected, the catalogue stays empty and all writes and owner access stay locked.

## Connected test shop

Use a dedicated test project. The online preview starts separately from local data. Only the owner-supplied product reference is included as an unverified draft. Use fictional customer data. Payments and rider bookings are simulations.

1. Run the migration in supabase/migrations once against an empty Supabase preview project. The browser has no table permissions.
2. Generate a random 32-byte key and preserve it securely as SHOP_VAULT_KEY (64 lowercase hex characters). Losing the key makes the test database unreadable. Keep every secret out of Git, chat, logs and client code.
3. On Netlify configure the production Functions environment with SHOP_MODE=connected, SUPABASE_URL, SUPABASE_SECRET_KEY and SHOP_VAULT_KEY. Only the canonical HTTPS origin may use the backend. Deploy previews always stay read-only. Use Node 24.8 or later.
4. Set up Google as a web OAuth client. Register the Supabase Auth callback URL shown in the project's Google provider settings. Save the client ID and secret in Supabase. Add the exact https://suraj-hardware.netlify.app/api/auth/google/callback redirect to Supabase Auth. Use only the Google provider. Set SUPABASE_PUBLISHABLE_KEY and SHOP_GOOGLE_ENABLED=true on Netlify after setup.
5. Sign in on the storefront with the owner's Google account. Match the verified account under Authentication > Users. Set SHOP_OWNER_GOOGLE_ID to that exact Supabase user UUID and redeploy. Only that account can sign in at /admin. Do not use the first account created as an automatic owner. Until the approved owner is configured, orders stay closed. Passwords are disabled on the hosted shop by default. Local password credentials stay local.
6. Run node scripts/verify-shop.mjs against the public site. Test sign-in, checkout and stock updates with fictional data only. Account orders follow the signed-in account. Guest orders stay in their original browser. Signing in never imports previous guest records from a shared computer.

## Scope

This is a low-volume test adapter. Each request loads one encrypted Supabase snapshot. A write updates it only if its revision still matches. A conflict returns 409 and requires a refresh. Owner sessions persist in the encrypted snapshot. Expiry is checked on requests. Rate limits and timing samples are local to each warm function. The online preview has no scheduled local backups. Keep the dataset small and use compressed test photos. The encrypted snapshot has a 16 MB guard. Replays and logs accumulate. Before real traffic, move to row-level transactions, dedicated photo storage, shared limits, retention and tested backups. No live payment or courier credentials belong here.

## Private shop reports

Supabase remains authoritative. Use a dedicated Google service account with the Sheets API and editor access only to the shop report. Configure SHOP_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY as server settings in production. Keep the file restricted. Sign-in does not request customer Drive permissions.

The three report tabs are Summary, Orders and Stock. Keep their first rows. The sync replaces the remaining values in columns A:B, A:H and A:G respectively. Use a separate tab for notes. It runs in the background after a committed inventory or order change, with an hourly refresh for missed updates. Overlapping writes may briefly show an older report. Check the source revision and last refresh. Payment totals reflect test data. No names of customers, addresses, phone numbers, private messages or access tokens are exported.

## Optional Gemini suggestions

Enable SHOP_GEMINI_ENABLED=true and set GEMINI_API_KEY only after confirming the project's billing and quotas. Set a low provider quota. Stock → Add product allows the owner to send up to 400 characters of product label text. Each click can call Gemini 3.1 Flash-Lite once. A warm function limits requests to five per minute. This is not a global cost cap. Never paste personal or confidential data. The app only offers exact parts of the submitted label, requires a click per field and never assigns price, quantity on hand, approval or publication status.
