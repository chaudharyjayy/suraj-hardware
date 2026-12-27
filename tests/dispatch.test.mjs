import test from 'node:test'
import assert from 'node:assert/strict'
import { actions, transition } from '../src/domain/dispatch.mjs'

// Ephemeral synthetic fixtures, never inserted into the shop.
const at = '2026-12-27T00:00:00.000Z'
const paid = {
  id: 'TEST', paymentStatus: 'paid', status: 'paid', refundState: 'none',
  method: 'delivery', verified: false, porter: null, attempts: [],
  subtotalPaise: 11, deliveryPaise: 5, totalPaise: 16,
  lines: [{sku: 'A', qty: 2, fulfilment: 'local'}, {sku: 'B', qty: 1, fulfilment: 'local'}],
  contact: {name: 'Test', phone: '0000000000'},
  pickupAddress: 'Fictional test shop',
  destination: {addressLine: 'Test', locality: 'Test', city: 'Test', pin: '111111'}
}
const step = (order, action, payload) => transition(order, action, payload, at)
const run = (order, ...commands) => commands.reduce((o, c) =>
  Array.isArray(c) ? step(o, ...c) : step(o, c), order)
const prepare = order => run(order, ['VERIFY_STOCK', {confirmed: true}], 'PACK')
const packed = prepare(paid)
const pending = step(packed, 'REQUEST_PORTER')
const confirmed = step(pending, 'CONFIRM_PORTER')
const enRoute = step(confirmed, 'PARCEL_COLLECTED')
const failed = ['DELIVERY_FAILED', { evidence: 'With demo rider at test gate' }]
const refund = { evidence: 'Test refund', damaged: {A: 1, B: 0} }

test('Unpaid, stock-unchecked and unpacked orders cannot dispatch', () => {
  for (const paymentStatus of ['unpaid', 'failed', 'refunded']) {
    assert.deepEqual(actions({...packed, paymentStatus}), [])
  }
  assert.deepEqual(actions({...packed, refundState: 'refunded'}), [])
  assert.throws(() => step(paid, 'PACK'))
  assert.throws(() => step(paid, 'VERIFY_STOCK', {confirmed: 'yes'}))
  const verified = step(paid, 'VERIFY_STOCK', {confirmed: true})
  for (const o of [paid, verified, {...packed, verified: false}]) {
    assert.throws(() => step(o, 'REQUEST_PORTER'))
    assert.throws(() => step(o, 'SAVE_BOOKING', {bookingRef:'TEST'}))
  }
  assert.equal(paid.verified, false)
  assert.equal(verified.porter, null)
  assert.equal(packed.porter, null)
})

test('Shop pickup ends at collection and never offers a courier action', () => {
  const pickup = prepare({...paid, method:'pickup', destination: null})
  assert.deepEqual(actions(pickup), ['READY', 'REQUEST_REFUND'])
  assert.throws(() => step(pickup, 'REQUEST_PORTER'))
  assert.throws(() => step(pickup, 'COLLECT'))
  const done = run(pickup, 'READY', 'COLLECT')
  assert.equal(done.status, 'collected')
  assert.deepEqual(actions(done), [])
  assert.equal(done.porter, null)
})

test('Dispatch requires recipient, address and eligible contents', () => {
  for (const overrides of [{destination:null}, {contact:{}}, {lines:[{fulfilment:'pickup'}]}]) {
    for (const action of ['SAVE_BOOKING', 'REQUEST_PORTER']) {
      assert.throws(() => step({...packed, ...overrides}, action, {bookingRef:'TEST'}))
    }
  }
})

test('Pending is distinct from a booking, blocks duplicates, and produces a shop-paid plan', () => {
  assert.equal(pending.status, 'porter_pending')
  assert.equal(pending.porter.bookingRef, null)
  assert.equal(pending.porter.confirmedAt, null)
  assert.deepEqual(pending.attempts[0].plan, {
    pickupAddress: paid.pickupAddress, destination: paid.destination, recipient: paid.contact,
    contents: [{sku:'A', qty:2}, {sku:'B', qty:1}], payer:'shop', cashDuePaise:0
  })
  assert.deepEqual(actions(pending), ['CONFIRM_PORTER', 'PORTER_DECLINED'])
  for (const action of ['PARCEL_COLLECTED','REQUEST_PORTER','SAVE_BOOKING','REQUEST_REFUND']) {
    assert.throws(() => step(pending, action))
  }
  assert.deepEqual(step(pending, 'CONFIRM_PORTER'), confirmed)
  assert.equal(confirmed.porter.source, 'simulated')
  assert.match(confirmed.porter.bookingRef, /^DEMO-/)
  assert.equal(confirmed.porter.confirmedAt, at)
  assert.equal(confirmed.status, 'rider_booked')
  assert.throws(() => step(confirmed, 'CONFIRM_PORTER'))
  assert.throws(() => step(confirmed, 'DELIVER'))
})

