# Local delivery at Suraj Hardware

This build has **no connection to Porter**. Requesting or confirming a rider exercises the local order workflow. A simulated confirmation comes from a separate staff action. A manual reference records what staff enter and carries no independent verification. Neither path creates a trip or sends customer details off this device. Use fictional contact details and booking references when testing.

## What Porter offers

Porter's [official API FAQ](https://porter.in/) describes order creation, webhooks and live tracking. It currently lists two-wheelers for API orders. [Porter Enterprise](https://porter.in/enterprise) describes prepaid wallet billing and trip management. These pages do not establish that this shop has API access or that a particular address, vehicle, package or product is eligible.

## Before any live integration

1. Ask Porter for the shop's account approval, test environment, current API guide, eligible vehicles, service areas, packing limits and written product exclusions. Leave paint, thinner and liquid adhesives on pickup until Porter approves the exact item. Verify the full pickup location, map pin, opening hours and dispatch contact.
2. Get actual quotes for representative destinations and package sizes. Compare product revenue and delivery collected with stock cost, packaging, payment fees and the carrier charge. Decide who covers any increase after checkout. The buyer pays the shop once and owes the rider nothing.
3. Have the owner approve customer notices, return terms and consent to share necessary delivery details. Confirm tax and invoicing with the CA. Keep test and production accounts separate. Store credentials only on the server, outside source and chat.
4. Implement the account-specific quote, booking, cancellation and tracking interfaces from Porter's supplied documentation. Keep shop payment and dispatch separate. An authenticated staff member must verify payment and stock, pack, then request a booking. Persist each request before sending. Only a verified provider response can confirm an API booking.
5. Reconcile ambiguous results with Porter before retrying or switching to manual booking. Duplicate, stale and out-of-order events must never create a second trip or move a parcel backwards. Verify webhook authenticity using the provider's documented mechanism. Match notifications to a specific attempt, retain an audit trail and hide internal notes from customers.
6. Test successful and rejected trips, timeouts, pre-pickup cancellation, failed delivery, recovery, redelivery and the full refund including delivery. Obtain separate owner approval before public release, accepting live payments or booking a real trip.

## Try the workflow privately

1. In the shop dashboard, complete an item and a delivery zone using your own verified details. Test the customer checkout with that exact PIN, locality and city. The order total includes the zone fee. A successful test payment leaves the order in **Paid**.
2. Verify payment and stock in the dashboard, then pack the items. Pickup orders can be marked ready for collection and collected. Delivery orders now allow a new simulated request or a manually recorded reference.
3. Request Porter. At this point the request is pending and there is no booking number. Confirm the simulation separately to create a demo reference, or decline the request to try again. For the manual path, record a distinct reference and optional HTTPS tracking link. No external site is queried.
4. Try cancelling the rider before pickup. The paid order stays open and keeps its original reference in the attempt log. A fresh attempt must get a new reference. After the rider collects the parcel, record arrival and then delivery.
5. To practice a failed delivery, record who has the parcel and where it is. Request its return and confirm receipt at the shop. Contact the buyer in the order thread. For a second trip, verify and pack again. This preview allows one redelivery after a return. A second return leads to a full demo refund.
6. If the shop cannot fulfil an order, resolve any active booking and recover any parcel first. Record the refund reason and the unavailable or damaged quantity for each line. Only the remaining units are added back to stock. The full amount is refunded in the simulation, even if stock is missing or damaged.
