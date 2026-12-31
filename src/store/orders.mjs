// Order lifecycle: placement, simulated payment, expiry and staff actions.
import { reconcileReturn } from '../domain/inventory.mjs'
import { isListed, deliveryApproved } from '../domain/catalog.mjs'
import { HttpError, requireThat } from '../domain/errors.mjs'
import { str, num } from '../domain/validators.mjs'
import { actions, transition } from '../domain/dispatch.mjs'
import { id, hash, nowIso } from '../shared/ids.mjs'

const ORDER_TTL_MS = 15 * 60 * 1000
const MAX_OPEN_ORDERS_PER_GUEST = 3
const DISPATCH_SENSITIVE_ACTIONS = ['REQUEST_PORTER', 'CONFIRM_PORTER', 'SAVE_BOOKING', 'PARCEL_COLLECTED']
const PORTER_PUBLIC_FIELDS = ['state', 'bookingRef', 'tracking', 'source', 'attempt', 'confirmedAt']

export function createOrders({ get, all, put, find, quotes, audit }) {
  const { compute } = quotes

  function display(order, staff) {
    if (staff) {
      const { guest, paymentId, ...details } = order
      return { ...details, actions: actions(order) }
    }
    const {
      id: orderId, createdAt, expiresAt, status, paymentStatus, refundState, refundPaise, method,
      subtotalPaise, deliveryPaise, totalPaise, customerUpdate, lines, history, porter, pickupAddress,
    } = order
    return {
      id: orderId, createdAt, expiresAt, status, paymentStatus, refundState, refundPaise, method,
      subtotalPaise, deliveryPaise, totalPaise, customerUpdate, lines, history, pickupAddress,
      porter: porter && Object.fromEntries(PORTER_PUBLIC_FIELDS.map(key => [key, porter[key]])),
    }
  }

  function update(order, action) {
    order.version++
    order.history.push({ status: order.status, occurredAt: nowIso(), action })
    return put('order', order.id, order)
  }

  function expire() {
    let expired = 0
    for (const order of all('order')) {
      if (order.status !== 'new' || Date.parse(order.expiresAt) > Date.now()) continue
      order.status = 'payment_failed'
      order.paymentStatus = 'failed'
      order.customerUpdate = 'The payment window closed. Start a new checkout.'
      update(order, 'EXPIRED')
      expired++
    }
    return expired
  }

  function ownOrder(orderId, guest, staff) {
    const order = find('order', orderId)
    requireThat(staff || order.guest === guest, 'Record not found.', 404)
    return order
  }

  function create(body, guest) {
    const quote = find('quote', str(body.quoteId))
    requireThat(quote.guest === guest && body.summaryRevision === quote.summaryRevision, 'Review the total again.', 409)
    if (quote.orderId) return display(find('order', quote.orderId), false)
    requireThat(Date.parse(quote.expiresAt) > Date.now(), 'This quote expired. Check the total again.', 409)
    const view = compute(quote.request)
    requireThat(hash(JSON.stringify(view)) === quote.summaryRevision, 'Availability or pricing changed. Check the total again.', 409)
    const contact = {
      name: str(body.contact?.name, 100, true),
      phone: str(body.contact?.phone, 24, true).replace(/[ ()-]/g, ''),
    }
    requireThat(/^(?:\+?91)?[6-9]\d{9}$/.test(contact.phone), 'Check the mobile number.')
    requireThat(all('order').filter(order => order.guest === guest && order.status === 'new').length < MAX_OPEN_ORDERS_PER_GUEST,
      'Finish an existing checkout before starting another.', 429)
    const order = {
      ...view,
      id: 'DEMO-' + id().slice(0, 12).toUpperCase(),
      guest,
      version: 0,
      contact,
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + ORDER_TTL_MS).toISOString(),
      status: 'new',
      history: [],
      attempts: [],
      porter: null,
      paymentStatus: 'unpaid',
      refundState: 'none',
      verified: false,
      customerUpdate: 'Complete your test payment within 15 minutes.',
    }
    quote.orderId = order.id
    put('quote', quote.id, quote)
    return display(update(order, 'PLACED'), false)
  }

  function payment(order, stage, body) {
    requireThat(order.method === 'delivery' || order.status !== 'new', 'Start a new delivery order.', 409)
    if (stage === 'payment') {
      requireThat(order.status === 'new', 'This checkout is closed.', 409)
      if (!order.paymentId) {
        order.paymentId = id()
        put('order', order.id, order)
      }
      return { paymentId: order.paymentId }
    }
    requireThat(order.paymentId && order.paymentId === body.paymentId && typeof body.success === 'boolean', 'Check the test payment.')
    if (order.status !== 'new') return display(order, false)
    if (body.success) {
      for (const line of order.lines) {
        const variant = find('variant', line.sku)
        requireThat(isListed(variant) && deliveryApproved(variant.data) && variant.data.count >= line.qty, 'Stock is on hold. No payment was taken.', 409)
        variant.data.count -= line.qty
        variant.revision++
        put('variant', line.sku, variant)
      }
      order.status = 'paid'
      order.paymentStatus = 'paid'
      order.customerUpdate = 'Payment received in test mode. The shop will check your items.'
    } else {
      order.status = 'payment_failed'
      order.paymentStatus = 'failed'
      order.customerUpdate = 'Test payment failed. No charge was made.'
    }
    return display(update(order, order.status.toUpperCase()), false)
  }

  function advance(order, body) {
    requireThat(body.expectedVersion === order.version, 'Order has changed. Refresh before updating.', 409)
    requireThat(actions(order).includes(body.action), 'This action is unavailable at the current stage.', 409)
    if (DISPATCH_SENSITIVE_ACTIONS.includes(body.action)) {
      for (const line of order.lines) {
        const variant = find('variant', line.sku)
        const eligible = isListed(variant) && deliveryApproved(variant.data) && variant.data.name === line.name
        requireThat(eligible, 'Delivery eligibility changed. Hold the parcel and review the listing.', 409)
      }
    }
    let next
    try {
      next = transition(order, body.action, body.payload ?? {}, nowIso())
    } catch (error) {
      throw new HttpError(error.message, 400)
    }
    if (['SAVE_BOOKING', 'CONFIRM_PORTER'].includes(body.action)) {
      const ref = str(next.porter.bookingRef, 180, true).toUpperCase()
      requireThat(!get('booking', ref), 'This booking reference was already recorded.', 409)
      put('booking', ref, order.id)
    }
    if (next.paymentStatus === 'refunded' && order.paymentStatus === 'paid') {
      for (const line of order.lines) {
        const variant = find('variant', line.sku)
        const unavailable = num(next.damaged[line.sku], 0, line.qty)
        const { count, restored, pendingRecount } = reconcileReturn(variant.data.count, line.qty, unavailable)
        variant.data.count = count
        if (pendingRecount) audit.record('system', 'Recount ' + line.sku + ' after refund', order.id)
        variant.revision++
        put('variant', line.sku, variant)
        put('stockLog', id(), { at: nowIso(), sku: line.sku, orderId: order.id, restored, pendingRecount, reason: 'refund reconciliation' })
      }
    }
    return display(update(next, body.action), true)
  }

  const routes = [
    { method: 'POST', path: '/orders', handler: ({ body, guest }) => create(body, guest) },
    {
      method: 'GET',
      path: '/orders',
      handler: ({ guest }) => ({ orders: all('order').filter(order => order.guest === guest).map(order => display(order, false)) }),
    },
    { method: 'GET', path: '/staff/orders', handler: () => ({ orders: all('order').map(order => display(order, true)) }) },
    {
      method: 'GET',
      path: '/orders/:id',
      handler: ({ params, guest, staff }) => display(ownOrder(params.id, guest, staff), staff),
    },
    {
      method: 'GET',
      path: '/staff/orders/:id',
      handler: ({ params, guest, staff }) => display(ownOrder(params.id, guest, staff), staff),
    },
    {
      method: 'POST',
      path: '/orders/:id/payment',
      handler: ({ params, body, guest, staff }) => payment(ownOrder(params.id, guest, staff), 'payment', body),
    },
    {
      method: 'POST',
      path: '/orders/:id/simulate',
      handler: ({ params, body, guest, staff }) => payment(ownOrder(params.id, guest, staff), 'simulate', body),
    },
    {
      method: 'POST',
      path: '/staff/orders/:id/actions',
      handler: ({ params, body, guest, staff }) => advance(ownOrder(params.id, guest, staff), body),
    },
  ]

  return { expire, routes }
}
