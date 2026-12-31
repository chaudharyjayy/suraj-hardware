// HTTP request handler: security headers, local-only checks, sessions, static
// files and the /api pipeline. Route logic lives in src/store.
import { fileURLToPath } from 'node:url'
import { LIMITS } from '../../config/limits.mjs'
import { requireThat, statusOf } from '../domain/errors.mjs'
import { id, hash } from '../shared/ids.mjs'
import { parseCookies, readJsonBody } from './request.mjs'
import { loadStatic } from './static.mjs'

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}

export function createHandler({ config, store, cache, sessions, limiter, sign, verify, log, getPort }) {
  const assets = config.siteOrigin ? null : loadStatic(fileURLToPath(new URL('../../public', import.meta.url)))
  const latencies = []
  let active = 0
  let checking = 0
  let stopping = false

  async function handle(req, res) {
    const start = performance.now()
    const trace = id()
    const method = req.method
    const write = method !== 'GET'
    let route = 'other'
    res.setHeader('X-Request-ID', trace)
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value)
    const json = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    active++
    res.on('close', () => {
      active--
      const ms = Math.round((performance.now() - start) * 10) / 10
      if (latencies.length >= LIMITS.telemetry.latencySamples) latencies.shift()
      latencies.push(ms)
      log({ trace, route, method, status: res.statusCode, ms })
    })

    try {
      requireThat(!stopping && active <= LIMITS.http.maxActiveRequests, 'Shop busy. Please try later.', 503)
      const host = req.headers.host
      const origin = (config.tls ? 'https://' : 'http://') + host
      if (config.siteOrigin) {
        requireThat(origin === config.siteOrigin, 'Check the shop address.', 403)
      } else {
        const port = getPort()
        requireThat(['127.0.0.1:' + port, 'localhost:' + port].includes(host), 'Local preview only.', 403)
      }
      const url = new URL(req.url, origin)
      requireThat(url.origin === origin, 'Local preview only.', 403)
      const pathname = url.pathname
      const jar = parseCookies(req.headers.cookie)
      const out = []
      const setCookie = (name, value, path, seconds) => {
        out.push(name + '=' + value + '; HttpOnly; SameSite=Strict; Path=' + path + '; Max-Age=' + seconds + (config.tls ? '; Secure' : ''))
        res.setHeader('Set-Cookie', out)
      }

      const [token, signature] = (jar.guest || '').split('.')
      const validGuest = Boolean(token && signature && signature === sign(token))
      const guest = validGuest ? token : id()
      if (!validGuest) setCookie('guest', guest + '.' + sign(guest), '/', LIMITS.guest.cookieSeconds)

      if (!pathname.startsWith('/api/')) {
        requireThat(assets, 'Page unavailable.', 404)
        route = 'static'
        requireThat(!write, 'Read only.', 405)
        if (pathname === '/favicon.ico') {
          res.writeHead(204)
          return res.end()
        }
        const asset = assets.get(pathname)
        requireThat(asset, 'Page unavailable.', 404)
        const useBrotli = /\bbr\b/.test(req.headers['accept-encoding'] || '')
        res.setHeader('Cache-Control', 'private, no-cache')
        res.setHeader('Vary', 'Accept-Encoding')
        res.setHeader('ETag', asset.etag)
        if (req.headers['if-none-match'] === asset.etag) {
          res.writeHead(304)
          return res.end()
        }
        res.setHeader('Content-Type', asset.type + '; charset=utf-8')
        if (useBrotli) res.setHeader('Content-Encoding', 'br')
        return res.end(useBrotli ? asset.br : asset.file)
      }

      const path = pathname.slice(4)
      const staff = path.startsWith('/staff/')
      route = staff ? 'staff' : 'shop'
      limiter('local', LIMITS.rate.localMax)
      limiter(guest, LIMITS.rate.guestMax)
      if (write) {
        requireThat(validGuest && req.headers.origin === origin && (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'),
          'Refresh this page and try again.', 403)
        limiter(guest + ':writes', LIMITS.rate.guestWritesMax)
      }

      sessions.prune()
      const sid = jar.staffSid
      const session = sessions.get(sid)

      const customer = config.customers?.get(jar.customerSid)
      const signedIn = Boolean(customer && customer.expires > Date.now() && config.googleCustomer)
      const identity = !staff && signedIn ? customer.subject : guest
      if (path === '/auth/logout' && method === 'POST') {
        config.customers?.delete(jar.customerSid)
        setCookie('customerSid', '', '/api', 0)
        return json({ signedIn: false })
      }

      if (path === '/staff/session') {
        route = 'session'
        if (!write) return json({ authenticated: Boolean(session), csrfToken: session?.csrf,
          configured: Boolean(verify || config.googleStaff), googleEnabled: Boolean(config.googleStaff),
          suggestionsEnabled: Boolean(session && config.suggest) })
        if (method === 'POST') {
          requireThat(verify && !config.googleStaff, 'Password sign-in unavailable.', 403)
          limiter('login', LIMITS.rate.loginMax)
          requireThat(checking < LIMITS.rate.loginConcurrency, 'Please try again shortly.', 429)
          const body = await readJsonBody(req)
          let verified
          checking++
          try {
            verified = await verify(body.staffId, body.password)
          } finally {
            checking--
          }
          if (!verified) store.audit('unknown', 'Login failed')
          requireThat(verified, 'Unable to sign in. Check your details.', 401)
          sessions.remove(sid)
          const { sid: newSid, device } = sessions.create(req.headers['user-agent'] || 'Browser')
          setCookie('staffSid', newSid, '/api/staff', LIMITS.session.cookieSeconds)
          store.audit('owner', 'Signed in', device.id.slice(0, 8))
          return json({ authenticated: true, csrfToken: device.csrf })
        }
      }

      const actor = staff ? 'owner ' + session?.id.slice(0, 8) : 'guest ' + hash(guest).slice(0, 8)
      if (staff) {
        requireThat(session, 'Sign in to the shop desk.', 401)
        if (write) requireThat(req.headers['x-csrf-token'] === session.csrf, 'Refresh the staff page.', 403)

        if (path === '/staff/product-suggestions' && method === 'POST') {
          requireThat(config.suggest, 'Suggestions unavailable.', 503)
          limiter('product-suggestions', 5)
          const {note} = await readJsonBody(req, 2000)
          const result = await config.suggest(note)
          store.audit(actor, 'Requested product label suggestions')
          return json(result)
        }
        if (method === 'DELETE' && path === '/staff/session') {
          store.audit(actor, 'Signed out')
          sessions.remove(sid)
          setCookie('staffSid', '', '/api/staff', 0)
          return json({ authenticated: false })
        }
        if (path === '/staff/audit-link' && !write) {
          const until = Date.now() + LIMITS.audit.linkTtlMs
          const tag = sign('audit/' + session.id + '/' + until)
          return json({ url: '/api/staff/audit-download?until=' + until + '&tag=' + tag })
        }
        if (path === '/staff/audit-download' && !write) {
          const until = Number(url.searchParams.get('until'))
          requireThat(until > Date.now() && url.searchParams.get('tag') === sign('audit/' + session.id + '/' + until), 'Download expired.', 403)
          res.setHeader('Content-Disposition', 'attachment; filename="shop-activity.json"')
          const report = store.call('GET', '/staff/audit', {}, guest, true)
          store.audit(actor, 'Downloaded recent activity')
          return json(report)
        }
        if (path === '/staff/devices' && !write) {
          const sorted = latencies.slice().sort((a, b) => a - b)
          return json({
            devices: sessions.list().map(({ id: deviceId, agent, at }) => ({ id: deviceId, agent, at, current: deviceId === session.id })),
            p95: sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)],
          })
        }
        if (method === 'DELETE' && path.startsWith('/staff/devices/')) {
          const target = path.split('/').at(-1)
          const revoked = sessions.revoke(target, session)
          if (revoked) {
            store.audit(actor, 'Revoked device', revoked.id.slice(0, 8))
            return json({ ok: true })
          }
          requireThat(false, 'Device unavailable.', 404)
        }
      }

      if (config.siteOrigin && write && !staff) {
        requireThat(config.googleStaff || verify,'Ordering is not available yet.',503)
      }
      const body = write ? await readJsonBody(req) : {}
      const replayKey = write ? req.headers['idempotency-key'] : null
      if (write) requireThat(typeof replayKey === 'string' && /^[\w-]{12,96}$/.test(replayKey), 'Missing request reference.')

      const run = () => store.call(method, path, body, identity, staff, replayKey, actor)
      const result = !write && path === '/products' ? await cache.get('catalog', async () => run()) : run()
      if (!write && path === '/config' && config.siteOrigin) {
        return json({ ...result, signedIn, googleEnabled: Boolean(config.googleCustomer), orderingEnabled: Boolean(config.googleStaff || verify) })
      }
      if (write && path !== '/quote') cache.clear()
      if (!write && path.startsWith('/photo/')) {
        const [meta, base64] = result.split(',')
        res.setHeader('Content-Type', meta.slice(5).split(';')[0])
        res.setHeader('Cache-Control', 'private, max-age=120')
        return res.end(Buffer.from(base64, 'base64'))
      }
      return json(result)
    } catch (error) {
      const status = statusOf(error)
      if (status === 429) res.setHeader('Retry-After', '60')
      if (status === 500) log({ trace, event: 'internal_error', type: error?.name })
      if (!res.headersSent) json({ message: status === 500 ? 'We could not complete this action. Try again.' : error.message }, status)
    }
  }

  return { handle, stop() { stopping = true } }
}
