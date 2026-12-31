import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { launch } from '../server.mjs'

// All data below is fictional and lives only in a fresh, temporary preview.
// Tests never use the owner's database, staff account, Redis instance or live services.
process.env.REDIS_URL = ''
const contact = {name:'Test buyer', phone:'9000000000'}
const destination = {addressLine:'Test address', locality:'Test street', city:'Test city'}
const zone = {pin:'111111', locality:destination.locality, city:destination.city, fee:21, reference:'Fixture'}
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const fitting = {revision:0, name:'Test fitting', category:'plumbing', specification:'Test sample', pack:'1',
  unit:'piece', photo, fitting:true, diameter:'Fixture diameter', thread:'Fixture thread',
  fulfilment:'local', dry:true, approval:'Test only', checked:true, price:33, count:2}
const paint = {revision:0, name:'Test paint', category:'paint', specification:'Test shade', pack:'1',
  unit:'tin', photo, fulfilment:'enquiry', dry:false, checked:true, price:44, count:1}

function client(url) {
  const jar = new Map()
  let csrfToken
  return async function request(path, data, {status = 200, method = data ? 'POST' : 'GET', key = randomUUID()} = {}) {
    const headers = {origin:url, cookie:[...jar].map(([k,v]) => k + '=' + v).join('; ')}
    if (data) {
      headers['content-type'] = 'application/json'
      headers['idempotency-key'] = key
      if (csrfToken) headers['x-csrf-token'] = csrfToken
    }
    const response = await fetch(url + '/api' + path, {method, headers, body:JSON.stringify(data)})
    for (const v of response.headers.getSetCookie()) {
      const [name, value] = v.split(';')[0].split('=')
      jar.set(name, value)
    }
    const result = await response.json()
    assert.equal(response.status, status, method + ' ' + path + ' returned ' + response.status + ' ' + (result.message ?? ''))
    if (path === '/staff/session') csrfToken = result.csrfToken
    return result
  }
}

async function preview(t) {
  const dir = mkdtempSync(join(tmpdir(), 'suraj-http-test-'))
  let app
  t.after(async () => {
    try { await app?.close() } finally { rmSync(dir, {force:true, recursive:true}) }
  })
  app = await launch({port:0, dir, quiet:true})
  const shop = client(app.url), buyer = client(app.url), second = client(app.url)
  await shop('/staff/session')
  const password = readFileSync(join(dir, 'staff.txt'),'utf8').match(/^Password\s+(\S+)/m)[1]
  assert.equal((await shop('/staff/session', {staffId:'owner', password})).authenticated, true)
  assert.deepEqual((await buyer('/products')).products, [])
  assert.equal((await second('/config')).demo, true)
  const fixture = await shop('/staff/products', fitting)
  assert.deepEqual(fixture.gaps, [])
  await shop('/staff/zones', zone)
  const {sku} = fixture
  const cart = {lines:[{sku, qty:1}], method:'delivery', pin:zone.pin, destination}
  const stock = async () => (await shop('/staff/variants')).variants.find(v => v.sku === sku)
  const catalog = async () => (await buyer('/products')).products.find(v => v.sku === sku)
  return {shop, buyer, second, sku, cart, stock, catalog}
}

const checkout = view => ({quoteId:view.quote.id, summaryRevision:view.summaryRevision, contact})
async function pay(buyer, order, success = true) {
  const path = '/orders/' + order.id
  const {paymentId} = await buyer(path + '/payment', {})
  assert.equal((await buyer(path + '/payment', {})).paymentId, paymentId)
  const paid = await buyer(path + '/simulate', {paymentId, success})
  const again = await buyer(path + '/simulate', {paymentId, success})
  assert.deepEqual(again, paid)
  return paid
}
async function staffOrder(shop, id) {
  return (await shop('/staff/orders')).orders.find(o => o.id === id)
}
const action = (shop, order, action, payload = {}, options) =>
  shop('/staff/orders/' + order.id + '/actions', {expectedVersion:order.version, action, payload}, options)

