import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Netlify publishes only the tested shop', () => {
  const config = readFileSync('netlify.toml', 'utf8')
  assert.match(config, /publish\s*=\s*"dist"/)
  assert.match(config, /command\s*=.*node scripts\/build\.mjs/)
  assert.doesNotMatch(config, /make-tour\.py\s+dist\/index\.html/)
})

for (const mode of [undefined, 'practice', 'connected']) {
  test('Separate shopper and owner pages in ' + (mode ?? 'default') + ' mode', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'suraj-build-'))
    t.after(() => rmSync(cwd, { recursive: true, force: true }))
    for (const path of ['scripts', 'public', 'make-tour.py', 'src', 'config']) {
      cpSync(path, join(cwd, path), { recursive: true })
    }
    const env = { PATH: process.env.PATH, HOME: cwd }
    if (mode) env.SHOP_MODE = mode
    execFileSync(process.execPath, ['scripts/build.mjs'], { cwd, env })
    const dist = join(cwd, 'dist')
    const read = file => readFileSync(join(dist, file), 'utf8')
    const shop = read('index.html')
    const admin = read('admin.html')
    for (const html of [shop, admin]) {
      assert.match(html, /width=device-width/)
      assert.doesNotMatch(html, /<iframe|switchView\(|>Shopkeeper<|>Customer<|parent\.offline/i)
      for (const [, asset] of html.matchAll(/(?:href|src)="(\/(?:js|css)\/[^"]+)"/g)) {
        assert.ok(existsSync(join(dist, asset)), 'Missing deployed asset ' + asset)
      }
    }
    assert.match(shop, /src="\/js\/shop\.js"/)
    assert.doesNotMatch(shop, /href="\/admin|Shop dashboard|tour\.html|\/js\/admin\.js/i)
    assert.match(shop, /data-act="cart"/)
    assert.doesNotMatch(admin, /href="\/"|class="store-link"/i)
    assert.match(admin, /src="\/js\/admin\.js"/)
    assert.match(read('js/admin.js'), /\/staff\/session/)
    assert.match(read('_redirects'), /^\/admin\s+\/admin\.html\s+200\s*$/m)
    assert.doesNotMatch(read('js/shop.js'), /Free shop pickup|data-act="pickup"/i)
    const tour = read('tour.html')
    assert.match(tour, />Shopkeeper</)
    assert.match(tour, />Customer</)
    assert.doesNotMatch(tour, /Free shop pickup|Paint pickup/i)
  })
}
