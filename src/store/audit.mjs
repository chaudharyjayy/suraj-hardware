// Local activity log for the shop desk.
import { id, nowIso } from '../shared/ids.mjs'

const PAGE_SIZE = 80

export function createAudit({ all, put }) {
  function record(actor, event, ref = '') {
    put('audit', id(), { actor, event, ref, at: nowIso() })
  }
  const recent = () => all('audit').slice(0, PAGE_SIZE)
  return { record, recent }
}
