import {changesOpenVariant,reconcileReturn} from './src/domain/inventory.mjs'
import {codec} from './vault.mjs'
import {DatabaseSync,backup} from 'node:sqlite'
import {randomBytes,createHash} from 'node:crypto'
import {transition,actions} from './dispatch.mjs'
export const id=()=>randomBytes(16).toString('hex')
export const hash=x=>createHash('sha256').update(x).digest('hex')
export function requireThat(ok,message='Please check the details.',code=400){
  if(!ok) throw Object.assign(new Error(message),{code})
}
const ok=requireThat
const str=(x,max=240,required=false)=>{
  ok(x==null||typeof x==='string','Use text for this field.')
  const v=(x??'').trim()
  ok(v.length<=max&&(!required||v.length),'Please enter the required details within '+max+' characters.')
  return v
}
const num=(v,min=0,max=100000000)=>{
  ok(Number.isSafeInteger(v)&&v>=min&&v<=max,'Check the quantity or amount.')
  return v
}
const pinCode=v=>{ok(typeof v==='string'&&/^[1-9]\d{5}$/.test(v),'Enter a six-digit PIN.');return v}
const time=()=>new Date().toISOString()
const norm=x=>x.trim().replace(/\s+/g,' ').toLowerCase()
const fields=['pickupAddress','pickupHours','shopContact','whatsappNumber','policyDelivery','policyReturns','policyPrivacy']
const defaults={...Object.fromEntries(fields.map(k=>[k,''])),pickupAddress:'DY Patil College Road, Pune 411047',gstVerified:false,demo:true}
function product(b){
  const d={}
  for (const k of ['name','category','specification','diameter','thread','pack','unit','fulfilment','approval']) d[k]=str(b[k])
  d.photo=str(b.photo,1400000)
  if(d.photo)ok(/^data:image\/(png|jpeg|webp);base64,[\w+/]+=*$/.test(d.photo)&&Buffer.byteLength(d.photo.split(',')[1],'base64')<=1048576,'Choose a PNG, JPEG or WebP under 1 MB.')
  if(d.photo){
    const bytes=Buffer.from(d.photo.split(',')[1],'base64')
    const mime=d.photo.split(';')[0]
    const prefix=bytes.subarray(0,12).toString('hex')
    ok((mime==='data:image/png'&&prefix.startsWith('89504e470d0a1a0a'))||
       (mime==='data:image/jpeg'&&prefix.startsWith('ffd8ff'))||
       (mime==='data:image/webp'&&prefix.startsWith('52494646')&&prefix.endsWith('57454250')),'The image signature does not match its format.')
  }
  for(const k of ['fitting','dry','checked']) d[k]=b[k]===true
  for(const k of ['price','count']) d[k]=b[k]==null||b[k]===''?null:num(b[k],0,k==='count'?100000:100000000)
  const gaps=['name','category','specification','pack','unit','photo','fulfilment'].filter(k=>!d[k])
  if(d.category)ok(['paint','plumbing','electrical'].includes(d.category),'Choose a department.')
  if(d.fulfilment)ok(['local','pickup'].includes(d.fulfilment),'Choose pickup or local delivery.')
  if(d.fitting)for(const k of ['diameter','thread']) if(!d[k]) gaps.push(k)
  if(!d.price)gaps.push('price')
  if(d.count===null)gaps.push('stock count')
  if(!d.checked)gaps.push('owner verification')
  if(d.fulfilment==='local'){
    if(!d.approval)gaps.push('courier approval')
    if(!d.dry||/\b(thinners?|adhesives?|liquid|emulsion|enamel|distemper|primer|solvents?)\b/i.test(d.name)
      ||(d.category==='paint'&&!/\b(brush(es)?|rollers?|tray(s)?|tapes?|sandpaper|scrapers?)\b/i.test(d.name)))
      gaps.push('pickup only for liquids or unverified paint items')
  }
  return {data:d,gaps}
}
export function openStore(file,key=randomBytes(32),changed=()=>{}) {
  const {seal,open}=codec(key)
  const db=new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS docs(kind TEXT, key TEXT, value TEXT NOT NULL, PRIMARY KEY(kind,key))')
  const version=db.prepare('PRAGMA user_version').get().user_version
  if(version>1)throw Error('Database version too new')
  if(!version)db.exec('PRAGMA user_version=1')
  const read=db.prepare('SELECT value FROM docs WHERE kind=? AND key=?')
  const list=db.prepare('SELECT key,value FROM docs WHERE kind=? ORDER BY rowid DESC')
  const write=db.prepare('INSERT INTO docs VALUES(?,?,?) ON CONFLICT(kind,key) DO UPDATE SET value=excluded.value')
  const get=(k,key)=>((r)=>r?open(k+'/'+key,r.value):null)(read.get(k,key))
  const all=k=>list.all(k).map(r=>open(k+'/'+r.key,r.value))
  const put=(k,key,v)=>{write.run(k,key,seal(k+'/'+key,v));return v}
  function tx(fn){
    db.exec('BEGIN IMMEDIATE')
    try {const v=fn(); db.exec('COMMIT');return v}
    catch(error){db.exec('ROLLBACK');throw error}
  }
  function find(kind,key){
    const row=get(kind,key)
    ok(row,'Record not found.',404)
    return row
  }
  const orders=()=>all('order')
  const settings=()=>get('config','shop')??defaults
  let held
  function stock(v){
    if(!held){
      held=new Map()
      for(const o of orders())if(o.status==='new')for(const l of o.lines)held.set(l.sku,(held.get(l.sku)||0)+l.qty)
    }
    const reserved=held.get(v.sku)||0
    return {...v,reserved,available:v.data.count===null?null:v.data.count-reserved}
  }
  const listed=v=>!v.paused&&!v.gaps.length
  function publicProduct(v){
    const {count,checked,approval,dry,...visible}=v.data
    const can=stock(v).available>0
    return {...visible,photo:'/api/photo/'+v.sku+'?v='+v.revision,sku:v.sku,stockStatus:can?'in_stock':'out',purchasable:can}
  }
  function catalog(method,path,b,key){
    if(method==='GET'&&path.startsWith('/photo/')){
      const v=find('variant',key)
      ok(listed(v),'Photo unavailable.',404)
      return v.data.photo
    }
    if(method==='GET'&&path==='/products')return {products:all('variant').filter(listed).map(publicProduct)}
    if(method==='GET'&&path==='/staff/variants'){
      const vs=all('variant').map(stock)
      return {variants:vs.filter(v=>!v.gaps.length),drafts:vs.filter(v=>v.gaps.length)}
    }
    if(method==='POST'&&path==='/staff/products'){
      const old=b.sku?find('variant',str(b.sku)):null
      ok((old?.revision??0)===b.revision,'Reload the stock list and try again.',409)
      if(old)ok(!stock(old).reserved,'Wait for the open checkout to finish before editing this item.',409)
      const next=product(b)
      if(old)ok(!changesOpenVariant(old,next.data,orders()),
        'A paid order still needs this exact variant. Create a separate listing for a different size, thread or pack.',409)
      const sku=old?.sku??('SH-'+id().slice(0,8).toUpperCase())
      return stock(put('variant',sku,{sku,revision:b.revision+1,paused:old?.paused??false,...next}))
    }
    if(method==='PATCH'&&/^\/staff\/variants\/[^/]+$/.test(path)){
      const v=find('variant',key)
      ok(!v.gaps.length&&v.revision===b.expectedRevision,'Stock has changed. Reload before editing.',409)
      const reason=str(b.reason,500,true)
      if(b.action==='SET_COUNT'){
        v.data.count=num(b.value,stock(v).reserved,100000)
      } else {
        ok(['PAUSE_SALES','RESUME_SALES'].includes(b.action))
        v.paused=b.action==='PAUSE_SALES'
      }
      v.revision++
      put('stockLog',id(),{at:time(),reason,sku:key,action:b.action,count:v.data.count})
      return stock(put('variant',key,v))
    }
  }
  function setup(method,path,b,key){
    if(method==='GET'&&path==='/config'){
      const {gstVerified,...c}=settings();return c
    }
    if(method==='GET'&&path==='/staff/setup')return {settings:settings(),zones:all('zone')}
    if(method==='POST'&&path==='/staff/setup'){
      const c=settings()
      for(const k of fields)if(k in b)c[k]=str(b[k],k.startsWith('policy')?4000:300)
      if(c.whatsappNumber)ok(/^\+?\d{10,15}$/.test(c.whatsappNumber),'Enter WhatsApp digits with country code.')
      if('gstVerified' in b)c.gstVerified=b.gstVerified===true
      return put('config','shop',c)
    }
    if(method==='POST'&&path==='/staff/zones'){
      const pin=pinCode(b.pin)
      return put('zone',pin,{pin,city:str(b.city,120,true),locality:str(b.locality,120,true),fee:num(b.fee,1),reference:str(b.reference,240,true)})
    }
    if(method==='DELETE'&&/^\/staff\/zones\/[^/]+$/.test(path)){
      db.prepare("DELETE FROM docs WHERE kind='zone' AND key=?").run(pinCode(key));return {ok:true}
    }
  }
  function compute(b){
    const method=b.method
    ok(['pickup','delivery'].includes(method))
    ok(Array.isArray(b.lines)&&b.lines.length>0&&b.lines.length<=50,'Add an item first.')
    const seen=new Set(),reasons=[]
    const lines=b.lines.map(row=>{
      const sku=str(row?.sku,60,true),qty=num(row.qty,1,999)
      ok(!seen.has(sku),'Please combine repeated items.');seen.add(sku)
      const v=find('variant',sku),d=v.data
      ok(listed(v)&&stock(v).available>=qty,'An item is no longer available in this quantity. Review your basket.',409)
      if(method==='delivery'&&d.fulfilment!=='local')reasons.push({sku,message:d.name+' is pickup only. Collect everything or remove this item for delivery.'})
      return {sku,qty,fulfilment:d.fulfilment,name:d.name,price:d.price,specs:[d.specification,d.diameter,d.thread,d.pack,d.unit].filter(Boolean).join(' · '),revision:v.revision}
    })
    const subtotalPaise=lines.reduce((sum,l)=>sum+l.price*l.qty,0)
    const pickupAddress=settings().pickupAddress
    ok(pickupAddress,'The shop needs to confirm its pickup address before checkout.')
    let destination=null,status='eligible',deliveryPaise=0
    if(method==='delivery'){
      const pin=str(b.pin,6),zone=get('zone',pin)
      const {addressLine,city,locality}=b.destination||{}
      destination={pin,addressLine:str(addressLine,500),city:str(city),locality:str(locality)}
      if(reasons.length)status='pickup_only'
      else if(!pin)status='address_required'
      else if(!zone)status='out_of_zone'
      else if(destination.addressLine.length<4||!destination.city||!destination.locality)status='address_required'
      else if(norm(zone.city)!==norm(city)||norm(zone.locality)!==norm(locality))status='out_of_zone'
      deliveryPaise=status==='eligible'?zone.fee:null
    }
    return {method,lines,pickupAddress,destination,reasons,status,subtotalPaise,deliveryPaise,totalPaise:deliveryPaise===null?null:subtotalPaise+deliveryPaise}
  }
  function quote(b,guest){
    if(!b.method&&!b.lines){
      const zone=get('zone',pinCode(b.pin))
      if(!zone)return {coverage:'out_of_zone'}
      const {city,locality,fee}=zone
      return {coverage:'in_zone',city,locality,fee}
    }
    const view=compute(b)
    if(view.status!=='eligible')return {...view,quote:null}
    const quote={id:id(),expiresAt:new Date(Date.now()+600000).toISOString()}
    const summaryRevision=hash(JSON.stringify(view))
    put('quote',quote.id,{...quote,guest,summaryRevision,request:{method:view.method,lines:view.lines,pin:view.destination?.pin,destination:view.destination}})
    return {...view,summaryRevision,quote}
  }
  function display(o,staff){
    if(staff){
      const {guest,paymentId,...details}=o
      return {...details,actions:actions(o)}
    }
    const {id,createdAt,expiresAt,status,paymentStatus,refundState,refundPaise,method,subtotalPaise,deliveryPaise,totalPaise,customerUpdate,lines,history,porter,pickupAddress}=o
    return {id,createdAt,expiresAt,status,paymentStatus,refundState,refundPaise,method,subtotalPaise,deliveryPaise,totalPaise,customerUpdate,lines,history,pickupAddress,
      porter:porter&&Object.fromEntries(['state','bookingRef','tracking','source','attempt','confirmedAt'].map(k=>[k,porter[k]]))}
  }
  function update(o,action){
    o.version++
    o.history.push({status:o.status,occurredAt:time(),action})
    return put('order',o.id,o)
  }
  let expiration=0
  function expire(){
    for(const o of orders())if(o.status==='new'&&Date.parse(o.expiresAt)<=Date.now()){
      o.status='payment_failed';o.paymentStatus='failed';o.customerUpdate='The payment window closed. Start a new checkout.'
      update(o,'EXPIRED');expiration++
    }
  }
  function create(b,guest){
    const q=find('quote',str(b.quoteId))
    ok(q.guest===guest&&b.summaryRevision===q.summaryRevision,'Review the total again.',409)
    if(q.orderId)return display(find('order',q.orderId),false)
    ok(Date.parse(q.expiresAt)>Date.now(),'This quote expired. Check the total again.',409)
    const view=compute(q.request)
    ok(hash(JSON.stringify(view))===q.summaryRevision,'Availability or pricing changed. Check the total again.',409)
    const contact={name:str(b.contact?.name,100,true),phone:str(b.contact?.phone,24,true).replace(/[ ()-]/g,'')}
    ok(/^(?:\+?91)?[6-9]\d{9}$/.test(contact.phone),'Check the mobile number.')
    ok(orders().filter(o=>o.guest===guest&&o.status==='new').length<3,'Finish an existing checkout before starting another.',429)
    const order={...view,id:'DEMO-'+id().slice(0,12).toUpperCase(),guest,version:0,contact,createdAt:time(),expiresAt:new Date(Date.now()+900000).toISOString(),status:'new',history:[],attempts:[],porter:null,paymentStatus:'unpaid',refundState:'none',verified:false,customerUpdate:'Complete your test payment within 15 minutes.'}
    q.orderId=order.id;put('quote',q.id,q)
    return display(update(order,'PLACED'),false)
  }
  function own(kind,key,guest,staff){
    const v=find(kind,key)
    ok(staff||v.guest===guest,'Record not found.',404)
    return v
  }
  function payment(o,stage,b){
    if(stage==='payment'){
      ok(o.status==='new','This checkout is closed.',409)
      if(!o.paymentId){o.paymentId=id();put('order',o.id,o)}
      return {paymentId:o.paymentId}
    }
    ok(o.paymentId&&o.paymentId===b.paymentId&&typeof b.success==='boolean','Check the test payment.')
    if(o.status!=='new')return display(o,false)
    if(b.success){
      for(const l of o.lines){
        const v=find('variant',l.sku)
        ok(listed(v)&&v.data.count>=l.qty,'Stock is on hold. No payment was taken.',409)
        v.data.count-=l.qty;v.revision++;put('variant',l.sku,v)
      }
      o.status='paid';o.paymentStatus='paid';o.customerUpdate='Payment received in test mode. The shop will check your items.'
    }else{
      o.status='payment_failed';o.paymentStatus='failed';o.customerUpdate='Test payment failed. No charge was made.'
    }
    return display(update(o,o.status.toUpperCase()),false)
  }
  function advance(o,b){
    ok(b.expectedVersion===o.version,'Order has changed. Refresh before updating.',409)
    ok(actions(o).includes(b.action),'This action is unavailable at the current stage.',409)
    if(['REQUEST_PORTER','CONFIRM_PORTER','SAVE_BOOKING','PARCEL_COLLECTED'].includes(b.action)){
      for(const l of o.lines){
        const v=find('variant',l.sku)
        ok(listed(v)&&v.data.dry&&v.data.approval&&v.data.fulfilment==='local'&&v.data.name===l.name,'Delivery eligibility changed. Hold the parcel and review the listing.',409)
      }
    }
    let next
    try{next=transition(o,b.action,b.payload??{},time())}
    catch(e){throw Object.assign(new Error(e.message),{code:400})}
    if(['SAVE_BOOKING','CONFIRM_PORTER'].includes(b.action)){
      const ref=str(next.porter.bookingRef,180,true).toUpperCase()
      ok(!get('booking',ref),'This booking reference was already recorded.',409)
      put('booking',ref,o.id)
    }
    if(next.paymentStatus==='refunded'&&o.paymentStatus==='paid'){
      for(const l of o.lines){
        const v=find('variant',l.sku)
        const {count,restored,pendingRecount}=reconcileReturn(v.data.count,l.qty,num(next.damaged[l.sku],0,l.qty))
        v.data.count=count
        v.revision++
        put('variant',l.sku,v)
        if(pendingRecount) audit('inventory','Refund requires a physical stock count for '+l.sku+' ('+pendingRecount+' sellable returned)',o.id)
        put('stockLog',id(),{at:time(),sku:l.sku,orderId:o.id,restored,pendingRecount,reason:'refund reconciliation'})
      }
    }
    return display(update(next,b.action),true)
  }
  function threads(method,path,b,guest,staff){
    const safe=({guest,...v})=>v
    const base=staff?'/staff/enquiries':'/enquiries'
    if(method==='GET'&&path===base)return {enquiries:all('thread').filter(v=>staff||v.guest===guest).map(safe).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))}
    if(method!=='POST')return
    let t
    if(!staff&&path===base){
      const orderId=str(b.orderId,80)
      if(orderId)own('order',orderId,guest,false)
      t={id:id(),subject:str(b.subject,160,true),orderId,guest,messages:[]}
    }else if(path.startsWith(base+'/'))t=own('thread',path.slice(base.length+1),guest,staff)
    else return
    t.updatedAt=time()
    t.messages.push({from:staff?'shop':'customer',text:str(b.text,2000,true),at:t.updatedAt})
    return safe(put('thread',t.id,t))
  }
  function route(method,path,b,guest,staff){
    const key=path.split('/').at(-1)
    const result=setup(method,path,b,key)??catalog(method,path,b,key)??threads(method,path,b,guest,staff)
    if(result!==undefined)return result
    if(method==='POST'&&path==='/quote')return quote(b,guest)
    if(method==='POST'&&path==='/orders')return create(b,guest)
    if(method==='GET'&&['/orders','/staff/orders'].includes(path))return {orders:orders().filter(o=>staff||o.guest===guest).map(o=>display(o,staff))}
    const match=path.match(/^\/(?:staff\/)?orders\/([^/]+)(?:\/(actions|payment|simulate))?$/)
    if(match){
      const o=own('order',match[1],guest,staff)
      if(!match[2]&&method==='GET')return display(o,staff)
      if(method==='POST'&&staff&&match[2]==='actions')return advance(o,b)
      if(method==='POST'&&!staff&&['payment','simulate'].includes(match[2]))return payment(o,match[2],b)
    }
    ok(false,'Route not found.',404)
  }
  function audit(actor,event,ref=''){
    put('audit',id(),{actor,event,ref,at:time()})
  }
  function call(method,path,b,guest,staff,key,actor){
    held=null
    if(method==='GET'&&path==='/staff/audit'&&staff)return {events:all('audit').slice(0,80)}
    ok(staff===path.startsWith('/staff/'),'Invalid session.',403)
    if(!path.startsWith('/photo/')){const before=expiration;tx(expire);if(before!==expiration)changed()}
    return tx(()=>{
      const token=key&&hash(guest+staff+key),signature=hash(JSON.stringify([method,path,b]))
      if(token){
        const cached=get('replay',token)
        if(cached){
          ok(cached.signature===signature,'This request was already used.',409)
          return cached.response
        }
      }
      const response=route(method,path,b,guest,staff)
      if(method!=='GET'&&path!=='/quote')audit(actor||('guest '+hash(guest).slice(0,8)),method+' '+path+(typeof b.action==='string'?' '+b.action.slice(0,48):''),response.id||response.sku||'')
      if(token)put('replay',token,{signature,response})
      return response
    })
  }
  return {call, audit, expire:()=>{const before=expiration;tx(expire);return before!==expiration},backupTo:path=>backup(db,path),close:()=>db.close()}
}
