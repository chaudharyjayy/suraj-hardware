// Friendly launcher for `npm start` and Start.command.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from './config/env.mjs'
import { launch } from './src/server/launch.mjs'

process.umask(0o077)
const config = loadConfig()
const app = await launch(config)
const staff = join(config.dir, 'staff.txt')
console.log('Shop  ' + app.url + '\nStaff desk  ' + app.url + '/admin')
if (existsSync(staff)) console.log('Owner sign-in details are in ' + staff + '\nSave them privately and remove the temporary file.')
if (process.platform === 'darwin') {
  if (existsSync(staff)) execFile('/usr/bin/open', ['-R', staff])
  execFile('/usr/bin/open', [app.url])
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => app.close())
