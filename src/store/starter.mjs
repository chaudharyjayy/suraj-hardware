// The owner supplied the reference, not the selling terms. Never replace their edits.
import { validateProduct } from '../domain/catalog.mjs'

export function addStarterDraft(docs) {
  const sku = 'SH-B076C001'
  if (docs.get('variant', sku)) return
  const draft = validateProduct({
    category: 'paint',
    name: 'Asian Paints Water Thinnable Primer',
    specification: 'White · Matte · 10 L total',
    fulfilment: 'enquiry',
  })
  docs.put('variant', sku, {
    sku, revision: 1, paused: false, ...draft,
    reference: 'Amazon India B076VDVYCV lists 10 × 1 L. Check the actual packs and selling unit at the shop before listing.',
  })
}
