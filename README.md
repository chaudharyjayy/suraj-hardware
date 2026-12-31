# Suraj Hardware | private checkout preview

This is a local test shop for paint, plumbing and electrical supplies in Pune. It starts with an empty catalogue. The source is public. The local version keeps its data on the shop computer. The hosted test version uses Supabase and can mirror a limited set of fields to a private Google Sheet. Payments and Porter events are simulations.

See [Netlify and Supabase test hosting](docs/NETLIFY.md) for the separate hosted preview. Customer checkout is delivery only. The rider collects the parcel from the shop.

## Try both sides in a minute

Use **Start tour** in the storefront. For a separate two-sided rehearsal, run `python3 make-tour.py` from a clone of this repository and open the generated walkthrough in a browser. This file works without Node or a network. Use **Start tour → Plumbing fitting**. Practise checkout and payment. The page switches to the shopkeeper automatically. Confirm the check, mark packed, request Porter and simulate confirmation. Try cancelling the rider before pickup. Rebook, confirm again, mark picked up, arrived and delivered. Select **Customer → Orders → DEMO-001** to see the same order. The paint brush example follows the same delivery steps.

The rehearsal keeps one practice order in memory. Product prices, actual destination, contact number and quantities on hand stay unset. The desktop width switch constrains the view to 360 CSS pixels. A red outline on that switch flags detected horizontal overflow. The tour never saves a listing, pays, dispatches or submits owner settings. Reload to reset.

## Run the complete preview

Use Node.js 24.8 or newer with built-in SQLite and Argon2 support. Developed with Node 24.24. Run npm install for the optional hosted Sheets integration. Clone this repository into a new folder. On Mac open **Start.command** or run the following in that folder.

```sh
node start.mjs
```

- Open http://127.0.0.1:3016/ and http://127.0.0.1:3016/admin in separate tabs. Set PORT before startup to choose another port.
- On first run the preview creates the owner account. Finder selects the temporary .local/staff.txt on Mac. The staff ID is owner. Save the generated password in your password manager, then remove that text file. Do not share the credentials or the .local folder. If Finder hides .local, use Command + Shift + period.
- Settings shows missing shop details and a margin calculator. Enter a fee only after getting a quote. One exact city and locality per PIN is supported. A match is a preliminary shop rule. It does not confirm courier serviceability.
- Stock → Add product saves an incomplete record as a draft. Enter one variant per listing, photo, selling price in rupees, pack quantity, unit, specification, stock and fulfilment, then verify it to list it. Mark plumbing fittings and enter diameter and thread. Dry local products need an approval reference. Keep liquids enquiry only. The dashboard includes an unverified primer draft with no shop price or stock. Check the actual product yourself. Text checks cannot identify all liquids.
- Use fictional personal details for checkout. Delivery requires an eligible basket and configured zone. The shop receives one test payment covering goods and delivery. There is no automatic dispatch. Follow PORTER.md for the full order, return and refund workflow. Staff refresh the queue to see changes. Customers can refresh an open order or wait for its 15-second update. Guest orders and messages are limited to the same browser cookie for seven days.
- Use Ctrl or Command + K for quick navigation. The stock screen also supports N and slash. The owner can pause or resume multiple listings, adjust stock, view sign-ins and revoke another session. Use a second browser profile to try this.
- Stop the server with Ctrl + C. The walkthrough test requires Python 3. For the full test suite run `npm test` from this folder. Each integration test creates disposable data. To rebuild the offline walkthrough after editing public templates run `python3 make-tour.py`.

## Project layout

- `config/`: environment parsing and server limits. Copy `.env.example` to `.env` for local changes (`PORT`, `DATA_DIR`, `LOCAL_TLS`, `REDIS_URL`).
- `src/`: server code. `server/` is the HTTP edge, `store/` holds state and use cases, `domain/` has pure rules and `infra/` has storage adapters.
- `public/`: browser assets. `css/` and `js/` hold the storefront and shop desk; `js/state.js` and `js/ui.js` hold shared state and markup helpers.
- `tests/`: Node test files. `docs/ARCHITECTURE.md` explains the layers, state and API routes. `docs/NEXT-WEBSITE-INTERACTIONS.md` keeps design notes for a future site.
- Run `npm start` (or `node start.mjs`) to use a local `.env` file when present.

