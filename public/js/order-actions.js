// Staff order action labels, grouping and dialog content.
import { money } from './common.js'
import { area, check, field, safe } from './ui.js'

export const actionNames = {
  VERIFY_STOCK: 'Verify payment & stock', PACK: 'Mark packed', READY: 'Ready for pickup', COLLECT: 'Mark collected',
  REQUEST_PORTER: 'Request Porter', CONFIRM_PORTER: 'Simulate confirmation', PORTER_DECLINED: 'Simulate decline',
  SAVE_BOOKING: 'Record manual booking', RIDER_CANCELLED: 'Rider cancelled', PARCEL_COLLECTED: 'Rider picked up',
  ARRIVED: 'Mark arrived', DELIVER: 'Mark delivered', DELIVERY_FAILED: 'Delivery failed',
  REQUEST_RETURN: 'Request return', RETURN_TO_SHOP: 'Received at shop', REQUEST_REFUND: 'Full refund',
}

export const orderGroup = order =>
  ['delivered', 'collected', 'refunded', 'payment_failed'].includes(order.status) ? 'closed'
    : ['delivery_failed', 'return_pending', 'rebook_needed', 'returned'].includes(order.status) ? 'attention' : 'active'

/** Dialog body for one staff action. Read-only: no request is sent here. */
export function actionPrompt(action, order) {
  const o = order
  const contents = {
    VERIFY_STOCK: `<p>Payment received · ${money(o.totalPaise)} in test mode</p>
      ${o.lines.map(l => `<p>${l.qty} × ${safe(l.name)} · ${safe(l.specs)}</p>`).join('')}
      ${check('confirmed', 'I checked the payment and all items are available.', false, 'required')}`,
    PACK: '<p>Confirm the parcel is packed and labelled. You can arrange handover next.</p>',
    READY: '<p>Confirm this order is ready at the shop.</p>',
    COLLECT: '<p>Confirm the customer collected this order.</p>',
    REQUEST_PORTER: `<p>From · ${safe(o.pickupAddress)}</p><p>To · ${safe(o.contact.name)} · ${safe(o.contact.phone)}</p>
      <p>${safe([o.destination?.addressLine, o.destination?.locality, o.destination?.city, o.destination?.pin].join(', '))}</p>
      <p class="note">Demo only. No details will leave this computer. The shop covers delivery. A separate confirmation is needed before pickup.</p>`,
    SAVE_BOOKING: `<p>Use a test reference. This records a staff entry only and does not contact Porter.</p>
      ${field('bookingRef', 'Booking reference', '', 'required minlength="2" maxlength="80"')}
      ${field('tracking', 'Tracking link (optional)', '', 'type="url" maxlength="1000"')}`,
    CONFIRM_PORTER: '<p>Generate a demo booking reference. The parcel stays with the shop until pickup.</p>',
    PORTER_DECLINED: '<p>The order will stay open for a new booking.</p>',
    RIDER_CANCELLED: '<p>Confirm the parcel is still at the shop. You can rebook without charging the customer.</p>',
    PARCEL_COLLECTED: '<p>Confirm the rider picked up the parcel.</p>',
    ARRIVED: '<p>Confirm the rider reached the delivery address.</p>',
    DELIVER: '<p>Confirm the customer has received the parcel.</p>',
    DELIVERY_FAILED: area('evidence', 'Where is the parcel and who has it?', '', 'required maxlength="500"') + '<small>Staff note only. Arrange its return next.</small>',
    REQUEST_RETURN: '<p>Confirm you arranged for the parcel to come back to the shop.</p>',
    RETURN_TO_SHOP: '<p>Confirm the parcel is physically back at the shop. Inspect the items before refunding or packing again.</p>',
    REQUEST_REFUND: `<p class="note warm">Refund ${money(o.totalPaise)} in test mode, including ${money(o.deliveryPaise)} for ${o.method === 'delivery' ? 'delivery' : 'pickup'}.</p>
      ${area('evidence', 'Reason for refund', '', 'required maxlength="500"')}
      <h3>Unavailable or damaged units</h3>
      <p>Enter the quantity that cannot go back into stock. Enter 0 if all units are sellable.</p>
      ${o.lines.map((l, k) => field('damaged' + k, safe(l.name) + ' · out of ' + l.qty, '', `type="number" min="0" max="${l.qty}" step="1" required inputmode="numeric"`)).join('')}`,
  }
  return `<strong>${safe(o.id)}</strong>${contents[action]}`
}
