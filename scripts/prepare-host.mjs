// Run locally once on the shop computer. No network requests and no printed secrets.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { vault } from '../src/infra/vault.mjs'
const dir = '.local/hosted-test'
process.umask(0o077)
mkdirSync(dir,{recursive:true,mode:0o700})
const { key } = await vault(dir)
const owner = readFileSync(dir+'/owner.json','utf8')
const output = ['SHOP_VAULT_KEY='+key.toString('hex'), "SHOP_OWNER_HASH='"+owner+"'"].join('\n')+'\n'
writeFileSync(dir+'/functions.env',output,{flag:'wx',mode:0o600})
console.log('Prepared private settings and sign-in instructions in '+dir+'. Keep them outside Git.')
