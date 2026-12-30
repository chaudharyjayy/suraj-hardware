import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vault } from '../src/infra/vault.mjs'
import { serve } from '../netlify/functions/shop.mjs'

const origin = 'https://preview.example'
test('Unconfigured deployments show the shop with ordering and staff access closed', async () => {
  const request = new Request(origin+'/api/products')
  const offline = () => assert.fail('Should not call a database')
  assert.deepEqual(await (await serve(request, {}, offline)).json(),{products:[]})
  const read=async path=>serve(new Request(origin+'/api/'+path),{},offline)
  assert.equal((await (await read('config')).json()).orderingEnabled,false)
  assert.equal((await (await read('staff/session')).json()).configured,false)
  assert.equal((await read('staff/orders')).status,401)
  assert.equal((await serve(new Request(origin+'/api/orders',{method:'POST'}),{},offline)).status,503)
  const preview=await serve(new Request(origin+'/api/config'),{SHOP_MODE:'connected',URL:'https://other.example'},offline)
  assert.equal((await preview.json()).orderingEnabled,false)
  assert.equal((await serve(request, {SHOP_MODE:'connected',URL:origin}, offline)).status,503)
})

test('Netlify adapter retains the owner session, checkout and booking across calls and rejects competing writes', async t => {
  const dir=mkdtempSync(join(tmpdir(),'suraj-function-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  await vault(dir)
  const password=readFileSync(join(dir,'staff.txt'),'utf8').match(/Password\s+(\S+)/)[1]
  const env={
    SHOP_MODE:'connected',SHOP_ALLOW_PASSWORD:'true',URL:origin,SHOP_VAULT_KEY:randomBytes(32).toString('hex'),
    SHOP_OWNER_HASH:readFileSync(join(dir,'owner.json'),'utf8'),
    SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture',
  }
  let db={revision:0,payload:null}
  const fake=async (url,opts)=>{
    assert.equal(opts.headers.apikey,env.SUPABASE_SECRET_KEY)
    assert.equal(new URL(url).pathname,'/rest/v1/suraj_preview')
    if(opts.method==='GET')return Response.json([db])
    assert.equal(opts.method,'PATCH')
    if(new URL(url).searchParams.get('revision')!=='eq.'+db.revision)return Response.json([])
    db=JSON.parse(opts.body)
    return Response.json([{revision:db.revision}])
  }
  function browser(){
    const jar=new Map()
    let csrf
    return async (path,body,status=200)=>{
      const method=body?'POST':'GET'
      const headers={origin,'content-type':'application/json','idempotency-key':randomUUID(),
        cookie:[...jar.values()].join('; '),'x-csrf-token':csrf||''}
      const res=await serve(new Request(origin+'/api'+path,{method,headers,body:JSON.stringify(body)}),env,fake)
      for(const value of res.headers.getSetCookie()){
        assert.match(value,/HttpOnly; SameSite=Strict;.*Secure/)
        jar.set(value.split('=')[0],value.split(';')[0])
      }
      const data=await res.json()
      if(status===null)return res.status
      assert.equal(res.status,status,path+' '+(data.message||''))
      if(data.csrfToken)csrf=data.csrfToken
      return data
    }
  }
  const staff=browser(),customer=browser()
  await Promise.all([staff('/staff/session'),customer('/config')])
  await staff('/staff/session',{staffId:'owner',password})
  const {drafts}=await staff('/staff/variants')
  assert.equal(drafts[0].data.price,null)
  assert.deepEqual((await customer('/products')).products,[])
  const {sku}=await staff('/staff/products',{revision:0,category:'electrical',name:'Test accessory',count:1,
    unit:'piece',pack:'1',price:120,specification:'Test rating',checked:true,fulfilment:'local',dry:true,approval:'test',
    photo:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='})
  const zone={pin:'111111',city:'Sample',locality:'Test',reference:'test',fee:30}
  await staff('/staff/zones',zone)
  const result=await customer('/quote',{method:'delivery',lines:[{sku,qty:1}],pin:zone.pin,destination:{...zone,addressLine:'Test road'}})
  assert.equal(result.totalPaise,150)
  const order=await customer('/orders',{quoteId:result.quote.id,summaryRevision:result.summaryRevision,contact:{name:'Test',phone:'9000000000'}})
  const path='/orders/'+order.id
  const payment=await customer(path+'/payment',{})
  await customer(path+'/simulate',{...payment,success:true})
  let current=await staff('/staff'+path)
  for(const action of ['VERIFY_STOCK','PACK','REQUEST_PORTER','CONFIRM_PORTER']){
    current=await staff('/staff'+path+'/actions',{expectedVersion:current.version,action,payload:{confirmed:true}})
  }
  assert.equal((await customer(path)).status,'rider_booked')
  assert.equal((await customer('/products')).products[0].purchasable,false)
  const competing=await Promise.all(['One','Two'].map(subject=>customer('/enquiries',{subject,text:'Test message'},null)))
  assert.deepEqual(competing.sort(),[200,409])
  assert.equal((await staff('/staff/enquiries')).enquiries.length,1)
  assert.doesNotMatch(db.payload,/9000000000|Test road|Asian Paints/)
})
