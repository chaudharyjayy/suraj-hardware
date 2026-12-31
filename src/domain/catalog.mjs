// Product rules: fields, photo checks, publish gaps and listing state.
import { requireThat } from './errors.mjs'
import { str, num } from './validators.mjs'

const MAX_PHOTO_BYTES = 1048576
const MAX_PHOTO_DATA_URL = 1400000
const MAX_COUNT = 100000
const MAX_PRICE_PAISE = 100000000
const CATEGORIES = ['paint', 'plumbing', 'electrical']
const FULFILMENT = ['local', 'enquiry']
const TEXT_FIELDS = ['name', 'category', 'specification', 'diameter', 'thread', 'pack', 'unit', 'fulfilment', 'approval']
const LIQUID_OR_SOLVENT = /\b(thinners?|adhesives?|liquid|emulsion|enamel|distemper|primer|solvents?)\b/i
const DRY_PAINT_TOOL = /\b(brush(es)?|rollers?|tray(s)?|tapes?|sandpaper|scrapers?)\b/i

export function deliveryApproved(data) {
  return Boolean(data.fulfilment === 'local' && data.dry && data.approval &&
    !LIQUID_OR_SOLVENT.test(data.name) && (data.category !== 'paint' || DRY_PAINT_TOOL.test(data.name)))
}

export const isListed = variant => !variant.paused && !variant.gaps.length

function checkPhoto(photo) {
  requireThat(/^data:image\/(png|jpeg|webp);base64,[\w+/]+=*$/.test(photo) &&
    Buffer.byteLength(photo.split(',')[1], 'base64') <= MAX_PHOTO_BYTES,
  'Choose a PNG, JPEG or WebP under 1 MB.')
  const bytes = Buffer.from(photo.split(',')[1], 'base64')
  const mime = photo.split(';')[0]
  const prefix = bytes.subarray(0, 12).toString('hex')
  requireThat(
    (mime === 'data:image/png' && prefix.startsWith('89504e470d0a1a0a')) ||
    (mime === 'data:image/jpeg' && prefix.startsWith('ffd8ff')) ||
    (mime === 'data:image/webp' && prefix.startsWith('52494646') && prefix.endsWith('57454250')),
    'The image signature does not match its format.')
}

/** Validate a staff product payload. Missing fields are allowed and reported as gaps. */
export function validateProduct(body) {
  const data = {}
  for (const key of TEXT_FIELDS) data[key] = str(body[key])
  data.photo = str(body.photo, MAX_PHOTO_DATA_URL)
  if (data.photo) checkPhoto(data.photo)
  for (const key of ['fitting', 'dry', 'checked']) data[key] = body[key] === true
  for (const key of ['price', 'count']) {
    data[key] = body[key] == null || body[key] === ''
      ? null
      : num(body[key], 0, key === 'count' ? MAX_COUNT : MAX_PRICE_PAISE)
  }
  const gaps = ['name', 'category', 'specification', 'pack', 'unit', 'photo', 'fulfilment'].filter(key => !data[key])
  if (data.category) requireThat(CATEGORIES.includes(data.category), 'Choose a department.')
  if (data.fulfilment) requireThat(FULFILMENT.includes(data.fulfilment), 'Choose local delivery or enquiry only.')
  if (data.fitting) {
    for (const key of ['diameter', 'thread']) if (!data[key]) gaps.push(key)
  }
  if (!data.price) gaps.push('price')
  if (data.count === null) gaps.push('stock count')
  if (!data.checked) gaps.push('owner verification')
  if (data.fulfilment === 'local') {
    if (!data.approval) gaps.push('courier approval')
    if (!deliveryApproved({ ...data, approval: true })) {
      gaps.push('choose enquiry only for liquids or unverified paint items')
    }
  }
  return { data, gaps }
}
