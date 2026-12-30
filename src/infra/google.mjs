import { createHash, randomBytes } from 'node:crypto'
import { parseCookies } from '../server/request.mjs'
import { requireThat } from '../domain/errors.mjs'
import { codec } from './vault.mjs'

const cookie = '__Host-shopLogin'
const attributes = '; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='
export const clearGoogleCookie = cookie + '=' + attributes + '0'
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export function googleEnabled(env,role='customer') {
  return env.SHOP_GOOGLE_ENABLED === 'true' && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL) &&
    Boolean(env.SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')) &&
    (role === 'customer' || (role === 'staff' && uuid.test(env.SHOP_OWNER_GOOGLE_ID)))
}

export function startGoogle(request,env,key) {
  const role = new URL(request.url).searchParams.get('role')
  requireThat(request.method==='POST' && request.headers.get('origin')===env.URL &&
    request.headers.get('content-type')==='application/json' && googleEnabled(env,role),'Sign-in unavailable.',403)
  const verifier=randomBytes(48).toString('base64url')
  const pending=codec(key).seal('google-login:'+env.URL,{role,verifier,expires:Date.now()+600000})
  const url=new URL('/auth/v1/authorize',env.SUPABASE_URL)
  url.search=new URLSearchParams({
    provider:'google', redirect_to:env.URL+'/api/auth/google/callback',
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method:'s256', prompt:'select_account',
  })
  return Response.json({url:url.href},{headers:{
    'set-cookie':cookie+'='+encodeURIComponent(pending)+attributes+'600','cache-control':'no-store',
  }})
}

export async function finishGoogle(request,env,key,fetcher) {
  const pending=parseCookies(request.headers.get('cookie'))[cookie]
  const params=new URL(request.url).searchParams
  const code=params.get('code')
  requireThat(request.method==='GET' && pending && !params.has('error') && code && code.length<=1024,'Sign-in failed.',403)
  const {role,verifier,expires}=codec(key).open('google-login:'+env.URL,decodeURIComponent(pending))
  requireThat(expires>Date.now() && googleEnabled(env,role),'Sign-in expired.',403)
  const res=await fetcher(env.SUPABASE_URL+'/auth/v1/token?grant_type=pkce',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
    headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'content-type':'application/json'},
    body:JSON.stringify({auth_code:code,code_verifier:verifier}),
  })
  requireThat(res.ok,'Sign-in failed.',403)
  // The response comes directly from this project's token endpoint over HTTPS.
  // Never accept browser-supplied claims or grant staff access by email or display name.
  const {user}=await res.json()
  const identity=user?.identities?.find(i=>i.provider==='google' && i.user_id===user.id)
  requireThat(uuid.test(user?.id) && user.email_confirmed_at && identity?.identity_data?.email_verified===true &&
    (role==='customer'||user.id===env.SHOP_OWNER_GOOGLE_ID),'Sign-in failed.',403)
  return {role,userId:user.id}
}
