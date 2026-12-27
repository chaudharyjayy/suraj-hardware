// Entry point. `node server.mjs` starts the local preview; tests import launch().
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './src/server/launch.mjs'

export { launch }

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  process.umask(0o077)
  const app = await launch()
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close())
}
