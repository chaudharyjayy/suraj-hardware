import { requireThat } from './errors.mjs'

export function str(value, max = 240, required = false) {
  requireThat(value == null || typeof value === 'string', 'Use text for this field.')
  const text = (value ?? '').trim()
  requireThat(text.length <= max && (!required || text.length),
    'Please enter the required details within ' + max + ' characters.')
  return text
}

export function num(value, min = 0, max = 100000000) {
  requireThat(Number.isSafeInteger(value) && value >= min && value <= max, 'Check the quantity or amount.')
  return value
}

export function pinCode(value) {
  requireThat(typeof value === 'string' && /^[1-9]\d{5}$/.test(value), 'Enter a six-digit PIN.')
  return value
}

export const norm = value => value.trim().replace(/\s+/g, ' ').toLowerCase()
