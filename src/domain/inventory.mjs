// A change to commercial terms can apply to future sales. A different size,
// thread or pack needs a separate SKU while the original may still be returned.
const identity = ['category','name','specification','diameter','thread','fitting','pack','unit']

export function changesOpenVariant(previous, nextData, orders) {
  if (!identity.some(key => previous.data[key] !== nextData[key])) return false
  return orders.some(order =>
    order.paymentStatus === 'paid' &&
    !['delivered','collected','refunded'].includes(order.status) &&
    order.lines.some(line => line.sku === previous.sku)
  )
}

export function reconcileReturn(onHand, quantity, unavailable) {
  const sellable = quantity - unavailable
  if (onHand == null) return { count: null, restored: 0, pendingRecount: sellable }
  return { count: onHand + sellable, restored: sellable, pendingRecount: 0 }
}