## Security and operations in this version

- A loopback listener, restricted Host and Origin checks, signed guest cookie, staff session gate, staff CSRF token, HttpOnly SameSite Strict cookies, strict content policy, generic login failures, login and per-session limits, bounded payloads, timeouts and concurrency limits. The local server supports password-based owner sign-in and guests. Hosted Google sign-in is configured separately. Staff sessions live in memory and expire on restart or after eight hours.
- Default transport is local HTTP. For local TLS supply your own trusted certificate and key for 127.0.0.1 in .local/localhost.crt and .local/localhost.key and start with LOCAL_TLS=1. Cookies then use Secure. This switch requires local verification with your certificate.
- The shop never fetches customer-supplied URLs. Manual tracking accepts an HTTPS link that opens when a customer clicks it. Check links before recording them. WhatsApp opens only by customer choice if the owner supplies a number. Uploads are resized in the browser with WebP or JPEG output. The server checks size, declared format and file signatures. Full server-side image decoding and moderation are pending.
- The owner password is hashed with Argon2id. SQLite document values are encrypted with AES-256-GCM. File metadata, record kinds and keys are visible. The local key stored beside the database needs separate protection. Anyone with both can read the data. Use disk encryption and an external secret manager before public use. Only test data belongs here.
- Activity is visible in Settings. The latest 80 events can be downloaded through a one-minute URL bound to the current staff session. There is no immutable external log. JSON request logs contain a request ID and elapsed time. Settings shows the rolling local p95. The small workload test uses 80 reads of an empty catalog with eight concurrent requests. It cannot predict real capacity.
- Encrypted snapshots are made at startup when due, daily while running and on clean shutdown. The latest seven snapshots are kept locally. Make an independent protected off-device copy and keep the matching vault.key separately. To rehearse restore, stop the app, use a fresh clone, create a private .local folder there, copy a snapshot as shop.sqlite and its original vault.key, and launch the new copy. It generates separate staff credentials. Keep the original intact until verified. The test suite reopens a snapshot with its key.
- SQLite transactions, version guards, quotation expiry, a 15-minute stock hold and idempotency for writes. Payment and booking state are simulated. A failed payment releases the hold. Redelivery after a return is capped at one trial by design. The owner should confirm that rule before launch. Draft autosave is tab-local text only. Do not leave an unlocked owner browser unattended.
- See CACHE.md for the optional loopback Redis adapter and memory fallback. Redis was tested against a protocol fixture only. The cache coalesces reads. Public photos load separately. Stock checks at checkout read SQLite directly.

## Before accepting live orders

1. Confirm shop number and exact pickup pin on the map, hours, WhatsApp, actual stock, approved product photos, exact variants, prices and zones. Confirm the return, refund, delivery and privacy notices. Verify GST and invoicing with the CA.
2. Obtain the Porter account-specific guide, supported items, vehicle limits, exact pickup coordinates and actual quotes. Test the provider sandbox, authenticated callbacks, duplicate and delayed events, cancellations and returns. Verify a payment provider in test mode including confirmation, refunds and reconciliation. Replace all preview-only payment and booking controls before accepting customers.
3. Visually check on real mobile browsers. Test the header, search, tour, dialog scrolling, file conversion, payment actions, dashboard and both keyboard and touch use at 320, 360 and 390 px. Browser rendering and canvas conversion could not be verified in this build. UI tests exercise templates and handlers using DOM substitutes.
4. This is a single-process preview. There is no deployed firewall, external DDoS service, managed TLS, network egress policy, separate service mesh or mTLS. There are no cloud regions, replicas, load balancer, object storage, autoscaling, orchestration, distributed workers, streaming infrastructure, tracing exporter, automatic deployment rollback or external alerts. The current workload has no external booking jobs. Design a durable queue with reconciliation, retries and dead letters when that changes. Establish retention and data deletion rules. Measure a representative catalog before funding production infrastructure.
5. Public release, live payments and real trips each require explicit approval.
