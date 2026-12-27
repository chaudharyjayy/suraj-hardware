import {launch} from './server.mjs'
import {execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const staff=fileURLToPath(new URL('./.local/staff.txt',import.meta.url))
process.umask(0o077)
const app=await launch({port:Number(process.env.PORT||3016),tls:process.env.LOCAL_TLS==='1'})
console.log('Shop  '+app.url+'\nStaff desk  '+app.url+'/admin')
if(existsSync(staff))console.log('Owner sign-in details are in '+staff+'\nSave them privately and remove the temporary file.')
if(process.platform==='darwin'){
  if(existsSync(staff))execFile('/usr/bin/open',['-R',staff])
  execFile('/usr/bin/open',[app.url])
}
for(const s of ['SIGTERM','SIGINT'])process.once(s,()=>app.close())
