// Preloaded static assets from public/ (HTML, CSS, JS, SVG) with ETag + Brotli.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { brotliCompressSync } from 'node:zlib'
import { hash } from '../shared/ids.mjs'

const MIME = { css: 'text/css', js: 'text/javascript', html: 'text/html', svg: 'image/svg+xml' }
const PAGE_ALIASES = { '/': '/index.html', '/admin': '/admin.html', '/admin/': '/admin.html' }

export function loadStatic(publicDir) {
  const files = new Map()
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      const type = MIME[entry.name.split('.').pop()]
      if (!type) continue
      const file = readFileSync(full)
      const urlPath = '/' + relative(publicDir, full).split(sep).join('/')
      files.set(urlPath, { file, br: brotliCompressSync(file), type, etag: '"' + hash(file) + '"' })
    }
  }
  walk(publicDir)
  return {
    get(pathname) {
      return files.get(PAGE_ALIASES[pathname] || pathname) || null
    },
  }
}