test('Pickup, arrival and delivery stay distinct, with no duplicate dispatch or payment', () => {
  assert.equal(enRoute.status, 'in_transit')
  assert.throws(() => step(enRoute, 'RIDER_CANCELLED'))
  assert.throws(() => step(enRoute, 'REQUEST_PORTER'))
  const arrived = step(enRoute, 'ARRIVED')
  assert.equal(arrived.status, 'arrived')
  const done = step(arrived, 'DELIVER')
  assert.equal(done.status, 'delivered')
  assert.deepEqual(actions(done), [])
  assert.deepEqual(done.attempts[0].events.map(e => e.state),
    ['pending','confirmed','in_transit','arrived','delivered'])
  assert.equal(done.totalPaise, paid.totalPaise)
  assert.equal(done.paymentStatus, 'paid')
})

test('Decline or rider cancellation reopens the same paid order without losing attempt history', () => {
  const declined = step(pending, 'PORTER_DECLINED')
  assert.equal(declined.status, 'rebook_needed')
  const cancelled = run(declined, 'REQUEST_PORTER', 'CONFIRM_PORTER', 'RIDER_CANCELLED')
  assert.equal(cancelled.status, 'rebook_needed')
  assert.equal(cancelled.paymentStatus, 'paid')
  assert.throws(() => step(cancelled, 'PARCEL_COLLECTED'))
  const current = run(cancelled, 'REQUEST_PORTER', 'CONFIRM_PORTER')
  assert.equal(current.id, paid.id)
  assert.equal(current.porter.attempt, 3)
  assert.notEqual(current.porter.bookingRef, cancelled.porter.bookingRef)
  assert.deepEqual(current.attempts.map(a => a.state), ['declined', 'cancelled', 'confirmed'])
  assert.equal(cancelled.attempts.length, 2)
  assert.equal(paid.attempts.length, 0)
})

test('Manual reference is explicit, cannot be reused, tracking is optional HTTPS', () => {
  const manual = {bookingRef:' TEST-REF ', tracking:'https://example.invalid/test'}
  for (const tracking of ['javascript:void(0)', 'http://example.invalid', 'https://test@example.invalid']) {
    assert.throws(() => step(packed, 'SAVE_BOOKING', {...manual, tracking}))
  }
  assert.throws(() => step(packed, 'SAVE_BOOKING', {bookingRef:' '}))
  const booked = step(packed, 'SAVE_BOOKING', manual)
  assert.equal(booked.porter.source, 'manual')
  assert.equal(booked.porter.bookingRef, 'TEST-REF')
  assert.equal(booked.porter.tracking, manual.tracking)
  const cancelled = step(booked, 'RIDER_CANCELLED')
  assert.throws(() => step(cancelled, 'SAVE_BOOKING', {bookingRef:'test-ref'}))
  assert.equal(step(cancelled, 'SAVE_BOOKING', {bookingRef:'NEW'}).porter.attempt, 2)
})

test('Failed delivery records custody, requires return, caps redelivery and retains evidence', () => {
  assert.throws(() => step(enRoute, 'DELIVERY_FAILED', {evidence:' '}))
  const issue = run(enRoute, 'ARRIVED', failed)
  assert.equal(issue.attempts[0].evidence, failed[1].evidence)
  assert.equal(issue.porter.evidence, undefined)
  assert.deepEqual(actions(issue), ['REQUEST_RETURN'])
  const returning = step(issue, 'REQUEST_RETURN')
  assert.throws(() => step(returning, 'REQUEST_REFUND', refund))
  const back = step(returning, 'RETURN_TO_SHOP')
  assert.equal(back.verified, false)
  assert.throws(() => step(back, 'PACK'))
  assert.throws(() => step(back, 'REQUEST_PORTER'))
  const again = run(prepare(back), 'REQUEST_PORTER', 'CONFIRM_PORTER', 'PARCEL_COLLECTED',
    failed, 'REQUEST_RETURN', 'RETURN_TO_SHOP')
  assert.equal(again.redeliveries, 1)
  assert.deepEqual(actions(again), ['REQUEST_REFUND'])
  assert.equal(step(again, 'REQUEST_REFUND', refund).refundPaise, paid.totalPaise)
})

test('Refund requires full accounting and covers the original delivery charge once', () => {
  for (const damaged of [null, {}, {A:0}, {A:0,B:0,C:0}, {A:-1,B:0}, {A:3,B:0}, {A:0,B:0.5}]) {
    assert.throws(() => step(paid, 'REQUEST_REFUND', {...refund, damaged}))
  }
  assert.throws(() => step({...paid,totalPaise:11}, 'REQUEST_REFUND', refund))
  const done = step(paid, 'REQUEST_REFUND', refund)
  assert.equal(done.status, 'refunded')
  assert.equal(done.refundState, 'refunded')
  assert.equal(done.paymentStatus, 'refunded')
  assert.equal(done.refundPaise, paid.subtotalPaise + paid.deliveryPaise)
  assert.deepEqual(done.damaged, refund.damaged)
  assert.throws(() => step(done, 'REQUEST_REFUND', refund))
})
