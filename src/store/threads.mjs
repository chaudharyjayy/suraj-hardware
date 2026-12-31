// Customer enquiries and staff replies.
import { requireThat } from '../domain/errors.mjs'
import { str } from '../domain/validators.mjs'
import { id, nowIso } from '../shared/ids.mjs'

export function createThreads({ all, put, find }) {
  const safe = ({ guest, ...thread }) => thread

  function ownThread(threadId, guest, staff) {
    const thread = find('thread', threadId)
    requireThat(staff || thread.guest === guest, 'Record not found.', 404)
    return thread
  }
  function append(thread, body, staff) {
    thread.updatedAt = nowIso()
    thread.messages.push({ from: staff ? 'shop' : 'customer', text: str(body.text, 2000, true), at: thread.updatedAt })
    return safe(put('thread', thread.id, thread))
  }
  function list(guest, staff) {
    return {
      enquiries: all('thread')
        .filter(thread => staff || thread.guest === guest)
        .map(safe)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }
  }
  function start(body, guest) {
    const orderId = str(body.orderId, 80)
    if (orderId) {
      const order = find('order', orderId)
      requireThat(order.guest === guest, 'Record not found.', 404)
    }
    const thread = { id: id(), subject: str(body.subject, 160, true), orderId, guest, messages: [] }
    return append(thread, body, false)
  }
  function reply(threadId, body, guest, staff) {
    return append(ownThread(threadId, guest, staff), body, staff)
  }

  const routes = [
    { method: 'GET', path: '/enquiries', handler: ({ guest, staff }) => list(guest, staff) },
    { method: 'GET', path: '/staff/enquiries', handler: ({ guest, staff }) => list(guest, staff) },
    { method: 'POST', path: '/enquiries', handler: ({ body, guest }) => start(body, guest) },
    { method: 'POST', path: '/enquiries/:id', handler: ({ params, body, guest, staff }) => reply(params.id, body, guest, staff) },
    { method: 'POST', path: '/staff/enquiries/:id', handler: ({ params, body, guest, staff }) => reply(params.id, body, guest, staff) },
  ]

  return { routes }
}
