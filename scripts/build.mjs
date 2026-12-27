// An unconfigured site can only rehearse. Keep all owner data outside dist/.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const mode = process.env.SHOP_MODE || 'practice'
if (!['practice','connected'].includes(mode)) throw Error('Unknown SHOP_MODE')
rmSync('dist', { force:true, recursive:true })
mkdirSync('dist')
const connected = mode === 'connected'
if (connected) {
  for (const entry of ['css','js','index.html','admin.html']) cpSync('public/'+entry, 'dist/'+entry, { recursive:true })
  writeFileSync('dist/_redirects', '/admin /admin.html 200\n/admin/ /admin.html 200\n')
}
const tour = connected ? 'tour.html' : 'index.html'
execFileSync('python3',['make-tour.py','dist/'+tour])
const policy = "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'"
writeFileSync('dist/_headers', (connected ? ['/','/index.html','/admin','/admin/','/admin.html'].map(
  path => path+'\n  Content-Security-Policy: '+policy+'\n').join('') : '') +
  '/*\n  X-Robots-Tag: noindex, nofollow\n')
console.log('Built delivery preview in '+mode+' mode.')
