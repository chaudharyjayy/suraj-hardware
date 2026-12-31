// Store composition: opens the encrypted store, wires domain modules and routes.
import { randomBytes } from 'node:crypto'
import { openDocs } from './docs.mjs'
import { composeStore } from './compose.mjs'
export { composeStore }

export function openStore(file, key = randomBytes(32), changed = () => {}) {
  return composeStore(openDocs(file, key), changed)
}
