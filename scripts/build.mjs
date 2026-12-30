// Only the API depends on hosted configuration. Never serve a training page at /.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

rmSync('dist', { force:true, recursive:true })
mkdirSync('dist')
for (const entry of ['css','js','index.html','admin.html']) cpSync('public/'+entry, 'dist/'+entry, { recursive:true })
writeFileSync('dist/_redirects', '/admin /admin.html 200\n/admin/ /admin.html 200\n')
const tour = 'tour.html'
execFileSync('python3',['make-tour.py','dist/'+tour])
const policy = "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'"
writeFileSync('dist/_headers', (['/','/index.html','/admin','/admin/','/admin.html'].map(
  path => path+'\n  Content-Security-Policy: '+policy+'\n').join('')) +
  '/*\n  X-Robots-Tag: noindex, nofollow\n')
console.log('Built storefront, staff desk and isolated walkthrough.')
if (/^[a-f0-9]{40}$/.test(process.env.COMMIT_REF || '')) writeFileSync('dist/build.txt',process.env.COMMIT_REF+'\n')
// Check the existing deployed candidate before promoting PR #2.
if (process.env.NETLIFY === 'true' && process.env.CONTEXT === 'deploy-preview' && process.env.REVIEW_ID === '2') {
  execFileSync(process.execPath, ['scripts/verify-shop.mjs','--review'], {stdio:'inherit'})
}
