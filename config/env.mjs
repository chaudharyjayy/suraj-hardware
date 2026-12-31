// Environment configuration. All process.env reads for the server live here.
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const projectRoot = fileURLToPath(new URL('..', import.meta.url))
export const defaultDataDir = join(projectRoot, '.local')
export const defaultPort = 3016

function parsePort(value) {
  if (value === undefined || value === null || value === '') return defaultPort
  const port = Number(value)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer from 0 to 65535.')
  }
  return port
}

/**
 * Read runtime configuration from environment variables.
 * Explicit overrides (used by tests and callers) take precedence over env.
 */
export function loadConfig(env = process.env, overrides = {}) {
  return {
    port: parsePort(overrides.port ?? env.PORT),
    host: '127.0.0.1',
    dir: overrides.dir ?? (env.DATA_DIR || defaultDataDir),
    quiet: overrides.quiet ?? false,
    tls: overrides.tls ?? env.LOCAL_TLS === '1',
    redisUrl: env.REDIS_URL ?? '',
    tlsFiles: { key: 'localhost.key', cert: 'localhost.crt' },
  }
}
