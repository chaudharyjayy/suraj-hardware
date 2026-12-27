// Optional acceleration for public catalog responses only. SQLite remains authoritative.
import { createConnection } from 'node:net'
import { randomUUID } from 'node:crypto'

const MAX_BYTES = 16 * 1024 * 1024

function loopback(raw) {
  if (!raw) return null
  const m = /^redis:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::([0-9]{1,5}))?\/?$/.exec(raw)
  const port = Number(m?.[2] ?? 6379)
  if (!m || port < 1 || port > 65535) throw new Error('REDIS_URL must point to a loopback Redis instance, e.g. redis://127.0.0.1:6379')
  // Even localhost is translated to a literal IP, without using DNS.
  return {host: m[1] === '[::1]' ? '::1' : '127.0.0.1', port}
}

// Minimal RESP2 subset for GET and SET PX. One request per socket, bounded time and size.
function command(endpoint, args, timeoutMs, sockets) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint)
    sockets.add(socket)
    const timer = setTimeout(() => finish(new Error('Redis timeout')), timeoutMs)
    const chunks = []
    let head = Buffer.alloc(0), size = null, bytes = 0
    function finish(error, value) {
      if (!sockets.delete(socket)) return
      clearTimeout(timer)
      socket.destroy()
      if (error) reject(error)
      else resolve(value)
    }
    const invalid = () => finish(new Error('Unexpected Redis response'))
    socket.once('error', finish)
    socket.once('close', invalid)
    socket.once('connect', () => {
      const parts = args.map(s => '$' + Buffer.byteLength(s) + '\r\n' + s + '\r\n')
      socket.write('*' + args.length + '\r\n' + parts.join(''))
    })
    socket.on('data', chunk => {
      if (size === null) {
        const data = head.length ? Buffer.concat([head, chunk]) : chunk
        const split = data.indexOf('\r\n')
        if (split === -1) {
          if (data.length > 32) return invalid()
          head = data
          return
        }
        const line = data.toString('utf8', 0, split)
        if (args[0] === 'SET') return line === '+OK' ? finish(null, true) : invalid()
        if (line === '$-1') return finish(null, null)
        if (!/^\$\d{1,8}$/.test(line)) return invalid()
        size = Number(line.slice(1))
        if (size > MAX_BYTES) return invalid()
        chunk = data.subarray(split + 2)
      }
      chunks.push(chunk)
      bytes += chunk.length
      if (bytes > size + 2) return invalid()
      if (bytes === size + 2) {
        const buf = Buffer.concat(chunks)
        if (buf[size] !== 13 || buf[size + 1] !== 10) return invalid()
        finish(null, buf.toString('utf8', 0, size))
      }
    })
  })
}

export function createCache({
  url = process.env.REDIS_URL, ttlMs = 5000, timeoutMs = 100, now = Date.now
} = {}) {
  const endpoint = loopback(url)
  for (const n of [ttlMs, timeoutMs]) {
    if (!Number.isSafeInteger(n) || n < 1 || n > 60000) throw new Error('Invalid cache timing')
  }
  const space = 'suraj:public:' + randomUUID() + ':'
  const local = new Map(), pending = new Map(), sockets = new Set()
  let generation = 0, closed = false, failures = 0, retryAt = 0, probing = false

  async function redis(args) {
    if (!endpoint || closed || now() < retryAt || probing) return null
    if (failures) probing = true
    try {
      const result = await command(endpoint, args, timeoutMs, sockets)
      failures = retryAt = 0
      return result
    } catch {
      failures = Math.min(7, failures + 1)
      retryAt = now() + Math.min(30000, 500 * 2 ** (failures - 1))
      return null
    } finally {
      probing = false
    }
  }

  async function fill(key, loader, epoch) {
    const redisKey = space + epoch + ':' + key
    const cached = await redis(['GET', redisKey])
    if (closed || epoch !== generation) return
    let raw = null, expiresAt
    if (cached) {
      try {
        const entry = JSON.parse(cached)
        if (entry?.expiresAt > now() && entry.expiresAt <= now() + ttlMs &&
            entry.value !== null && typeof entry.value === 'object') {
          raw = cached
          expiresAt = entry.expiresAt
        }
      } catch { /* Treat a malformed entry as a miss. */ }
    }
    if (!raw) {
      const value = await loader()
      if (closed || epoch !== generation) return
      if (!value || typeof value !== 'object') throw new Error('Expected a JSON object from the cache loader')
      expiresAt = now() + ttlMs
      raw = JSON.stringify({expiresAt, value})
      if (Buffer.byteLength(raw) > MAX_BYTES) return raw
      await redis(['SET', redisKey, raw, 'PX', String(ttlMs)])
    }
    if (!closed && epoch === generation) {
      const hotUntil = endpoint && !failures ? now() + Math.min(1000, Math.ceil(ttlMs / 4)) : expiresAt
      if (local.size >= 2) local.delete(local.keys().next().value)
      local.set(key, {raw, until: Math.min(hotUntil, expiresAt)})
    }
    return raw
  }

  async function get(key, loader) {
    if (typeof key !== 'string' || !key || key.length > 128) throw new Error('Invalid cache key')
    while (!closed) {
      const epoch = generation
      const hit = local.get(key)
      if (hit && hit.until > now()) return JSON.parse(hit.raw).value
      let task = pending.get(key)
      if (!task) {
        task = fill(key, loader, epoch)
        pending.set(key, task)
      }
      try {
        const raw = await task
        // A commit while awaiting the loader or Redis makes this entire generation stale.
        if (!closed && generation === epoch) return JSON.parse(raw).value
      } finally {
        if (pending.get(key) === task) pending.delete(key)
      }
    }
    throw new Error('Cache closed')
  }

  function clear() {
    generation++
    local.clear()
    pending.clear()
    // Old Redis keys cannot be read again. Redis removes them via their short PX lifetime.
  }
  function close() {
    closed = true
    clear()
    for (const socket of sockets) socket.destroy()
  }
  return {get, clear, close}
}
