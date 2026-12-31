# Architecture

The local Suraj Hardware app is a single-process Node.js preview. The [Netlify test adapter](NETLIFY.md) shares the same order logic and uses Supabase for persistence. It has no npm dependencies: it uses Node's built-in SQLite, crypto (Argon2 + AES-256-GCM), HTTP server and test runner. Payments and Porter are simulated, and every local listener stays on loopback.

## Folder layout

```
config/            Environment parsing and server limits
  env.mjs            Reads PORT, DATA_DIR, LOCAL_TLS, REDIS_URL
  limits.mjs         Request size, rate limits, session TTL, backup schedule
src/
  server/          HTTP edge and process lifecycle
    launch.mjs       Wires config, vault, store, cache, sessions, snapshots, listener
    handler.mjs      Security headers, local-only checks, sessions, /api pipeline
    request.mjs      Cookie parsing, bounded JSON body, fixed-window limiter
    static.mjs       Preloads public/ files with ETag and Brotli
  store/           State and use cases (one SQLite transaction per request)
    index.mjs        Composes modules and registers routes
    docs.mjs         Encrypted document table (kind + key -> sealed JSON)
    starter.mjs      Adds the requested primer draft once without replacing owner edits
    inventory.mjs    Reserved and available stock from open checkouts
    settings.mjs     Shop details and delivery zones
    catalog.mjs      Product listing, editing, photos and stock logs
    quotes.mjs       Eligibility, delivery fee and quote snapshots
    orders.mjs       Placement, simulated payment, expiry, staff actions
    threads.mjs      Customer enquiries and staff replies
    audit.mjs        Recent activity log
  domain/          Pure rules with no database or HTTP access
    catalog.mjs      Product validation and publish gaps
    inventory.mjs    Paid item identity and refund recount rules
    dispatch.mjs     Order state machine (actions, transition)
    validators.mjs   Text, quantity, PIN and address normalisation
    errors.mjs       HttpError, requireThat, statusOf
  infra/           Storage and transport adapters
    vault.mjs        AES-256-GCM codec, Argon2 owner login, session HMAC
    cache.mjs        Optional loopback Redis + memory fallback for /products
    sessions.mjs     In-memory staff sessions
  shared/
    ids.mjs          Random ids, SHA-256 hashes, ISO timestamps
    router.mjs       Method + path router with :params
public/            Browser assets served from /
  index.html, admin.html
  css/               base.css, shop.css, admin.css
  js/                common.js, state.js, ui.js, shop.js, admin.js, tools.js,
                     order-actions.js, order-view.js, product-form.js, image.js
tests/             Node test files (unit, HTTP integration, UI smoke, tour)
docs/              Architecture and saved design notes
make-tour.py       Builds the offline walkthrough from public files
```

Server code is separated from browser code. `public/js/shop.js` is the storefront UI; `public/js/admin.js` is the shop desk. Neither file calculates prices, fees, eligibility or stock. Those values come from `/api/quote` and `/api/orders`.

## Request flow

1. `src/server/handler.mjs` checks the host, origin, request limits and security headers.
2. Static files are served from `public/`. API paths continue after `/api`.
3. Staff paths (`/api/staff/*`) need a session cookie; writes also need the session's CSRF token. Writes on every path need a valid guest cookie, same-origin headers and an `Idempotency-Key`.
4. The handler calls `store.call(method, path, body, guest, staff, key, actor)`.
5. `store.call` expires overdue orders, opens one `BEGIN IMMEDIATE` transaction, looks up the replay key, and matches the route in the router.
6. The route handler in `src/store/*.mjs` reads or changes state through `docs`. Writes are logged to the audit trail. The response and its request signature are stored for replay protection.
7. `handler.mjs` converts errors to JSON. `HttpError` keeps its status; unknown errors return a generic 500 message and log only the error type.

## State and persistence

- All records live in one SQLite table `docs(kind, key, value)`. Each value is JSON sealed with AES-256-GCM; the `kind/key` pair is authenticated data. Kinds include `config`, `zone`, `variant`, `stockLog`, `quote`, `order`, `thread`, `booking`, `replay` and `audit`.
- `src/store/index.mjs` owns all mutations. Route modules receive only the `docs` methods they need plus inventory or quote services.
- Stock counts are never below zero. Open checkouts (`status: 'new'`) hold stock through `inventory.stock()`; payment success subtracts the units, failure or expiry releases the hold, and a refund restores only units that were not marked damaged.
- A paid order locks its exact variant until handover or refund. Clearing stock leaves a draft. A refund preserves a blank count and flags a recount in the activity log.
- Prices, delivery fees and totals are computed on the server in `quotes.mjs`, hashed into `summaryRevision`, and rechecked when the order is created.
- Staff sessions live in memory; a restart signs staff out. Guest identity is a signed cookie.
- Backups are SQLite snapshots taken at startup when due, daily and on clean shutdown. Seven local snapshots are kept.

