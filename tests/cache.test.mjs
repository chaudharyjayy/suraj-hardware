import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { createCache } from '../src/infra/cache.mjs'

// Local RESP fixture. No Redis installation or external service is required by these tests.
async function fixture(t) {
  const f = { requests: [], values: new Map(), mode: 'ok' }
  const server = createServer(socket => {
    socket.on('error', () => {})
    let input = Buffer.alloc(0)
    socket.on('data', chunk => {
      input = Buffer.concat([input, chunk])
      const end = input.indexOf('\r\n')
      if (end < 0) return
      const count = Number(input.toString('ascii', 1, end))
      const args = []
      let pos = end + 2
      for (let i = 0; i < count; i++) {
        const split = input.indexOf('\r\n', pos)
        if (split < 0) return
        const len = Number(input.toString('ascii', pos + 1, split))
        pos = split + 2
        if (input.length < pos + len + 2) return
        args.push(input.toString('utf8', pos, pos + len))
        pos += len + 2
      }
      f.requests.push(args)
      if (f.mode === 'timeout') return
      if (f.mode === 'error') return socket.end('-ERR demo\r\n')
      if (f.mode === 'oversize') return socket.end('$90000000\r\n')
      const [op, key, value] = args
      if (op === 'SET') {
        f.values.set(key, value)
        return socket.end('+OK\r\n')
      }
      if (!f.values.has(key)) return socket.end('$-1\r\n')
      const raw = f.values.get(key)
      socket.write('$' + Buffer.byteLength(raw) + '\r')
      setImmediate(() => socket.end('\n' + raw + '\r\n'))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  f.url = 'redis://127.0.0.1:' + server.address().port
  t.after(() => server.close())
  return f
}

test('Cache configuration refuses anything outside the explicit loopback allowlist', () => {
  for (const url of ['redis://example.invalid', 'redis://127.0.0.1:0', 'redis://localhost:99999',
    'redis://user@localhost', 'http://localhost', 'redis://0.0.0.0', 'redis://localhost/remote']) {
    assert.throws(() => createCache({url}), /loopback/)
  }
  createCache({url: 'redis://[::1]'}).close()
})

test('Concurrent readers share one load and receive independent values until expiry or clear', async () => {
  let clock = 0, loads = 0
  const c = createCache({url:'', ttlMs:100, now:()=>clock})
  const load = async () => ({products:[++loads]})
  const results = await Promise.all(Array.from({length: 60}, () => c.get('products', load)))
  results[0].products[0] = -1
  assert.equal(loads, 1)
  assert.deepEqual(results[1].products, [1])
  assert.deepEqual((await c.get('products', load)).products, [1])
  clock = 101
  assert.deepEqual((await c.get('products', load)).products, [2])
  c.clear()
  assert.deepEqual((await c.get('products', load)).products, [3])
  c.close()
  await assert.rejects(c.get('products', load), /closed/)
})

test('In-flight reads retry after a commit and loader errors never become a cached response', async () => {
  const c = createCache({url:''})
  const started = Promise.withResolvers(), gate = Promise.withResolvers()
  let n = 0
  const load = async () => {
    if (++n === 1) {
      started.resolve()
      await gate.promise
      return {stock:1}
    }
    return {stock:0}
  }
  const first = c.get('items', load)
  await started.promise
  c.clear()
  const fresh = c.get('items', load)
  gate.resolve()
  assert.deepEqual(await first, {stock:0})
  assert.deepEqual(await fresh, {stock:0})
  assert.equal(n, 2)
  await assert.rejects(c.get('error', async () => {throw new Error('load failed')}), /load failed/)
  assert.deepEqual(await c.get('error', load), {stock:0})
  c.close()
})

test('Redis gets expiring UTF-8 snapshots, invalidation changes namespace, malformed entries reload', async t => {
  const f = await fixture(t)
  let clock = 0, calls = 0
  const c = createCache({url:f.url, now:()=>clock, ttlMs:400})
  t.after(() => c.close())
  const load = async () => ({products:['₹\r\nपुणे', ++calls]})
  const a = await c.get('catalog', load)
  assert.equal(f.requests.length, 2)
  assert.equal(f.requests[0][0], 'GET')
  assert.deepEqual(f.requests[1].slice(3), ['PX','400'])
  clock = 101
  assert.deepEqual(await c.get('catalog', load), a)
  assert.equal(f.requests.length, 3)
  assert.equal(calls, 1)
  const key = f.requests[0][1]
  f.values.set(key, '{not JSON')
  clock = 202
  await c.get('catalog', load)
  assert.equal(calls, 2)
  c.clear()
  assert.equal((await c.get('catalog', load)).products[1], 3)
  assert.notEqual(f.requests.at(-1)[1], key)
  clock = 700
  assert.equal((await c.get('catalog', load)).products[1], 4)
})

test('Timeout and error responses fall back locally with exponential backoff and recovery', async t => {
  const f = await fixture(t)
  let clock = 0
  const c = createCache({url:f.url, now:()=>clock, timeoutMs:100})
  t.after(() => c.close())
  async function read() {
    c.clear()
    assert.deepEqual(await c.get('items', async () => ({clock})), {clock})
  }
  f.mode = 'timeout'
  await read()
  clock = 499
  await read()
  assert.equal(f.requests.length, 1)
  f.mode = 'error'
  clock = 500
  await read()
  clock = 1499
  await read()
  assert.equal(f.requests.length, 2)
  f.mode = 'oversize'
  clock = 1500
  await read()
  assert.equal(f.requests.length, 3)
  f.mode = 'ok'
  clock = 3500
  await read()
  assert.equal(f.requests.length, 5)
})
