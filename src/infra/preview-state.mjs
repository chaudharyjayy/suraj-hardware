// Short-lived in-process copy. A successful conditional database write commits
// the entire test transaction, including reservations, audit events and retries.
import { requireThat } from '../domain/errors.mjs'
import { codec } from './vault.mjs'

export function previewDocs(entries) {
  let rows = new Map(entries)
  const get = (kind,id) => structuredClone(rows.get(kind+'/'+id) ?? null)
  function find(kind,id) {
    const row = get(kind,id)
    requireThat(row, 'Record not found.', 404)
    return row
  }
  function all(kind) {
    return [...rows].reverse().filter(([path])=>path.startsWith(kind+'/')).map(([,row])=>structuredClone(row))
  }
  function tx(run) {
    const before = new Map(rows)
    try { return run() } catch (error) { rows = before; throw error }
  }
  function put(kind,id,value) {
    rows.set(kind+'/'+id,structuredClone(value))
    return value
  }
  return { get, find, put, all, tx, remove:(kind,id)=>rows.delete(kind+'/'+id), entries:()=>[...rows] }
}

export function database(env, fetcher) {
  const { SUPABASE_URL:url, SUPABASE_SECRET_KEY:secret, SHOP_VAULT_KEY:hex } = env
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !secret?.startsWith('sb_secret_') || !/^[a-f0-9]{64}$/.test(hex)) {
    throw Error('Check preview configuration')
  }
  const key = Buffer.from(hex,'hex')
  const {open,seal} = codec(key)
  async function request(query, data) {
    const response = await fetcher(url+'/rest/v1/suraj_preview?id=eq.1&'+query, {
      method:data?'PATCH':'GET', redirect:'error', signal:AbortSignal.timeout(4500),
      headers:{apikey:secret, 'content-type':'application/json', prefer:'return=representation'},
      body:data ? JSON.stringify(data) : undefined,
    })
    if (!response.ok) throw Error('Preview storage unavailable')
    return response.json()
  }
  async function read() {
    const [row] = await request('select=revision,payload')
    if (!Number.isSafeInteger(row?.revision)) throw Error('Missing preview database')
    const state = row.revision===0 ? {entries:[],sessions:[]} : open('preview/'+row.revision,row.payload)
    return {revision:row.revision,state}
  }
  async function save(revision,state) {
    const payload=seal('preview/'+(revision+1),state)
    if (payload.length > 16000000) throw Error('Preview size limit reached')
    const result=await request('revision=eq.'+revision+'&select=revision',{revision:revision+1,payload})
    return result.length===1 && result[0].revision===revision+1
  }
  return {read,save,key}
}
