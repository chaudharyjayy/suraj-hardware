// HTTP request helpers: cookies, bounded JSON bodies and the fixed-window limiter.
import { LIMITS } from '../../config/limits.mjs'
import { requireThat } from '../domain/errors.mjs'

export function parseCookies(header) {
  return Object.fromEntries((header || '').split(';').map(part => part.trim().split('=')))
}

export async function readJsonBody(req, maxBytes = LIMITS.http.maxBodyBytes) {
  requireThat(req.headers['content-type']?.split(';')[0] === 'application/json', 'Send JSON.', 415)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    requireThat(size <= maxBytes, 'Upload too large.', 413)
    chunks.push(chunk)
  }
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString() || '{}')
  } catch {
    requireThat(false, 'Invalid JSON.')
  }
  requireThat(value && typeof value === 'object' && !Array.isArray(value))
  return value
}

export function createRateLimiter({
  windowMs = LIMITS.rate.windowMs,
  maxEntries = LIMITS.rate.maxEntries,
  now = Date.now,
} = {}) {
  const buckets = new Map()
  return function limit(key, max) {
    const time = now()
    const entry = buckets.get(key)
    if (!entry || entry.until <= time) {
      if (buckets.size >= maxEntries) {
        for (const [bucketKey, bucket] of buckets) if (bucket.until <= time) buckets.delete(bucketKey)
      }
      requireThat(buckets.size < maxEntries, 'Busy. Please retry later.', 503)
      buckets.set(key, { count: 1, until: time + windowMs })
    } else {
      requireThat(++entry.count <= max, 'Please wait a minute, then try again.', 429)
    }
  }
}
