import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { serve } from '../netlify/functions/shop.mjs'

test('Google OAuth binds browser, role and identity with separate staff and shopper sessions',async()=>{
  const origin='https://test.example'
  const owner=randomUUID(), buyer=randomUUID()
  const env={URL:origin,SHOP_MODE:'connected',SHOP_GOOGLE_ENABLED:'true',SHOP_OWNER_GOOGLE_ID:owner,
    SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
    SUPABASE_SECRET_KEY:'sb_secret_fixture',SHOP_VAULT_KEY:randomBytes(32).toString('hex')}
  let db={revision:0}, user=buyer, challenge, verified=true
  async function mock(url,opts) {
    if(url.includes('/auth/v1/token')){
      const data=JSON.parse(opts.body)
      assert.equal(data.auth_code,'test-code')
      assert.equal(createHash('sha256').update(data.code_verifier).digest('base64url'),challenge)
      assert.equal(opts.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY)
      return Response.json({user:{id:user,email_confirmed_at:'confirmed',
        identities:[{provider:'google',user_id:user,identity_data:{email_verified:verified}}]}})
    }
    if(opts.method==='GET')return Response.json([db])
    db=JSON.parse(opts.body)
    return Response.json([{revision:db.revision}])
  }
  function browser(){
    const jar=new Map()
    async function request(path,body,from=origin){
      const res=await serve(new Request(origin+'/api'+path,{method:body?'POST':'GET',
        headers:{origin:from,cookie:[...jar.values()].join('; '),'content-type':'application/json','idempotency-key':randomUUID()},
        body:JSON.stringify(body)}),env,mock)
      for(const value of res.headers.getSetCookie()) {
        const name=value.split('=')[0]
        if(value.includes('Max-Age=0'))jar.delete(name)
        else jar.set(name,value.split(';')[0])
      }
      return res
    }
    async function login(role) {
      const response=await request('/auth/google/start?role='+role,{})
      assert.match(response.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/)
      const target=new URL((await response.json()).url)
      assert.equal(target.searchParams.get('provider'),'google')
      assert.equal(target.searchParams.get('redirect_to'),origin+'/api/auth/google/callback')
      challenge=target.searchParams.get('code_challenge')
      return (await request('/auth/google/callback?code=test-code')).headers.get('location')
    }
    return {request,login}
  }
  const a=browser(), b=browser()
  assert.equal((await a.request('/auth/google/start?role=staff',{},'https://outside.example')).status,403)
  assert.equal(await a.login('staff'),'/?signin=failed')
  assert.equal((await a.request('/staff/orders')).status,401)
  verified=false
  assert.equal(await a.login('customer'),'/?signin=failed')
  verified=true
  assert.equal(await a.login('customer'),'/#orders')
  assert.equal((await (await a.request('/config')).json()).signedIn,true)
  assert.equal((await a.request('/staff/session',{})).status,403)
  assert.equal((await a.request('/enquiries',{subject:'Size',text:'A test question'})).status,200)
  assert.equal((await (await b.request('/enquiries')).json()).enquiries.length,0)
  assert.equal(await b.login('customer'),'/#orders')
  assert.equal((await (await b.request('/enquiries')).json()).enquiries.length,1)
  assert.equal((await a.request('/auth/logout',{})).status,200)
  assert.equal((await (await a.request('/config')).json()).signedIn,false)
  assert.equal((await (await a.request('/enquiries')).json()).enquiries.length,0)
  user=owner
  assert.equal(await a.login('staff'),'/admin')
  assert.equal((await a.request('/staff/orders')).status,200)
  assert.equal((await b.request('/staff/orders')).status,401)
  env.SHOP_OWNER_GOOGLE_ID=randomUUID()
  assert.equal((await a.request('/staff/orders')).status,401)
})
