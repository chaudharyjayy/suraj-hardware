// Store composition: opens the encrypted store, wires domain modules and routes.
import { randomBytes } from 'node:crypto'
import { createRouter } from '../shared/router.mjs'
import { hash } from '../shared/ids.mjs'
import { requireThat } from '../domain/errors.mjs'
import { openDocs } from './docs.mjs'
import { createInventory } from './inventory.mjs'
import { createSettings } from './settings.mjs'
import { createCatalog } from './catalog.mjs'
import { createQuotes } from './quotes.mjs'
import { createOrders } from './orders.mjs'
import { createThreads } from './threads.mjs'
import { addStarterDraft } from './starter.mjs'
import { createAudit } from './audit.mjs'

export function openStore(file, key = randomBytes(32), changed = () => {}) {
  return composeStore(openDocs(file, key), changed)
}

export function composeStore(docs, changed = () => {}) {
  docs.tx(() => addStarterDraft(docs))
  const inventory = createInventory({ all: docs.all })
  const settings = createSettings(docs)
  const catalog = createCatalog({ ...docs, inventory })
  const quotes = createQuotes({ ...docs, settings: settings.settings, inventory })
  const audit = createAudit(docs)
  const orders = createOrders({ ...docs, quotes, audit })
  const threads = createThreads(docs)
  const router = createRouter([
    ...settings.routes,
    ...catalog.routes,
    ...quotes.routes,
    ...orders.routes,
    ...threads.routes,
  ])

  /**
   * Run one API request inside a transaction. Every write is replay-protected
   * by its Idempotency-Key; quotes and orders are never recomputed elsewhere.
   */
  function call(method, path, body, guest, staff, requestKey, actor) {
    inventory.reset()
    if (method === 'GET' && path === '/staff/audit' && staff) return { events: audit.recent() }
    requireThat(staff === path.startsWith('/staff/'), 'Invalid session.', 403)
    if (!path.startsWith('/photo/')) {
      const expired = docs.tx(() => orders.expire())
      if (expired) changed()
    }
    return docs.tx(() => {
      const token = requestKey && hash(guest + staff + requestKey)
      const signature = hash(JSON.stringify([method, path, body]))
      if (token) {
        const cached = docs.get('replay', token)
        if (cached) {
          requireThat(cached.signature === signature, 'This request was already used.', 409)
          return cached.response
        }
      }
      const matched = router.match(method, path)
      requireThat(matched, 'Route not found.', 404)
      const response = matched.handler({ body, params: matched.params, guest, staff })
      if (method !== 'GET' && path !== '/quote') {
        const detail = typeof body.action === 'string' ? ' ' + body.action.slice(0, 48) : ''
        audit.record(actor || ('guest ' + hash(guest).slice(0, 8)), method + ' ' + path + detail, response.id || response.sku || '')
      }
      if (token) docs.put('replay', token, { signature, response })
      return response
    })
  }

  function expire() {
    inventory.reset()
    return docs.tx(() => orders.expire()) > 0
  }

  return { call, audit: audit.record, expire, backupTo: docs.backupTo, close: docs.close }
}
