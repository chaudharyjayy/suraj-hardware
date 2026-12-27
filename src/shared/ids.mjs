import { randomBytes, createHash } from 'node:crypto'

export const id = () => randomBytes(16).toString('hex')
export const hash = value => createHash('sha256').update(value).digest('hex')
export const nowIso = () => new Date().toISOString()
