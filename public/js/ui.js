// Shared shop-desk markup helpers and small formatting utilities.
import { esc } from './common.js'

const icons = {
  orders: 'M5 4h14v17H5z M9 2h6v4H9z M9 11h6 M9 15h4',
  stock: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5',
  messages: 'M3 4h18v13H9l-6 4z M7 9h10 M7 13h6',
  setup: 'M3 6h4m4 0h10M3 17h10m4 0h4 M7 4h4v5H7z M13 14h4v5h-4z',
  close: 'M6 6l12 12M18 6L6 18',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2l-2 2v1M12 17v.1',
  refresh: 'M21 5v6h-6M3 19v6h6M21 11a9 9 0 0 0-16-5M3 13a9 9 0 0 0 16 5',
  plus: 'M12 4v16 M4 12h16',
}

export const icon = (id, n = 20) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[id]}"/></svg>`
export const safe = value => esc(String(value ?? ''))
export const when = value =>
  value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
export const badge = (value, warning = false) => `<span class="badge${warning ? ' alert' : ''}">${safe(value)}</span>`
export const field = (name, title, value = '', attrs = '') =>
  `<label>${title}<input name="${name}" value="${safe(value)}" ${attrs}></label>`
export const area = (name, title, value = '', attrs = '') =>
  `<label>${title}<textarea name="${name}" rows="3" ${attrs}>${safe(value)}</textarea></label>`
export const check = (name, title, value = false, attrs = '') =>
  `<label class="check"><input type="checkbox" name="${name}" ${value ? 'checked' : ''} ${attrs}>${title}</label>`
export const select = (name, title, value, options, attrs = '') =>
  `<label>${title}<select name="${name}" ${attrs}>${Object.entries(options).map(([key, text]) => `<option value="${key}" ${value === key ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`
export const priceField = (name, title, value) =>
  field(name, title, value == null ? '' : (value / 100).toFixed(2), 'type="number" step=".01" min="0" inputmode="decimal"')
export const btn = (action, title, css = 'quiet', i = '') =>
  `<button type="button" class="${css}" data-do="${action}" data-i="${i}">${title}</button>`
export const issue = '<p role="alert" class="problem"></p>'
export const number = value => (value === '' || value == null ? null : Number(value))
export const paise = value => (number(value) === null ? null : Math.round(Number(value) * 100))