test('HTTP delivery checkout reserves once, pays once and hands off only after packing and confirmation', async t => {
  const {shop, buyer, second, cart, stock, catalog} = await preview(t)
  assert.equal((await catalog()).purchasable, true)
  const offer = await buyer('/quote', cart)
  assert.deepEqual([offer.status, offer.subtotalPaise, offer.deliveryPaise, offer.totalPaise], ['eligible',33,21,54])
  const input = checkout(offer)
  await second('/orders', input, {status:409})
  const key = randomUUID()
  const order = await buyer('/orders', input, {key})
  assert.equal(order.status, 'new')
  assert.deepEqual(await buyer('/orders', input, {key}), order)
  assert.deepEqual(await buyer('/orders', input), order)
  await buyer('/orders', {...input, summaryRevision:'changed'}, {key, status:409})
  assert.equal((await stock()).reserved, 1)
  assert.equal((await stock()).data.count, 2)
  const path = '/orders/' + order.id
  assert.deepEqual((await second('/orders')).orders, [])
  await second(path, undefined, {status:404})
  await buyer('/staff/orders', undefined, {status:401})
  const paid = await pay(buyer, order)
  assert.equal(paid.paymentStatus, 'paid')
  assert.equal(paid.porter, null)
  assert.equal((await stock()).data.count, 1)
  assert.equal((await stock()).reserved, 0)
  let staff = await staffOrder(shop, order.id)
  assert.equal(staff.contact.name, contact.name)
  assert.equal(staff.destination.addressLine, destination.addressLine)
  await action(shop, staff, 'REQUEST_PORTER', {}, {status:409})
  await action(shop, staff, 'PACK', {}, {status:409})
  async function advance(name, expected, payload = {}, options) {
    staff = await action(shop, staff, name, payload, options)
    const visible = await buyer(path)
    assert.equal(visible.status, expected)
    assert.equal(staff.status, expected)
    assert.equal(visible.totalPaise, 54)
    assert.deepEqual(visible.porter, staff.porter)
    for (const k of ['attempts','evidence','contact','guest','actions','version','paymentId']) {
      assert.equal(Object.hasOwn(visible,k), false)
    }
  }
  await advance('VERIFY_STOCK', 'paid', {confirmed:true})
  await advance('PACK', 'packed')
  const packed = staff, requestId = randomUUID()
  await advance('REQUEST_PORTER', 'porter_pending', {}, {key:requestId})
  assert.equal(staff.porter.bookingRef, null)
  assert.deepEqual(await action(shop, packed, 'REQUEST_PORTER', {}, {key:requestId}), staff)
  await action(shop, packed, 'REQUEST_PORTER', {}, {status:409})
  await action(shop, staff, 'SAVE_BOOKING', {bookingRef:'TEST'}, {status:409})
  await advance('CONFIRM_PORTER','rider_booked')
  const first = staff.porter.bookingRef
  assert.match(first, /^DEMO-/)
  await advance('RIDER_CANCELLED','rebook_needed')
  assert.equal(staff.paymentStatus, 'paid')
  await advance('REQUEST_PORTER','porter_pending')
  await advance('CONFIRM_PORTER','rider_booked')
  assert.notEqual(staff.porter.bookingRef, first)
  assert.equal(staff.attempts.length, 2)
  assert.equal(staff.attempts[1].plan.cashDuePaise, 0)
  await advance('PARCEL_COLLECTED','in_transit')
  await advance('ARRIVED','arrived')
  await advance('DELIVER','delivered')
  assert.deepEqual(staff.actions, [])
  assert.equal((await buyer('/orders')).orders.length, 1)
  assert.equal((await stock()).data.count, 1)
})

