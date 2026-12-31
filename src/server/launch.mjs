// Application lifecycle: config, vault, store, cache, sessions, snapshots and listener.
import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from '../../config/env.mjs'
import { LIMITS } from '../../config/limits.mjs'
import { vault } from '../infra/vault.mjs'
import { createCache } from '../infra/cache.mjs'
import { createSessions } from '../infra/sessions.mjs'
import { openStore } from '../store/index.mjs'
import { createRateLimiter } from './request.mjs'
import { createHandler } from './handler.mjs'

export async function launch(overrides = {}) {
  const config = loadConfig(process.env, overrides)
  const { verify, sign, key } = await vault(config.dir)
  const cache = createCache({ url: config.redisUrl })
  const store = openStore(join(config.dir, 'shop.sqlite'), key, () => cache.clear())
  const sessions = createSessions()
  const limiter = createRateLimiter()
  let port = config.port
  const log = data => {
    if (!config.quiet) console.log(JSON.stringify({ at: new Date().toISOString(), ...data }))
  }

  const backupsDir = join(config.dir, 'backups')
  mkdirSync(backupsDir, { recursive: true, mode: 0o700 })
  let backing = null
  async function snapshot() {
    if (backing) return backing
    const when = Date.now()
    const dest = join(backupsDir, when + '.sqlite')
    backing = (async () => {
      try {
        await store.backupTo(dest + '.partial')
        renameSync(dest + '.partial', dest)
        const expired = readdirSync(backupsDir)
          .filter(name => /^\d+\.sqlite$/.test(name))
          .sort()
          .slice(0, -LIMITS.backups.keep)
        for (const name of expired) unlinkSync(join(backupsDir, name))
        log({ event: 'backup', ok: true })
      } catch {
        log({ event: 'backup', ok: false })
      } finally {
        backing = null
      }
    })()
    return backing
  }

  const sweep = setInterval(() => {
    sessions.prune()
    if (store.expire()) cache.clear()
  }, LIMITS.backups.sweepMs)
  const daily = setInterval(snapshot, LIMITS.backups.dailyMs)
  const freshBackup = readdirSync(backupsDir).some(name =>
    parseInt(name) > Date.now() - LIMITS.backups.dailyMs && name.endsWith('.sqlite'))
  if (!freshBackup) await snapshot()

  const handler = createHandler({ config, store, cache, sessions, limiter, sign, verify, log, getPort: () => port })
  const server = config.tls
    ? https({
        key: readFileSync(join(config.dir, config.tlsFiles.key)),
        cert: readFileSync(join(config.dir, config.tlsFiles.cert)),
        minVersion: 'TLSv1.2',
      }, handler.handle)
    : http(handler.handle)
  server.requestTimeout = LIMITS.http.requestTimeoutMs
  server.headersTimeout = LIMITS.http.headersTimeoutMs
  server.keepAliveTimeout = LIMITS.http.keepAliveTimeoutMs
  server.maxConnections = LIMITS.http.maxConnections
  server.setTimeout(LIMITS.http.socketTimeoutMs, socket => socket.destroy())

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, config.host, resolve)
  })
  port = server.address().port
  const url = (config.tls ? 'https' : 'http') + '://127.0.0.1:' + port
  log({ event: 'private-preview', url, admin: url + '/admin' })

  let stopping = false
  return {
    url,
    close: async () => {
      if (stopping) return
      stopping = true
      handler.stop()
      clearInterval(sweep)
      clearInterval(daily)
      await new Promise(done => server.close(done))
      await snapshot()
      cache.close()
      store.close()
    },
  }
}
