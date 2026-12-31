import { suggestProduct, suggestionsEnabled } from '../../src/infra/suggestions.mjs'
import { reportingEnabled, syncReports } from '../../src/infra/reports.mjs'
import { EventEmitter } from 'node:events'
import { createHandler } from '../../src/server/handler.mjs'
import { createRateLimiter } from '../../src/server/request.mjs'
import { composeStore } from '../../src/store/compose.mjs'
import { createSessions } from '../../src/infra/sessions.mjs'
import { createSettings } from '../../src/store/settings.mjs'
import { startGoogle, finishGoogle, googleEnabled, clearGoogleCookie } from '../../src/infra/google.mjs'
import { statusOf } from '../../src/domain/errors.mjs'
import { id } from '../../src/shared/ids.mjs'
import { credentials, sessionSigner } from '../../src/infra/vault.mjs'
import { database, previewDocs } from '../../src/infra/preview-state.mjs'
import { LIMITS } from '../../config/limits.mjs'

export const config = { path: '/api/*' }
const limiter = createRateLimiter()
const cache = {get:(_key,load)=>load(),clear(){}}
const unavailable = (message,status=503)=>Response.json({message},{status, headers:{'cache-control':'no-store'}})

function offline(request, path) {
  const reply = data => Response.json(data, {headers:{'cache-control':'no-store'}})
  if (request.method === 'GET') {
    if (path === '/api/config') {
      const { gstVerified, ...settings } = createSettings({get:()=>null}).settings()
      return reply({...settings, orderingEnabled:false, googleEnabled:false, signedIn:false})
    }
    if (path === '/api/products') return reply({products:[]})
    if (path === '/api/staff/session') return reply({authenticated:false, configured:false, googleEnabled:false})
  }
  if (path.startsWith('/api/staff/')) return unavailable('Sign in to the shop desk.',401)
  return unavailable('Online ordering is not available yet.')
}

export default async function shop(request,context) {
  return serve(request,{...process.env,URL:process.env.URL || context?.site?.url},fetch,context)
}

export async function serve(request,env,fetcher,context) {
  const url = new URL(request.url)
  if (url.protocol!=='https:' || !url.pathname.startsWith('/api/')) {
    return unavailable('Use the main shop address.',403)
  }
  if (env.SHOP_MODE !== 'connected' || url.origin !== env.URL) return offline(request,url.pathname)
  try {
    const db = database(env,fetcher)
    const googleCustomer = googleEnabled(env)
    const googleStaff = googleEnabled(env, 'staff')
    const auth = !googleCustomer && env.SHOP_ALLOW_PASSWORD === 'true'
      ? credentials(db.key, JSON.parse(env.SHOP_OWNER_HASH))
      : { sign: sessionSigner(db.key) }
    if (url.pathname === '/api/auth/google/start') {
      limiter('google', LIMITS.rate.loginMax)
      return startGoogle(request, env, db.key)
    }
    let login
    if (url.pathname === '/api/auth/google/callback') {
      try {
        login = await finishGoogle(request, env, db.key, fetcher)
      } catch {
        return new Response(null,{status:303,headers:{
          location:'/?signin=failed','cache-control':'no-store','referrer-policy':'no-referrer',
          'set-cookie':clearGoogleCookie,
        }})
      }
    }
    const chunks=[]
    let size=0
    for await (const bytes of request.body || []) {
      size+=bytes.length
      if(size>LIMITS.http.maxBodyBytes)return unavailable('Upload too large.',413)
      chunks.push(Buffer.from(bytes))
    }
    const {revision,state}=await db.read()
    const docs=previewDocs(state.entries)
    const devices=new Map(state.sessions)
    const customers=new Map(state.customers || [])
    const store=composeStore(docs)
    const sessions=createSessions({sessions:devices})
    // A first read can hydrate the blank catalogue without competing with another read.
    const snapshot=()=>({entries:docs.entries(),sessions:[...devices],customers:[...customers]})
    const before=JSON.stringify(snapshot())
    for (const [sid,c] of customers) if (c.expires <= Date.now() || !googleCustomer) customers.delete(sid)
    for (const [sid,device] of devices) {
      if (device.googleId ? (!googleStaff || device.googleId !== env.SHOP_OWNER_GOOGLE_ID) : !auth.verify) sessions.remove(sid)
    }
    if (login) {
      sessions.prune()
      const headers=new Headers({'cache-control':'no-store','referrer-policy':'no-referrer'})
      headers.append('set-cookie',clearGoogleCookie)
      const add=(name,value,path)=>headers.append('set-cookie',
        name+'='+value+'; HttpOnly; Secure; SameSite=Strict; Path='+path+'; Max-Age='+LIMITS.session.cookieSeconds)
      if (login.role === 'staff') {
        if (!googleStaff || login.userId !== env.SHOP_OWNER_GOOGLE_ID) return unavailable('Unable to sign in.',403)
        const {sid,device}=sessions.create(request.headers.get('user-agent'))
        device.googleId=login.userId
        store.audit('owner','Signed in with Google',device.id.slice(0,8))
        add('staffSid',sid,'/api/staff')
        headers.set('location','/admin')
      } else {
        const sid=id()
        customers.set(sid,{subject:'account:'+auth.sign('customer/'+login.userId),expires:Date.now()+LIMITS.session.ttlMs})
        add('customerSid',sid,'/api')
        headers.set('location','/#orders')
      }
      if (!await db.save(revision,snapshot())) return unavailable('Please sign in again.',409)
      return new Response(null,{status:303,headers})
    }
    const handler=createHandler({
      config:{tls:true,siteOrigin:env.URL,googleCustomer,googleStaff,customers,
        suggest:suggestionsEnabled(env) ? note=>suggestProduct(note,env,fetcher) : null}, store,
      sessions, cache, limiter, ...auth, log:entry=>console.log(JSON.stringify(entry)),
    })
    const req=Object.assign(chunks,{
      method:request.method,url:url.pathname+url.search,headers:{...Object.fromEntries(request.headers),host:url.host},
    })
    const headers=new Headers()
    let result
    const res=Object.assign(new EventEmitter(),{
      setHeader(k,v){
        headers.delete(k)
        for(const value of [v].flat())headers.append(k,value)
      },
      writeHead(status,extra){
        this.statusCode=status
        for(const [k,v] of Object.entries(extra||{}))this.setHeader(k,v)
      },
      end(body){
        result=new Response(body,{status:this.statusCode,headers})
        this.emit('close')
      },
    })
    await handler.handle(req,res)
    if(!result || result.status>=500)return unavailable('The shop is temporarily unavailable.')
    const next=snapshot()
    if (JSON.stringify(next) !== before) {
      if (!await db.save(revision,next)) return unavailable('Shop data changed. Refresh and check before continuing.',409)
      const reportRows = entries => JSON.stringify(entries.filter(([key])=>/^(order|variant)\//.test(key)))
      if (context?.waitUntil && reportingEnabled(env) && reportRows(state.entries)!==reportRows(next.entries)) {
        // A reporting outage must not cause a second checkout.
        try {
          context.waitUntil(syncReports(env,db,fetcher).catch(()=>console.warn('Private report sync deferred')))
        } catch { console.warn('Private report sync deferred') }
      }
    }
    return result
  } catch (error) {
    const status=statusOf(error)
    if(status<500) return unavailable('Unable to complete this request.',status)
    return unavailable('The shop is temporarily unavailable. Please retry.')
  }
}
