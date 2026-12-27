import {createServer as http} from 'node:http'
import {createServer as https} from 'node:https'
import {readFileSync,readdirSync,existsSync,renameSync,unlinkSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {brotliCompressSync} from 'node:zlib'
import {openStore,hash,id,requireThat as ok} from './store.mjs'
import {vault} from './vault.mjs'
import {createCache} from './cache.mjs'
const here=fileURLToPath(new URL('.',import.meta.url))
const staticFiles=new Map()
for(const f of readdirSync(join(here,'public'))){
  const type={css:'text/css',js:'text/javascript',html:'text/html',svg:'image/svg+xml'}[f.split('.').pop()]
  if(!type) continue
  const file=readFileSync(join(here,'public',f))
  staticFiles.set('/'+f,{file,br:brotliCompressSync(file),type,etag:'"'+hash(file)+'"'})
}
function cookies(req){
  return Object.fromEntries((req.headers.cookie||'').split(';').map(s=>s.trim().split('=')))
}
async function bodyOf(req){
  ok(req.headers['content-type']?.split(';')[0]==='application/json','Send JSON.',415)
  const chunks=[]
  let n=0
  for await (const chunk of req){
    n+=chunk.length
    ok(n<=1450000,'Upload too large.',413)
    chunks.push(chunk)
  }
  let val
  try{val=JSON.parse(Buffer.concat(chunks).toString()||'{}')}catch{ok(false,'Invalid JSON.')}
  ok(val&&typeof val==='object'&&!Array.isArray(val))
  return val
}
function limiter(){
  const map=new Map()
  return (key,max,period=60000)=>{
    const now=Date.now()
    const rec=map.get(key)
    if(!rec||rec.until<=now){
      if(map.size>=2000)for(const [k,r] of map)if(r.until<=now)map.delete(k)
      ok(map.size<2000,'Busy. Please retry later.',503)
      map.set(key,{count:1,until:now+period})
    }else ok(++rec.count<=max,'Please wait a minute, then try again.',429)
  }
}
export async function launch({port=3016,dir=join(here,'.local'),quiet=false,tls=false}={}){
  const {verify,sign,key}=await vault(dir)
  const cache=createCache()
  const store=openStore(join(dir,'shop.sqlite'),key,()=>cache.clear())
  const sessions=new Map(),limit=limiter(),latencies=[]
  let active=0,checking=0,backing,stopping=false
  const log=data=>{if(!quiet)console.log(JSON.stringify({at:new Date().toISOString(),...data}))}
  function prune(){for(const [token,d] of sessions)if(d.expires<=Date.now())sessions.delete(token)}
  const backups=join(dir,'backups')
  mkdirSync(backups,{recursive:true,mode:0o700})
  async function snapshot(){
    if(backing)return backing
    const when=Date.now(),dest=join(backups,when+'.sqlite')
    backing=(async()=>{
      try{
        await store.backupTo(dest+'.partial')
        renameSync(dest+'.partial',dest)
        for(const f of readdirSync(backups).filter(f=>/^\d+\.sqlite$/.test(f)).sort().slice(0,-7))unlinkSync(join(backups,f))
        log({event:'backup',ok:true})
      }catch{log({event:'backup',ok:false})}
      finally{backing=null}
    })()
    return backing
  }
  const interval=setInterval(()=>{prune();if(store.expire())cache.clear()},30000)
  const daily=setInterval(snapshot,86400000)
  if(!readdirSync(backups).some(f=>parseInt(f)>Date.now()-86400000&&f.endsWith('.sqlite')))await snapshot()
  const handler=async(req,res)=>{
    const start=performance.now(),trace=id(),method=req.method,write=method!=='GET'
    res.setHeader('X-Request-ID',trace)
    res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Permissions-Policy','geolocation=(), camera=(), microphone=()')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    const json=(v,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(v))}
    let route='other'
    active++
    res.on('close',()=>{
      active--
      const ms=Math.round((performance.now()-start)*10)/10
      if(latencies.length>=500)latencies.shift()
      latencies.push(ms)
      log({trace,route,method,status:res.statusCode,ms})
    })
    try{
      ok(!stopping&&active<=48,'Shop busy. Please try later.',503)
      const host=req.headers.host
      ok(['127.0.0.1:'+port,'localhost:'+port].includes(host),'Local preview only.',403)
      const origin=(tls?'https://':'http://')+host
      const url=new URL(req.url,origin)
      ok(url.origin===origin,'Local preview only.',403)
      const pathname=url.pathname,jar=cookies(req),out=[]
      const cookie=(name,value,path,seconds)=>{
        out.push(name+'='+value+'; HttpOnly; SameSite=Strict; Path='+path+'; Max-Age='+seconds+(tls?'; Secure':''))
        res.setHeader('Set-Cookie',out)
      }
      const [token,sig]=(jar.guest||'').split('.')
      const valid=!!(token&&sig&&sig===sign(token))
      const guest=valid?token:id()
      if(!valid)cookie('guest',guest+'.'+sign(guest),'/',604800)
      if(!pathname.startsWith('/api/')){
        route='static'
        ok(!write,'Read only.',405)
        const asset=staticFiles.get(({'/':'/index.html','/admin':'/admin.html','/admin/':'/admin.html'})[pathname]||pathname)
        if(pathname==='/favicon.ico'){res.writeHead(204);return res.end()}
        ok(asset,'Page unavailable.',404)
        const br=/\bbr\b/.test(req.headers['accept-encoding']||'')
        res.setHeader('Cache-Control','private, no-cache')
        res.setHeader('Vary','Accept-Encoding')
        res.setHeader('ETag',asset.etag)
        if(req.headers['if-none-match']===asset.etag){res.writeHead(304);return res.end()}
        res.setHeader('Content-Type',asset.type+'; charset=utf-8')
        if(br)res.setHeader('Content-Encoding','br')
        return res.end(br?asset.br:asset.file)
      }
      const path=pathname.slice(4),staff=path.startsWith('/staff/')
      route=staff?'staff':'shop'
      limit('local',1500)
      limit(guest,360)
      if(write){
        ok(valid&&req.headers.origin===origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin'),'Refresh this page and try again.',403)
        limit(guest+':writes',90)
      }
      prune()
      const sid=jar.staffSid
      const session=sessions.get(sid)
      if(path==='/staff/session'){
        route='session'
        if(!write)return json({authenticated:!!session,csrfToken:session?.csrf})
        if(method==='POST'){
          limit('login',10)
          ok(checking<2,'Please try again shortly.',429)
          const b=await bodyOf(req)
          let verified
          checking++
          try{verified=await verify(b.staffId,b.password)}finally{checking--}
          if(!verified)store.audit('unknown','Login failed')
          ok(verified,'Unable to sign in. Check your details.',401)
          sessions.delete(sid)
          const s=id(),device={id:id(),agent:(req.headers['user-agent']||'Browser').slice(0,200),csrf:id(),expires:Date.now()+28800000,at:new Date().toISOString()}
          sessions.set(s,device);cookie('staffSid',s,'/api/staff',28800)
          store.audit('owner','Signed in',device.id.slice(0,8))
          return json({authenticated:true,csrfToken:device.csrf})
        }
      }
      const actor=staff?'owner '+session?.id.slice(0,8):'guest '+hash(guest).slice(0,8)
      if(staff){
        ok(session,'Sign in to the shop desk.',401)
        if(write)ok(req.headers['x-csrf-token']===session.csrf,'Refresh the staff page.',403)
        if(method==='DELETE'&&path==='/staff/session'){
          store.audit(actor,'Signed out')
          sessions.delete(sid);cookie('staffSid','','/api/staff',0)
          return json({authenticated:false})
        }
        if(path==='/staff/audit-link'&&!write){
          const until=Date.now()+60000
          const tag=sign('audit/'+session.id+'/'+until)
          return json({url:'/api/staff/audit-download?until='+until+'&tag='+tag})
        }
        if(path==='/staff/audit-download'&&!write){
          const until=Number(url.searchParams.get('until'))
          ok(until>Date.now()&&url.searchParams.get('tag')===sign('audit/'+session.id+'/'+until),'Download expired.',403)
          res.setHeader('Content-Disposition','attachment; filename="shop-activity.json"')
          const report=store.call('GET','/staff/audit',{},guest,true)
          store.audit(actor,'Downloaded recent activity')
          return json(report)
        }
        if(path==='/staff/devices'&&!write){
          return json({devices:[...sessions.values()].map(({id,agent,at})=>({id,agent,at,current:id===session.id})),p95:latencies.slice().sort((a,b)=>a-b)[Math.max(0,Math.ceil(latencies.length*.95)-1)]})
        }
        if(method==='DELETE'&&path.startsWith('/staff/devices/')){
          const target=path.split('/').at(-1)
          for(const [k,d] of sessions)if(d.id===target&&d!==session){
            sessions.delete(k);store.audit(actor,'Revoked device',d.id.slice(0,8));return json({ok:true})
          }
          ok(false,'Device unavailable.',404)
        }
      }
      const b=write?await bodyOf(req):{}
      const replay=write?req.headers['idempotency-key']:null
      if(write)ok(typeof replay==='string'&&/^[\w-]{12,96}$/.test(replay),'Missing request reference.')
      const run=()=>store.call(method,path,b,guest,staff,replay,actor)
      const result=!write&&path==='/products'?await cache.get('catalog',async()=>run()):run()
      if(write&&path!=='/quote')cache.clear()
      if(!write&&path.startsWith('/photo/')){
        const [meta,base64]=result.split(',')
        res.setHeader('Content-Type',meta.slice(5).split(';')[0])
        res.setHeader('Cache-Control','private, max-age=120')
        return res.end(Buffer.from(base64,'base64'))
      }
      return json(result)
    }catch(err){
      const status=Number.isInteger(err.code)&&err.code>=400&&err.code<600?err.code:500
      if(status===429)res.setHeader('Retry-After','60')
      if(status===500)log({trace,event:'internal_error',type:err.name})
      if(!res.headersSent)json({message:status===500?'We could not complete this action. Try again.':err.message},status)
    }
  }
  const server=tls?https({key:readFileSync(join(dir,'localhost.key')),cert:readFileSync(join(dir,'localhost.crt')),minVersion:'TLSv1.2'},handler):http(handler)
  server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=4000;server.maxConnections=96
  server.setTimeout(20000,s=>s.destroy())
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
  port=server.address().port
  const url=(tls?'https':'http')+'://127.0.0.1:'+port
  log({event:'private-preview',url,admin:url+'/admin'})
  return {url,close:async()=>{
    if(stopping)return
    stopping=true;clearInterval(interval);clearInterval(daily)
    await new Promise(done=>server.close(done))
    await snapshot();cache.close();store.close()
  }}
}
if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  process.umask(0o077)
  const app=await launch({port:Number(process.env.PORT||3016),tls:process.env.LOCAL_TLS==='1'})
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close())
}