## API structure

Routes are declared beside their handlers and merged in `src/store/index.mjs`. Adding an endpoint means adding one `{ method, path, handler }` entry to the matching module's `routes` array. Path parameters use `:name` and arrive in `params`.

| Area | Method and path | Module |
| --- | --- | --- |
| Settings | `GET /config`, `GET/POST /staff/setup`, `POST /staff/zones`, `DELETE /staff/zones/:pin` | `settings.mjs` |
| Catalog | `GET /products`, `GET /photo/:sku`, `GET /staff/variants`, `POST /staff/products`, `PATCH /staff/variants/:sku` | `catalog.mjs` |
| Quotes | `POST /quote` | `quotes.mjs` |
| Orders | `POST /orders`, `GET /orders`, `GET /orders/:id`, `POST /orders/:id/payment`, `POST /orders/:id/simulate` | `orders.mjs` |
| Staff orders | `GET /staff/orders`, `GET /staff/orders/:id`, `POST /staff/orders/:id/actions` | `orders.mjs` |
| Enquiries | `GET /enquiries`, `GET /staff/enquiries`, `POST /enquiries`, `POST /enquiries/:id`, `POST /staff/enquiries/:id` | `threads.mjs` |
| Audit | `GET /staff/audit` | `index.mjs` + `audit.mjs` |
| Sessions | `GET/POST/DELETE /staff/session`, `GET /staff/devices`, `DELETE /staff/devices/:id`, `GET /staff/audit-link`, `GET /staff/audit-download` | `handler.mjs` |

Full request and response shapes are documented in [CONTRACT.md](../CONTRACT.md).

## Error handling

- Domain validation throws `HttpError` through `requireThat(condition, message, status)`. Messages are written for the customer or staff member who sees them.
- Unexpected failures become HTTP 500 with one generic message. The request id links the response to the JSON log line.
- The browser API client (`public/js/common.js`) retries one GET after a 503 or network failure, shows the server's message for other failures, and never retries a write automatically.
- Client storage helpers (`public/js/state.js`) catch denied or full storage.

## Configuration

`config/env.mjs` is the only code that reads environment variables for the server. `config/limits.mjs` holds server timeouts and rate limits. See [.env.example](../.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3016` | Loopback listener port |
| `DATA_DIR` | `./.local` | Folder for database, vault key, owner file, backups |
| `LOCAL_TLS` | unset | `1` enables HTTPS with `.local/localhost.key` and `.crt` |
| `REDIS_URL` | unset | Optional loopback Redis for the public catalog cache |

`npm start` and `Start.command` load `.env` when it exists. Never commit `.env`.

## Client state and components

- `public/js/common.js`: API client, HTML escaping, money and label formatting.
- `public/js/state.js`: small observable store (`createStore`) and guarded local/session storage helpers. The storefront cart uses it.
- `public/js/ui.js`: shared shop-desk markup helpers (fields, buttons, badges, icons).
- `public/js/order-actions.js`, `order-view.js`, `product-form.js`, `image.js`: order dialog content, order card, product form and photo resizing.
- `public/js/tools.js`: command palette, margin calculator and security panel.

## Tests and walkthrough

- `npm test` runs `node --test tests/*.test.mjs`: dispatch rules, cache, HTTP integration, reliability, shop/admin template smoke tests and the offline tour test.
- `python3 make-tour.py` bundles the public modules and `src/domain/dispatch.mjs` into one offline walkthrough. Edit the public modules or `make-tour.py` together.
- Tests use temporary data folders and fake credentials. They never touch `.local`.

## Adding a feature

1. Put pure rules in `src/domain/` and unit-test them.
2. Add storage or use-case code in `src/store/` using the injected `docs` methods.
3. Add a `routes` entry with `{ method, path, handler }`; the HTTP layer needs no change for normal JSON routes.
4. Add UI in `public/js/` and keep totals, eligibility and stock derived from server responses.
5. Keep files under 500 lines and run `npm test`.
