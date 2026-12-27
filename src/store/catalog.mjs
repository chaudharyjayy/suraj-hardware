// Staff product editing and the public catalog.
import { changesOpenVariant } from '../domain/inventory.mjs'
import { validateProduct, isListed, deliveryApproved } from '../domain/catalog.mjs'
import { requireThat } from '../domain/errors.mjs'
import { str, num } from '../domain/validators.mjs'
import { id, nowIso } from '../shared/ids.mjs'

export function createCatalog({ all, put, find, inventory }) {
  const { stock } = inventory

  function publicProduct(variant) {
    const { count, checked, approval, dry, ...visible } = variant.data
    const inStock = stock(variant).available > 0
    const deliverable = deliveryApproved(variant.data)
    return {
      ...visible,
      photo: '/api/photo/' + variant.sku + '?v=' + variant.revision,
      sku: variant.sku,
      fulfilment: deliverable ? 'local' : 'enquiry',
      stockStatus: inStock ? 'in_stock' : 'out',
      purchasable: inStock && deliverable,
    }
  }

  const routes = [
    {
      method: 'GET',
      path: '/photo/:sku',
      handler: ({ params }) => {
        const variant = find('variant', params.sku)
        requireThat(isListed(variant), 'Photo unavailable.', 404)
        return variant.data.photo
      },
    },
    {
      method: 'GET',
      path: '/products',
      handler: () => ({ products: all('variant').filter(isListed).map(publicProduct) }),
    },
    {
      method: 'GET',
      path: '/staff/variants',
      handler: () => {
        const variants = all('variant').map(stock)
        return {
          variants: variants.filter(variant => !variant.gaps.length),
          drafts: variants.filter(variant => variant.gaps.length),
        }
      },
    },
    {
      method: 'POST',
      path: '/staff/products',
      handler: ({ body }) => {
        const old = body.sku ? find('variant', str(body.sku)) : null
        requireThat((old?.revision ?? 0) === body.revision, 'Reload the stock list and try again.', 409)
        if (old) requireThat(!stock(old).reserved, 'Wait for the open checkout to finish before editing this item.', 409)
        const next = validateProduct(body)
        if (old) requireThat(!changesOpenVariant(old, next.data, all('order')),
          'An open paid order needs this exact item. Add a separate product for a different size or pack.', 409)
        const sku = old?.sku ?? ('SH-' + id().slice(0, 8).toUpperCase())
        return stock(put('variant', sku, {
          sku,
          revision: body.revision + 1,
          paused: old?.paused ?? false,
          ...next,
        }))
      },
    },
    {
      method: 'PATCH',
      path: '/staff/variants/:sku',
      handler: ({ body, params }) => {
        const variant = find('variant', params.sku)
        requireThat(!variant.gaps.length && variant.revision === body.expectedRevision, 'Stock has changed. Reload before editing.', 409)
        const reason = str(body.reason, 500, true)
        if (body.action === 'SET_COUNT') {
          variant.data.count = num(body.value, stock(variant).reserved, 100000)
        } else {
          requireThat(['PAUSE_SALES', 'RESUME_SALES'].includes(body.action))
          variant.paused = body.action === 'PAUSE_SALES'
        }
        variant.revision++
        put('stockLog', id(), { at: nowIso(), reason, sku: params.sku, action: body.action, count: variant.data.count })
        return stock(put('variant', params.sku, variant))
      },
    },
  ]

  return { routes, publicProduct }
}