test('Delivery only rejects pickup, out-of-zone addresses and mixed baskets with restricted paint', async t => {
  const {shop, buyer, cart} = await preview(t)
  const p = await shop('/staff/products', paint)
  assert.deepEqual(p.gaps, [])
  assert.equal((await buyer('/quote',{pin:'222222'})).coverage, 'out_of_zone')
  for (const changes of [{pin:'222222'}, {destination:{...destination,locality:'Other'}}]) {
    const view = await buyer('/quote', {...cart, ...changes})
    assert.equal(view.status, 'out_of_zone')
    assert.equal(view.quote, null)
  }
  const lines = [...cart.lines,{sku:p.sku,qty:1}]
  const mixed = await buyer('/quote', {...cart,lines})
  assert.equal(mixed.status,'restricted')
  assert.equal(mixed.reasons[0].sku,p.sku)
  assert.equal(mixed.quote,null)
  assert.equal((await buyer('/quote', cart)).status, 'eligible')
  await buyer('/quote',{lines,method:'pickup'},{status:400})
  const entry = (await buyer('/products')).products.find(item=>item.sku===p.sku)
  assert.equal(entry.purchasable,false)
  assert.equal(entry.fulfilment,'enquiry')
  assert.equal((await buyer('/orders')).orders.length,0)
})

test('HTTP competing orders cannot exceed stock and failed test payment restores availability', async t => {
  const {shop, buyer, second, cart, stock, catalog, sku} = await preview(t)
  const all = {...cart, lines:[{sku, qty:2}]}
  const firstView = await buyer('/quote',all)
  const secondView = await second('/quote',all)
  const order = await buyer('/orders', checkout(firstView))
  await second('/orders', checkout(secondView), {status:409})
  assert.equal((await stock()).available, 0)
  assert.equal((await catalog()).stockStatus, 'out')
  const v = await stock()
  await shop('/staff/variants/' + sku, {action:'SET_COUNT', value:0, expectedRevision:v.revision, reason:'Test'}, {method:'PATCH', status:400})
  const fail = await pay(buyer, order, false)
  assert.equal(fail.status, 'payment_failed')
  assert.equal((await stock()).reserved,0)
  assert.equal((await stock()).available,2)
  assert.equal((await catalog()).stockStatus,'in_stock')
  const fresh = await second('/quote', all)
  await shop('/staff/variants/' + sku, {action:'SET_COUNT',value:1,expectedRevision:v.revision,reason:'Test'}, {method:'PATCH'})
  await second('/orders', checkout(fresh), {status:409})
})

test('HTTP manual delivery failure, parcel return, shop reply and full refund reconcile stock', async t => {
  const {shop, buyer, second, cart, sku, stock} = await preview(t)
  const view = await buyer('/quote', {...cart, lines:[{sku, qty:2}]})
  const paid = await pay(buyer, await buyer('/orders',checkout(view)))
  let staff = await staffOrder(shop, paid.id)
  const step = async (name, payload) => { staff = await action(shop, staff, name, payload) }
  await step('VERIFY_STOCK',{confirmed:true})
  await step('PACK')
  await step('SAVE_BOOKING',{bookingRef:'TEST-REF'})
  assert.equal(staff.porter.source,'manual')
  await step('PARCEL_COLLECTED')
  await step('DELIVERY_FAILED',{evidence:'Test parcel with demo rider'})
  const refund = {evidence:'Test refund due',damaged:{[sku]:1}}
  await action(shop,staff,'REQUEST_REFUND',refund,{status:409})
  await step('REQUEST_RETURN')
  await step('RETURN_TO_SHOP')
  const thread = await buyer('/enquiries',{orderId:paid.id,subject:'Test',text:'Where is the parcel?'})
  await shop('/staff/enquiries/' + thread.id,{text:'At the shop. We will refund the full amount.'})
  assert.equal((await buyer('/enquiries')).enquiries[0].messages.at(-1).from,'shop')
  assert.deepEqual((await second('/enquiries')).enquiries,[])
  await step('REQUEST_REFUND',refund)
  const visible = await buyer('/orders/' + paid.id)
  assert.equal(visible.refundPaise,87)
  assert.equal(visible.refundState,'refunded')
  assert.equal(visible.evidence,undefined)
  assert.equal(visible.damaged,undefined)
  assert.equal((await stock()).available,1)
  await action(shop,staff,'REQUEST_REFUND',refund,{status:409})
  assert.equal((await stock()).available,1)
})

