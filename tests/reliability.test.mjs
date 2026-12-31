import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launch} from '../server.mjs'
import {openStore} from '../src/store/index.mjs'
import {randomUUID} from 'node:crypto'

process.env.REDIS_URL=''
async function session(t){
  const dir=mkdtempSync(join(tmpdir(),'shop-check-'))
  const app=await launch({port:0,quiet:true,dir})
  t.after(async()=>{await app.close();rmSync(dir,{force:true,recursive:true})})
  const password=readFileSync(join(dir,'staff.txt'),'utf8').split('Password  ')[1].split('\n')[0]
  async function browser(){
    const cookies=new Map()
    let csrf
    const get=async(path,method='GET',data)=>{
      const headers={origin:app.url,cookie:[...cookies.values()].join('; ')}
      if(method!=='GET'){
        headers['content-type']='application/json'
        headers['idempotency-key']=randomUUID()
        if(csrf)headers['x-csrf-token']=csrf
      }
      const res=await fetch(app.url+path,{headers,method,body:JSON.stringify(data)})
      for(const c of res.headers.getSetCookie()){
        assert.match(c,/HttpOnly; SameSite=Strict/)
        cookies.set(c.split('=')[0],c.split(';')[0])
      }
      return res
    }
    const page=await get('/admin')
    assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/)
    assert.equal((await get('/api/staff/orders')).status,401)
    const login=await get('/api/staff/session','POST',{staffId:'owner',password})
    csrf=(await login.json()).csrfToken
    assert.ok(csrf)
    return get
  }
  return {browser,dir,app}
}
test('Owner sessions can be listed and revoked. Activity downloads are session-bound.',async t=>{
  const {browser}=await session(t)
  const a=await browser(),b=await browser()
  const {devices}=await (await a('/api/staff/devices')).json()
  assert.equal(devices.length,2)
  const {url}=await (await a('/api/staff/audit-link')).json()
  assert.equal((await b(url)).status,403)
  assert.ok((await (await a(url)).json()).events.length>=2)
  const other=devices.find(d=>!d.current)
  assert.ok((await a('/api/staff/devices/'+other.id,'DELETE')).ok)
  assert.equal((await b('/api/staff/devices')).status,401)
})
test('Encrypted documents survive a shutdown snapshot and restore with the same local key',async t=>{
  const {app,dir,browser}=await session(t)
  const a=await browser()
  const value='Fictional hours for backup check'
  await a('/api/staff/setup','POST',{pickupHours:value})
  await app.close()
  const file=join(dir,'backups',readdirSync(join(dir,'backups')).sort().at(-1))
  assert.equal(readFileSync(file).includes(Buffer.from(value)),false)
  const store=openStore(file,readFileSync(join(dir,'vault.key')))
  try{assert.equal(store.call('GET','/config',{},'demo',false).pickupHours,value)}finally{store.close()}
})
test('Small local read workload completes with stable responses',async t=>{
  const {browser}=await session(t)
  const a=await browser()
  const times=[]
  for(let i=0;i<10;i++)await Promise.all(Array.from({length:8},async()=>{
    const start=performance.now()
    assert.deepEqual(await (await a('/api/products')).json(),{products:[]})
    times.push(performance.now()-start)
  }))
  console.log('Local empty catalogue, 8 concurrent readers, 80 requests, p95 '+times.sort((x,y)=>x-y)[75].toFixed(1)+' ms')
})
