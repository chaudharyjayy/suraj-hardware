import { EventEmitter } from 'node:events'
import { createHandler } from '../../src/server/handler.mjs'
import { createRateLimiter } from '../../src/server/request.mjs'
import { composeStore } from '../../src/store/index.mjs'
import { createSessions } from '../../src/infra/sessions.mjs'
import { credentials } from '../../src/infra/vault.mjs'
import { database, previewDocs } from '../../src/infra/preview-state.mjs'
import { LIMITS } from '../../config/limits.mjs'

export const config = { path: '/api/*' }
const limiter = createRateLimiter()
const cache = {get:(_key,load)=>load(),clear(){}}
const unavailable = (message,status=503)=>Response.json({message},{status, headers:{'cache-control':'no-store'}})

export default async function shop(request) {
  return serve(request,process.env,fetch)
}

export async function serve(request,env,fetcher) {
  if (env.SHOP_MODE!=='connected') return unavailable('Practice mode only.',404)
  const url = new URL(request.url)
  if (url.protocol!=='https:' || url.origin!==env.URL || !url.pathname.startsWith('/api/')) {
    return unavailable('Use the main shop address.',403)
  }
  try {
    const db = database(env,fetcher)
    const auth = credentials(db.key,JSON.parse(env.SHOP_OWNER_HASH))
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
    const store=composeStore(docs)
    // A first read can hydrate the blank catalogue without competing with another read.
    const snapshot=()=>({entries:docs.entries(),sessions:[...devices]})
    const before=JSON.stringify(snapshot())
    const handler=createHandler({
      config:{tls:true,siteOrigin:env.URL}, store,
      sessions:createSessions({sessions:devices}), cache, limiter, ...auth, log:entry=>console.log(JSON.stringify(entry)),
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
    if(JSON.stringify(next)!==before && !await db.save(revision,next)){
      return unavailable('Shop data changed. Refresh and check before continuing.',409)
    }
    return result
  } catch {
    return unavailable('The shop is temporarily unavailable. Please retry.')
  }
}