test('HTTP missing owner fields stay blank and unpublished until a complete item is verified', async t => {
  const {shop, buyer} = await preview(t)
  const blank = await shop('/staff/products',{revision:0})
  assert.equal(blank.data.name,'')
  assert.equal(blank.data.count,null)
  assert.equal(blank.data.price,null)
  assert.equal(blank.data.photo,'')
  assert.ok(blank.gaps.includes('owner verification'))
  const unsafe = await shop('/staff/products',{...paint,fulfilment:'local',dry:true,approval:'Test'})
  assert.ok(unsafe.gaps.length)
  assert.equal((await buyer('/products')).products.length,1)
  const {drafts}=await shop('/staff/variants')
  assert.equal(drafts.length,3)
  const primer=drafts.find(item=>item.reference?.includes('B076VDVYCV'))
  assert.equal(primer.data.specification,'White · Matte · 10 L total')
  assert.equal(primer.data.fulfilment,'enquiry')
  for(const key of ['pack','unit','photo','approval'])assert.equal(primer.data[key],'')
  assert.equal(primer.data.price,null)
  assert.equal(primer.data.count,null)
  assert.equal(primer.data.checked,false)
  const before=await shop('/staff/products',{sku:primer.sku,revision:primer.revision,...primer.data,pack:'Owner test'})
  assert.equal(before.data.pack,'Owner test')
})
test('A paid order keeps its exact fitting until handover or refund',async t=>{
  const {shop,buyer,cart,sku,stock}=await preview(t)
  const paid=await pay(buyer,await buyer('/orders',checkout(await buyer('/quote',cart))))
  const v=await stock()
  for(const change of [{diameter:'Different diameter'},{thread:'Different thread'},{unit:'pair'},{pack:'4'}]){
    await shop('/staff/products',{...v.data,sku,revision:v.revision,...change},{status:409})
  }
  const updated=await shop('/staff/products',{...v.data,sku,revision:v.revision,price:v.data.price+1})
  assert.equal((await buyer('/orders/'+paid.id)).totalPaise,54)
  await action(shop,await staffOrder(shop,paid.id),'REQUEST_REFUND',{evidence:'Customer cancelled',damaged:{[sku]:0}})
  const final=await stock()
  assert.equal(final.data.count,2)
  assert.ok(final.revision>updated.revision)
  await shop('/staff/products',{...final.data,sku,revision:final.revision,diameter:'Different diameter'})
})

test('A refund never invents a stock count when the owner cleared it',async t=>{
  const {shop,buyer,cart,sku,stock}=await preview(t)
  const paid=await pay(buyer,await buyer('/orders',checkout(await buyer('/quote',cart))))
  const v=await stock()
  await shop('/staff/products',{...v.data,sku,revision:v.revision,count:null,checked:false})
  const result=await action(shop,await staffOrder(shop,paid.id),'REQUEST_REFUND',{evidence:'Test refund',damaged:{[sku]:0}})
  assert.equal(result.refundPaise,54)
  const draft=(await shop('/staff/variants')).drafts.find(x=>x.sku===sku)
  assert.equal(draft.data.count,null)
  assert.ok(draft.gaps.includes('stock count'))
})

test('Changing delivery access after packing blocks dispatch but still allows refunds',async t=>{
  const {shop,buyer,cart,sku,stock}=await preview(t)
  const paid=await pay(buyer,await buyer('/orders',checkout(await buyer('/quote',cart))))
  const verified=await action(shop,await staffOrder(shop,paid.id),'VERIFY_STOCK',{confirmed:true})
  const packed=await action(shop,verified,'PACK')
  const v=await stock()
  await shop('/staff/products',{...v.data,sku,revision:v.revision,fulfilment:'enquiry',dry:false,approval:''})
  await action(shop,packed,'REQUEST_PORTER',{}, {status:409})
  const refunded=await action(shop,packed,'REQUEST_REFUND',{evidence:'Delivery no longer available',damaged:{[sku]:0}})
  assert.equal(refunded.refundPaise,54)
})

test('Incomplete plumbing details cannot silently appear in the shop',async t=>{
  const {shop,buyer}=await preview(t)
  const draft=await shop('/staff/products',{...fitting,diameter:'',thread:''})
  assert.deepEqual(draft.gaps,['diameter','thread'])
  assert.ok(!(await buyer('/products')).products.some(p=>p.sku===draft.sku))
})
