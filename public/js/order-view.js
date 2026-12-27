// Read-only order card used by the shop desk list.
import { label, money } from './common.js'
import { badge, btn, safe, when } from './ui.js'
import { actionNames, orderGroup } from './order-actions.js'

export function orderCard(o, i) {
  const p = o.porter, d = o.destination
  return `<article class="record stack">
    <div class="between">
      <div><small>${when(o.createdAt)} · ${o.method === 'delivery' ? 'Local delivery' : 'Shop pickup'}</small>
      <h2>${safe(o.id)}</h2></div>
      <div class="row">${badge('Payment · ' + label(o.paymentStatus), o.paymentStatus !== 'paid')}${badge(o.verified && o.status === 'paid' ? 'Stock verified' : label(o.status), orderGroup(o) === 'attention')}</div>
    </div>
    <div class="columns divide">
      <div class="stack tight">
        <h3>${safe(o.contact.name)} · ${safe(o.contact.phone)}</h3>
        <p>${safe(d ? [d.addressLine, d.locality, d.city, d.pin].join(', ') : o.pickupAddress)}</p>
        ${o.lines.map(l => `<div><strong>${l.qty} × ${safe(l.name)}</strong> · ${money(l.price == null ? null : l.price * l.qty)}
            <br><small>${safe(l.sku)} · ${safe(l.specs)}</small></div>`).join('')}
      </div>
      <div class="stack tight"><dl class="ledger">
        <div><dt>Items</dt><dd>${money(o.subtotalPaise)}</dd></div>
        <div><dt>${d ? 'Delivery' : 'Shop pickup'}</dt><dd>${money(o.deliveryPaise)}</dd></div>
        <div><dt>${o.refundState === 'refunded' ? 'Refunded' : 'Order total'}</dt><dd>${money(o.totalPaise)}</dd></div>
      </dl>
      ${d ? '<small>Shop pays the courier. Nothing due to the rider.</small>' : ''}
      </div>
    </div>
    ${p ? `<div class="note stack tight">
      <strong>Porter · ${safe(label(p.state))} · Attempt ${p.attempt} · ${p.source === 'manual' ? 'Entered by staff' : 'Simulation'}</strong>
      ${p.bookingRef ? `<span>${safe(p.bookingRef)} · ${when(p.confirmedAt)}</span>` : '<span>No booking confirmation yet.</span>'}
      ${p.tracking ? `<span>Tracking · ${safe(p.tracking)}</span>` : ''}
    </div>` : ''}
    ${o.evidence ? `<p class="note warm">Staff note · ${safe(o.evidence)}</p>` : ''}
    <p><strong>Customer sees</strong> · ${safe(o.customerUpdate)}</p>
    ${o.actions.length ? `<div class="row actions">${o.actions.map((a, j) => btn('action-' + a, actionNames[a], a === 'REQUEST_REFUND' ? 'warn' : j ? 'quiet' : '', i)).join('')}</div>` : ''}
    <details class="divide"><summary>Order history</summary>
      <div class="stack tight">
        ${o.history.map(h => `<p>${when(h.occurredAt)} · ${safe(label(h.status))}</p>`).join('')}
        ${(o.attempts || []).map(a => `<p>Attempt ${a.attempt} · ${safe(label(a.state))} · ${safe(a.bookingRef || 'No reference')}</p>`).join('')}
      </div>
    </details>
  </article>`
}
