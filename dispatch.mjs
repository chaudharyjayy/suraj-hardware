// Shop-side records only. No Porter network client, payment gateway or background dispatch.
// The caller owns authentication, version checks, stock, history and the database transaction.
const check = (ok, message) => { if (!ok) throw new Error(message) }
const note = value => {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= 500,
    'Add a note of up to 500 characters.')
  return value.trim()
}

function manualBooking(payload, attempts) {
  const bookingRef = typeof payload.bookingRef === 'string' ? payload.bookingRef.trim() : ''
  check(/^[a-z0-9][a-z0-9._/-]{1,79}$/i.test(bookingRef),
    'Enter a booking reference with 2 to 80 letters, numbers, dots, slashes, hyphens or underscores.')
  check(!attempts.some(a => a.bookingRef?.toUpperCase() === bookingRef.toUpperCase()),
    'That booking was already recorded. Enter the new reference.')
  const raw = payload.tracking ?? ''
  check(typeof raw === 'string' && raw.length <= 1000, 'Enter a valid tracking link or leave it blank.')
  const tracking = raw.trim()
  if (tracking) {
    const url = URL.parse(tracking)
    check(url?.protocol === 'https:' && !url.username && !url.password && /^https:\/\//i.test(tracking),
      'Enter a secure HTTPS tracking link or leave it blank.')
  }
  return { bookingRef, tracking }
}

function damagedQuantities(lines, damaged) {
  check(damaged && typeof damaged === 'object' && !Array.isArray(damaged) &&
    Object.keys(damaged).length === lines.length, 'Check unavailable or damaged units for each item.')
  return Object.fromEntries(lines.map(({sku, qty}) => {
    const value = damaged[sku]
    check(Object.hasOwn(damaged, sku) && Number.isSafeInteger(value) && value >= 0 && value <= qty,
      'Enter a whole number of unavailable units from zero to the quantity ordered for ' + sku + '.')
    return [sku, value]
  }))
}

const refund = 'REQUEST_REFUND'
const verifyOrPack = o => o.verified ? 'PACK' : 'VERIFY_STOCK'

export function actions(o) {
  if (o.paymentStatus !== 'paid' || o.refundState !== 'none' ||
      !['pickup', 'delivery'].includes(o.method)) return []

  const p = o.porter
  if (o.status === 'paid' && !p) return [verifyOrPack(o), refund]

  if (o.method === 'pickup') {
    if (!o.verified || p) return []
    if (o.status === 'packed') return ['READY', refund]
    if (o.status === 'ready') return ['COLLECT', refund]
    return []
  }

  if (o.status === 'returned' && p?.state === 'returned') {
    return o.redeliveries >= 1 ? [refund] : [verifyOrPack(o), refund]
  }
  if (!o.verified) return []
  if ((o.status === 'packed' && (!p || p.state === 'returned')) ||
      (o.status === 'rebook_needed' && ['cancelled', 'declined'].includes(p?.state))) {
    return ['REQUEST_PORTER', 'SAVE_BOOKING', refund]
  }
  if (o.status === 'porter_pending' && p?.state === 'pending' && p.source === 'simulated') {
    return ['CONFIRM_PORTER', 'PORTER_DECLINED']
  }
  if (!p?.bookingRef || !p.confirmedAt) return []
  if (o.status === 'rider_booked' && p.state === 'confirmed') return ['PARCEL_COLLECTED', 'RIDER_CANCELLED']
  if (o.status === 'in_transit' && p.state === 'in_transit') return ['ARRIVED', 'DELIVERY_FAILED']
  if (o.status === 'arrived' && p.state === 'arrived') return ['DELIVER', 'DELIVERY_FAILED']
  if (o.status === 'delivery_failed' && p.state === 'delivery_failed') return ['REQUEST_RETURN']
  if (o.status === 'return_pending' && p.state === 'return_pending') return ['RETURN_TO_SHOP']
  return []
}

// An internal packing and delivery record, independent of any provider-specific request format.
function dispatchPlan(o) {
  const d = o.destination
  check(o.pickupAddress && d?.addressLine && d.locality && d.city && /^\d{6}$/.test(d.pin) &&
    o.contact?.name && o.contact.phone, 'Check the delivery address, PIN and recipient before dispatch.')
  check(o.lines?.length && o.lines.every(l => l.fulfilment === 'local'),
    'Check delivery eligibility for all items.')
  return {
    pickupAddress: o.pickupAddress,
    destination: {...d},
    recipient: {...o.contact},
    contents: o.lines.map(({sku, qty}) => ({sku, qty})),
    payer: 'shop',
    cashDuePaise: 0
  }
}

