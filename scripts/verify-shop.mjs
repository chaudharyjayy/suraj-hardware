// Read-only smoke test against the public shop or the deployment under review.
import assert from 'node:assert/strict'
const review=process.argv.includes('--review')
const origin=review?'https://deploy-preview-2--suraj-hardware.netlify.app':'https://suraj-hardware.netlify.app'
async function read(path,expected=200) {
  const res=await fetch(origin+path,{signal:AbortSignal.timeout(12000),cache:'no-store'})
  assert.equal(new URL(res.url).origin,origin)
  assert.equal(res.status,expected,path+' HTTP '+res.status)
  return res.text()
}
const home=await read('/')
assert(home.includes('/js/shop.js') && home.includes('width=device-width'))
assert(!/Shopkeeper|switchView|href="\/admin|<iframe/i.test(home))
assert((await read('/js/shop.js')).includes('Start tour'))
assert((await read('/admin')).includes('/js/admin.js'))
assert((await read('/js/admin.js')).includes('/staff/session'))
assert(JSON.parse(await read('/api/config')).demo)
assert(Array.isArray(JSON.parse(await read('/api/products')).products))
assert.equal(JSON.parse(await read('/api/staff/session')).authenticated,false)
await read('/api/staff/orders',401)
console.log('Verified storefront, staff desk, public API and staff access gate on '+origin)
