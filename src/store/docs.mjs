// Encrypted document store on SQLite. Values are sealed with AES-256-GCM and
// bound to their (kind, key) path as additional authenticated data.
import { DatabaseSync, backup } from 'node:sqlite'
import { codec } from '../infra/vault.mjs'
import { requireThat } from '../domain/errors.mjs'

export function openDocs(file, key) {
  const { seal, open } = codec(key)
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS docs(kind TEXT, key TEXT, value TEXT NOT NULL, PRIMARY KEY(kind,key))')
  const version = db.prepare('PRAGMA user_version').get().user_version
  if (version > 1) throw Error('Database version too new')
  if (!version) db.exec('PRAGMA user_version=1')

  const read = db.prepare('SELECT value FROM docs WHERE kind=? AND key=?')
  const list = db.prepare('SELECT key,value FROM docs WHERE kind=? ORDER BY rowid DESC')
  const write = db.prepare('INSERT INTO docs VALUES(?,?,?) ON CONFLICT(kind,key) DO UPDATE SET value=excluded.value')
  const removeStatement = db.prepare('DELETE FROM docs WHERE kind=? AND key=?')

  const get = (kind, docKey) => {
    const row = read.get(kind, docKey)
    return row ? open(kind + '/' + docKey, row.value) : null
  }
  const all = kind => list.all(kind).map(row => open(kind + '/' + row.key, row.value))
  const put = (kind, docKey, value) => {
    write.run(kind, docKey, seal(kind + '/' + docKey, value))
    return value
  }
  const remove = (kind, docKey) => removeStatement.run(kind, docKey)
  const find = (kind, docKey) => {
    const row = get(kind, docKey)
    requireThat(row, 'Record not found.', 404)
    return row
  }
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      db.exec('COMMIT')
      return value
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return { get, all, put, remove, find, tx, backupTo: path => backup(db, path), close: () => db.close() }
}