// Pass a server-generated ISO timestamp for deterministic transaction replay.
export function transition(order, action, payload = {}, at = new Date().toISOString()) {
  check(actions(order).includes(action), 'This action is unavailable. Refresh the order and check its status.')
  check(payload && typeof payload === 'object' && !Array.isArray(payload), 'Check the action details.')
  const o = structuredClone(order)
  const update = (status, customerUpdate) => Object.assign(o, {status, customerUpdate})

  // Only the compact public summary is copied onto o.porter. The full log is staff-only.
  function record(state, fields = {}) {
    const attempt = o.attempts.at(-1)
    check(attempt && attempt.attempt === o.porter.attempt, 'Check the active booking attempt.')
    Object.assign(o.porter, {state}, fields)
    Object.assign(attempt, o.porter)
    attempt.events.push({state, at})
  }
  function begin(source) {
    o.attempts ??= []
    o.porter = {source, attempt: o.attempts.length + 1, bookingRef: null, tracking: null, confirmedAt: null}
    o.attempts.push({attempt: o.porter.attempt, requestedAt: at, plan: dispatchPlan(o), events: []})
  }
  function confirm(refs) {
    record('confirmed', {...refs, confirmedAt: at})
    update('rider_booked', o.porter.source === 'manual'
      ? 'The shop recorded a manual booking. Your parcel is still at the shop.'
      : 'Demo rider confirmed. Your parcel is waiting for pickup at the shop.')
  }

  switch (action) {
    case 'VERIFY_STOCK':
      check(payload.confirmed === true, 'Check the payment and confirm that every item is available.')
      o.verified = true
      update(o.status, 'The shop checked your payment and items. Packing is next.')
      break
    case 'PACK':
      if (o.status === 'returned') o.redeliveries = (o.redeliveries ?? 0) + 1
      update('packed', o.method === 'delivery'
        ? 'Packed at the shop. Waiting for a rider booking.'
        : 'Packed. Please wait for the shop to confirm pickup.')
      break
    case 'READY':
      update('ready', 'Your order is ready to collect. Show the shop your order number.')
      break
    case 'COLLECT':
      update('collected', 'Collected from the shop. Thank you.')
      break
    case 'REQUEST_PORTER':
      begin('simulated')
      record('pending')
      update('porter_pending', 'Demo booking requested. We are waiting for confirmation.')
      break
    case 'CONFIRM_PORTER': {
      const key = o.id.replace(/^DEMO-/, '') + '-' + o.porter.attempt
      confirm({bookingRef: 'DEMO-' + key, tracking: 'DEMO-TRACK-' + key})
      break
    }
    case 'PORTER_DECLINED':
      record('declined')
      update('rebook_needed', 'The booking was declined. Your order is still open at the shop.')
      break
    case 'SAVE_BOOKING': {
      const refs = manualBooking(payload, o.attempts ?? [])
      begin('manual')
      confirm(refs)
      break
    }
    case 'RIDER_CANCELLED':
      record('cancelled')
      update('rebook_needed', 'The rider cancelled before pickup. Your order stays open while the shop rebooks.')
      break
    case 'PARCEL_COLLECTED':
      record('in_transit')
      update('in_transit', 'The rider has your parcel. There is nothing to pay on delivery.')
      break
    case 'ARRIVED':
      record('arrived')
      update('arrived', 'Your rider has arrived. No payment is due.')
      break
    case 'DELIVER':
      record('delivered')
      update('delivered', 'Your order was delivered. Thank you.')
      break
    case 'DELIVERY_FAILED':
      o.evidence = note(payload.evidence)
      o.attempts.at(-1).evidence = o.evidence
      record('delivery_failed')
      update('delivery_failed', 'Delivery failed. The shop is checking the parcel and arranging its return.')
      break
    case 'REQUEST_RETURN':
      record('return_pending')
      update('return_pending', 'The shop has requested the return of your parcel.')
      break
    case 'RETURN_TO_SHOP':
      record('returned')
      o.verified = false
      update('returned', o.redeliveries >= 1
        ? 'The parcel is back at the shop. A full refund is next.'
        : 'The parcel is back at the shop. Contact the shop to arrange redelivery or a full refund.')
      break
    case 'REQUEST_REFUND':
      o.refundNote = note(payload.evidence)
      o.damaged = damagedQuantities(o.lines, payload.damaged)
      check(Number.isSafeInteger(o.totalPaise) && o.totalPaise > 0 &&
        o.totalPaise === o.subtotalPaise + o.deliveryPaise, 'Check the full payment amount before refunding.')
      o.refundPaise = o.totalPaise
      o.refundState = 'refunded'
      o.paymentStatus = 'refunded'
      update('refunded', 'Full demo refund recorded, including any delivery charge.')
      break
  }
  return o
}
