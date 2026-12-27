// Delivery eligibility and quote snapshots.
import { isListed } from '../domain/catalog.mjs'
import { requireThat } from '../domain/errors.mjs'
import { str, num, pinCode, norm } from '../domain/validators.mjs'
import { id, hash } from '../shared/ids.mjs'

const QUOTE_TTL_MS = 10 * 60 * 1000

export function createQuotes({ get, put, find, settings, inventory }) {
  const { stock } = inventory

  function compute(body) {
    const method = body.method
    requireThat(['pickup', 'delivery'].includes(method))
    requireThat(Array.isArray(body.lines) && body.lines.length > 0 && body.lines.length <= 50, 'Add an item first.')
    const seen = new Set()
    const reasons = []
    const lines = body.lines.map(row => {
      const sku = str(row?.sku, 60, true)
      const qty = num(row.qty, 1, 999)
      requireThat(!seen.has(sku), 'Please combine repeated items.')
      seen.add(sku)
      const variant = find('variant', sku)
      const data = variant.data
      requireThat(isListed(variant) && stock(variant).available >= qty,
        'An item is no longer available in this quantity. Review your basket.', 409)
      if (method === 'delivery' && data.fulfilment !== 'local') {
        reasons.push({ sku, message: data.name + ' is pickup only. Collect everything or remove this item for delivery.' })
      }
      return {
        sku,
        qty,
        fulfilment: data.fulfilment,
        name: data.name,
        price: data.price,
        specs: [data.specification, data.diameter, data.thread, data.pack, data.unit].filter(Boolean).join(' · '),
        revision: variant.revision,
      }
    })
    const subtotalPaise = lines.reduce((sum, line) => sum + line.price * line.qty, 0)
    const pickupAddress = settings().pickupAddress
    requireThat(pickupAddress, 'The shop needs to confirm its pickup address before checkout.')
    let destination = null
    let status = 'eligible'
    let deliveryPaise = 0
    if (method === 'delivery') {
      const pin = str(body.pin, 6)
      const zone = get('zone', pin)
      const { addressLine, city, locality } = body.destination || {}
      destination = { pin, addressLine: str(addressLine, 500), city: str(city), locality: str(locality) }
      if (reasons.length) status = 'pickup_only'
      else if (!pin) status = 'address_required'
      else if (!zone) status = 'out_of_zone'
      else if (destination.addressLine.length < 4 || !destination.city || !destination.locality) status = 'address_required'
      else if (norm(zone.city) !== norm(city) || norm(zone.locality) !== norm(locality)) status = 'out_of_zone'
      deliveryPaise = status === 'eligible' ? zone.fee : null
    }
    return {
      method,
      lines,
      pickupAddress,
      destination,
      reasons,
      status,
      subtotalPaise,
      deliveryPaise,
      totalPaise: deliveryPaise === null ? null : subtotalPaise + deliveryPaise,
    }
  }

  function quote(body, guest) {
    if (!body.method && !body.lines) {
      const zone = get('zone', pinCode(body.pin))
      if (!zone) return { coverage: 'out_of_zone' }
      const { city, locality, fee } = zone
      return { coverage: 'in_zone', city, locality, fee }
    }
    const view = compute(body)
    if (view.status !== 'eligible') return { ...view, quote: null }
    const created = { id: id(), expiresAt: new Date(Date.now() + QUOTE_TTL_MS).toISOString() }
    const summaryRevision = hash(JSON.stringify(view))
    put('quote', created.id, {
      ...created,
      guest,
      summaryRevision,
      request: {
        method: view.method,
        lines: view.lines,
        pin: view.destination?.pin,
        destination: view.destination,
      },
    })
    return { ...view, summaryRevision, quote: created }
  }

  const routes = [
    { method: 'POST', path: '/quote', handler: ({ body, guest }) => quote(body, guest) },
  ]

  return { compute, routes }
}
