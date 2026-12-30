import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import assert from 'node:assert/strict'
const wd=process.cwd()
const {launch}=await import(wd+'/server.mjs')
const dir=mkdtempSync('/tmp/admin-smoke-')
const srv=await launch({port:0,dir,quiet:true})
const cookie={}
const fetchOriginal=fetch
globalThis.fetch=async(url,opts={})=>{
  const res=await fetchOriginal(srv.url+url,{...opts,headers:{...opts.headers,'origin':srv.url,cookie:Object.values(cookie).join('; ')}})
  for(const c of res.headers.getSetCookie())cookie[c.split('=')[0]]=c.split(';')[0]
  return res
}
const elements={}
class Element {
  constructor(){this.value='';this.elements={category:{},fulfilment:{},fitting:{},checked:{}}}
  querySelector(q){return elements[q]??=new Element()}
  scrollIntoView(){console.error(this.textContent)} addEventListener(){}
  dispatchEvent(){}
  close(){this.open=false}
  showModal(){this.open=true}
}
globalThis.document=globalThis.window=new Element()
globalThis.location={hash:'#orders'}
globalThis.sessionStorage={getItem(){return null}}
globalThis.CustomEvent=class {}
try{
  // The browser loads ES modules from /js/. This harness copies them beside the
  // temporary entry module so Node can run the same code against a real server.
  const source=wd+'/public/js/'
  const rewrite=text=>text.replace(/from '\.\/([\w-]+)\.js'/g,"from './$1.mjs'")
  for(const name of ['common','google','state','ui','order-actions','order-view','product-form','image']){
    writeFileSync(dir+'/'+name+'.mjs',rewrite(readFileSync(source+name+'.js','utf8')))
  }
  let js=rewrite(readFileSync(source+'admin.js','utf8'))
    .replace("api('/staff/session').then", "await Promise.resolve().then(() => api('/staff/session')).then")
  const extra='\n export {desk,api,login,editor,saveProduct,showStock,showSetup,showMessages,showOrders,orderAction,applyAction,stockChange,zone,records,sheet,render}; export function sign(){staff=true}; export function setPhoto(x){photo=x}'
  writeFileSync(dir+'/admin.mjs',js+extra)
  const m=await import(dir+'/admin.mjs')
  assert.match(m.desk.innerHTML,/Sign in/)
  await m.api('/staff/session','POST',{staffId:'owner',password:readFileSync(dir+'/staff.txt','utf8').split('\n')[1].split('  ')[1]})
  m.sign()
  await m.render()
  assert.match(m.desk.innerHTML,/No orders yet/)
  location.hash='#stock'
  await m.render()
  m.editor('')
  assert.match(m.sheet.innerHTML,/Plumbing fitting/)
  await m.saveProduct({},null)
  await m.render()
  assert.equal(m.records.length,2)
  assert.ok(m.records.some(r=>r.data.name==='Asian Paints Water Thinnable Primer'))
  assert.match(elements['#results'].innerHTML,/Untitled draft/)
  m.setPhoto('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
  await m.saveProduct({name:'Test only',category:'plumbing',count:'5',price:'1.25',pack:'Test',unit:'Test',specification:'Test',checked:true,fulfilment:'local',approval:'Test',dry:true},m.records[0])
  await m.render()
  assert.match(elements['#results'].innerHTML,/Adjust stock/)
  m.stockChange(0,true)
  assert.match(m.sheet.innerHTML,/Adjust stock/)
  const sku=m.records[0].sku
  location.hash='#setup'
  await m.render()
  assert.match(m.desk.innerHTML,/Local delivery/)
  m.zone('')
  await m.api('/staff/zones','POST',{pin:'411047',city:'Test',locality:'Test',fee:12,reference:'Test'})
  const q=await m.api('/quote','POST',{method:'delivery',pin:'411047',destination:{addressLine:'Demo only',city:'Test',locality:'Test'},lines:[{sku,qty:1}]})
  const o=await m.api('/orders','POST',{quoteId:q.quote.id,summaryRevision:q.summaryRevision,contact:{name:'Tester',phone:'9000000000'}})
  const path='/orders/'+o.id
  const payment=await m.api(path+'/payment','POST',{})
  await m.api(path+'/simulate','POST',{paymentId:payment.paymentId,success:true})
  location.hash='#orders'
  await m.render()
  for(const a of ['VERIFY_STOCK','PACK','REQUEST_PORTER','CONFIRM_PORTER','RIDER_CANCELLED','SAVE_BOOKING','PARCEL_COLLECTED','ARRIVED','DELIVERY_FAILED','REQUEST_RETURN','RETURN_TO_SHOP','REQUEST_REFUND']){
    assert.ok(elements['#results'].innerHTML.includes('action-'+a),a)
    m.orderAction(0,a)
    await m.applyAction(m.records[0],a,{confirmed:'on',bookingRef:'TEST-1',tracking:'',damaged0:'0',evidence:'Test'})
    await m.render()
  }
  assert.match(elements['#results'].innerHTML,/Refunded/)
  await m.api('/enquiries','POST',{subject:'Subject',text:'Question'})
  location.hash='#messages'
  await m.render()
  assert.match(elements['#threads'].innerHTML,/Question/)
  console.log('Admin templates + API smoke passed.')
}finally{await srv.close();rmSync(dir,{recursive:true})}
