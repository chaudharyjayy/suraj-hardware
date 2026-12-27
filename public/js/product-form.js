// Product editor markup. Shared by add and edit flows.
import { btn, check, field, paise, priceField, safe, select } from './ui.js'

export const gaps = r =>
  r?.gaps?.length ? `<p class="note warm">Missing or unverified · ${safe(r.gaps.join(', '))}</p>` : ''

/** Inner form content for the product editor dialog. */
export function productForm(r, draft, p, photo) {
  return `
    <small>Add one variant per listing. Leave unknown details blank to keep it as a draft.</small>
    ${gaps(r)}
    ${r?.reference ? `<p class="note">${safe(r.reference)}</p>` : ''}
    ${r ? '' : `<div class="between"><small id="autosave">${draft ? 'Unsaved fields restored. Reattach any photo.' : 'Text autosaves in this tab until sign-out.'}</small><button type="button" class="quiet" data-do="discard" ${draft ? '' : 'hidden'}>Clear draft</button></div>`}
    <details class="stage" open><summary>1 · Product and size</summary><div class="stack">
    ${field('name', 'Product name', p.name)}
    ${select('category', 'Department', p.category, { '': 'Choose department', paint: 'Paint', plumbing: 'Plumbing', electrical: 'Electrical' })}
    ${field('specification', 'Size, shade, rating or other specification', p.specification)}
    <div class="two">
      ${field('pack', 'Pack quantity', p.pack)}
      ${field('unit', 'Selling unit', p.unit)}
    </div>
    <div id="plumbing" class="stack">
      ${check('fitting', 'Plumbing fitting', p.fitting)}
      <div class="two" id="details">
        ${field('diameter', 'Diameter with unit', p.diameter)}
        ${field('thread', 'Thread type', p.thread)}
      </div>
    </div>
    </div></details>
    <details class="stage"><summary>2 · Photo, price and stock</summary><div class="stack">
    <fieldset class="stack"><legend>Photo</legend>
      <div class="row" id="preview" ${photo ? '' : 'hidden'}>
        <img class="thumb" id="picture" ${photo ? `src="${safe(photo)}"` : ''} alt="Product preview">
        ${btn('remove-photo', 'Remove photo')}
      </div>
      <label>Choose a photo <small>JPG, PNG or WebP · up to 12 MB, resized on this device</small><input name="upload" type="file" accept="image/jpeg,image/png,image/webp"></label>
    </fieldset>
    <fieldset class="stack"><legend>Price and stock</legend>
      <div class="two">
        ${priceField('price', 'Price per unit (₹)', draft ? paise(p.price) : p.price)}
        ${field('count', 'Stock on hand', p.count, 'type="number" min="0" step="1" inputmode="numeric"')}
      </div>
      ${r?.reserved ? `<small>${r.reserved} reserved. Include these in the count.</small>` : ''}
    </fieldset>
    </div></details>
    <details class="stage"><summary>3 · Delivery eligibility</summary><div class="stack">
    <fieldset class="stack"><legend>Fulfilment</legend>
      ${select('fulfilment', 'How can customers get this?', p.fulfilment === 'pickup' ? 'enquiry' : p.fulfilment, { '': 'Choose a method', local: 'Local delivery', enquiry: 'Enquiry only' })}
      <small>Choose enquiry only for liquid paint, thinner and adhesives. Customers can ask about them without placing an order.</small>
      <div id="delivery" class="stack">
        ${check('dry', 'This is a dry item approved for delivery.', p.dry)}
        ${field('approval', 'Courier approval reference', p.approval)}
      </div>
    </fieldset>
    </div></details>
    ${check('checked', 'I verified the product details, stock and price. List this variant in the preview if complete.')}
    ${r && r.group !== 'draft' ? '<p class="note warm">Saving as a draft removes this listing from the storefront.</p>' : ''}
  `
}
