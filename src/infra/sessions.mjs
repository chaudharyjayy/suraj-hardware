// In-memory staff sessions. A restart signs every staff member out.
import { LIMITS } from '../../config/limits.mjs'
import { id } from '../shared/ids.mjs'

export function createSessions({ ttlMs = LIMITS.session.ttlMs, now = Date.now } = {}) {
  const sessions = new Map()

  function prune() {
    for (const [token, device] of sessions) if (device.expires <= now()) sessions.delete(token)
  }
  function get(token) {
    return sessions.get(token)
  }
  function create(agent) {
    const sid = id()
    const device = {
      id: id(),
      agent: (agent || 'Browser').slice(0, 200),
      csrf: id(),
      expires: now() + ttlMs,
      at: new Date().toISOString(),
    }
    sessions.set(sid, device)
    return { sid, device }
  }
  function remove(token) {
    sessions.delete(token)
  }
  function list() {
    return [...sessions.values()]
  }
  function revoke(deviceId, current) {
    for (const [token, device] of sessions) {
      if (device.id !== deviceId || device === current) continue
      sessions.delete(token)
      return device
    }
    return null
  }

  return { prune, get, create, remove, list, revoke }
}
