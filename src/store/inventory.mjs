// Reservation-aware stock view. Open checkouts ("new" orders) hold stock.
// The held map is cached for the current store call and reset at its start.
export function createInventory({ all }) {
  let held = null

  function reset() {
    held = null
  }
  function stock(variant) {
    if (!held) {
      held = new Map()
      for (const order of all('order')) {
        if (order.status !== 'new') continue
        for (const line of order.lines) held.set(line.sku, (held.get(line.sku) || 0) + line.qty)
      }
    }
    const reserved = held.get(variant.sku) || 0
    return {
      ...variant,
      reserved,
      available: variant.data.count === null ? null : variant.data.count - reserved,
    }
  }

  return { stock, reset }
}
