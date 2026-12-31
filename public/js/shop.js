import { googleSignInButton, setupGoogleSignIn } from './google.js'
import {api,esc,money,label} from './common.js'
import {createStore,loadLocal,saveLocal} from './state.js'
const $ = id => document.getElementById(id)
const main=$('main'),panel=$('panel'),content=$('content')
const icon = name => `<svg class="ico" aria-hidden="true"><use href="#${name}"/></svg>`
const art = name => `<svg class="art" aria-hidden="true"><use href="#${name}"/></svg>`
const dept={paint:'Paint',plumbing:'Plumbing',electrical:'Electrical'}
function readCart(){
 try{
   const saved=loadLocal('basket-v1',{})||{}
   return Object.fromEntries(Object.entries(saved).filter(([sku,qty])=>
     /^SH-[A-F0-9]+$/.test(sku)&&Number.isInteger(qty)&&qty>0&&qty<=99))
 }catch{return {}}
}
const cart=createStore({items:readCart()})
let cfg={},products=[],category='',query='',pin='',zone,destination={},quote,contact={},screen='',tourStep=0,practice='paint',busy=false,timer,selected=''
let filter='', limit=12, searchTimer, latestStatus=''
const btn=(action,text,cls='',id='')=>`<button class="${cls}" data-act="${action}" data-id="${esc(id)}" type="button">${text}</button>`
const input=(name,title,value='',attrs='required maxlength="100"')=>`<label>${title}<input name="${name}" value="${esc(value)}" ${attrs}></label>`
const phone='required pattern="[6-9][0-9]{9}" autocomplete="tel" inputmode="tel" maxlength="10" title="Enter a 10-digit mobile number"'
const pinInput=()=>input('pin','Delivery PIN code',pin,'required inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}" autocomplete="postal-code" title="Enter a 6-digit PIN code"')
const submit=text=>`<button type="submit" class="strong full">${text}</button>`
const details=p=>[p.specification,p.diameter,p.thread,p.pack,p.unit].filter(Boolean).join(' · ')
const bySku=id=>products.find(p=>p.sku===id)
const lines=()=>Object.entries(cart.get().items).map(([sku,qty])=>({sku,qty}))
const subtotal=()=>lines().reduce((sum,l)=>sum+l.qty*(bySku(l.sku)?.price||0),0)
const when=t=>new Date(t).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})
const save=()=>{
  quote=null
  saveLocal('basket-v1',cart.get().items)
  $('count').textContent=lines().reduce((n,l)=>n+l.qty,0)
}
function notice(text){
  clearTimeout(timer)
  $('notice').textContent=text
  timer=setTimeout(()=>$('notice').textContent='',3800)
}
function show(view,title,body){
  screen=view
  if(['orders','tour','cart','messages','pin','policies'].includes(view))remember(view)
  if(view==='order'||view==='payment')remember('order/'+selected)
  if(view==='detail')remember('product/'+selected)
  content.innerHTML=`<div class="bar"><h2 id="title" tabindex="-1">${title}</h2>${btn('close','<span aria-label="Close">×</span>','close')}</div><div class="sheet">${body}<div role="alert" id="warning"></div></div>`
  if(!panel.open)panel.showModal()
  $('title').focus({preventScroll:true})
  panel.scrollTop=0
}
panel.addEventListener('close',()=>{screen='';content.innerHTML='';remember(category)})
function home(){
  clearTimeout(searchTimer)
  main.innerHTML=`<div class="local"><button type="button" data-act="contact">${icon('pin')}${esc(cfg.pickupAddress||'Confirm shop address')}</button>
   ${btn('pin',pin?'PIN '+esc(pin):'Check PIN','link')}</div>

  ${cfg.signedIn?btn('signout','Sign out','link'):cfg.googleEnabled?googleSignInButton('customer',true):''}
  <section class="welcome">
   <div class="hero"><p class="eyebrow">Your neighbourhood hardware shop</p><h1>What do you need today<span>?</span></h1><p class="hero-intro">Paint, plumbing and electrical supplies from Suraj Hardware, Pune.</p>
    <form id="find" role="search">${icon('search')}<input type="search" aria-label="Search products" placeholder="Search items or sizes" maxlength="120" value="${esc(query)}"><button class="strong">Search</button></form>
    ${cfg.orderingEnabled!==false?btn('tour',icon('tour')+'First visit? <b>Start tour</b>','start'):''}
   </div>
   <aside class="counter"><div>${icon('pin')}<div><strong>Dispatched from</strong><p>${esc(cfg.pickupAddress||'Address to be confirmed')}</p></div></div>
    <div>${icon('truck')}<div><strong>Local delivery</strong><br>${btn('pin',zone?.coverage==='in_zone'?esc(pin)+' · '+money(zone.fee)+' · Change':'Check your PIN code '+icon('arrow'),'link')}</div></div></aside>
  </section>
  ${cfg.orderingEnabled===false?`<section class="practice-banner" aria-labelledby="practice-heading"><div><span class="preview-label">PREVIEW MODE</span><h2 id="practice-heading">See how your delivery would work</h2><p>Online ordering is coming soon. Try a sample order from basket to delivery, without payment or personal details.</p></div>${btn('tour',icon('tour')+'Start tour '+icon('arrow'),'strong')}</section>`:''}
  <div class="bar"><h2>Shop by department</h2></div>
  <section class="tiles">${Object.entries(dept).map(([key,title])=>btn('category',`<span>${title}</span>${icon('arrow')}${art(key)}`,'tile '+key,key)).join('')}</section>
  <section id="list" aria-live="polite"></section>
  <section class="help"><div>${icon('chat')}<div><h3>Need a hand?</h3><p>Ask about a paint shade, fitting size or bulk order.</p></div></div>${btn('messages','Message the shop '+icon('arrow'))}</section>`
  $('foot').innerHTML=`<span>Suraj Hardware · Pune</span>${btn('policies','Delivery, returns & privacy','link')}${btn('contact','Contact the shop','link')}`
  $('locationLabel').textContent=pin?'PIN '+pin:'Check delivery PIN'
  list()
}
function list(){
  document.querySelectorAll('.tiles .tile').forEach(t=>t.setAttribute('aria-pressed',String(t.dataset.id===category)))
  const found=products.filter(p=>(!filter||(filter==='stock'?p.stockStatus==='in_stock':p.purchasable))&&(!category||p.category===category)&&[p.name,p.sku,p.category,details(p)].join(' ').toLowerCase().includes(query.toLowerCase()))
  const active=category||query||filter
  $('list').innerHTML=`<div class="bar"><h2>${query?'Results for “'+esc(query)+'”':dept[category]||'All products'}</h2>${active?btn('all','Show all','link'):''}</div>`+
   (products.length?`<div class="filters">${btn('filter','In stock',filter==='stock'?'chosen':'','stock')}${btn('filter','Local delivery',filter==='local'?'chosen':'','local')}<small>${found.length} found</small></div>`:'')+
   (found.length?`<div class="grid">${found.slice(0,limit).map(p=>`<article><button class="product" data-act="detail" data-id="${esc(p.sku)}"><img loading="lazy" decoding="async" width="230" height="180" alt="" src="${esc(p.photo)}"><strong>${esc(p.name)}</strong><small>${esc(details(p))}</small></button>
   <p>${availability(p)}</p>
   <div class="bar"><b>${money(p.price)}</b>${p.purchasable?btn('add','+ Add','strong',p.sku):btn('detail','Details','',p.sku)}</div></article>`).join('')}</div>${found.length>limit?btn('moreProducts','Show more products','full'):''}`:
   `<div class="empty"><div><strong>${query||filter?'No matches':(category?'No '+dept[category].toLowerCase()+' products listed yet':'No products listed yet')}</strong><p>${query||filter?'Try another name, size or filter.':'The shop will add photos, prices and stock after checking each item.'}</p></div>${btn('tour','Practise an order '+icon('arrow'),'link')}</div>`)
}
const availability=p=>p.fulfilment!=='local'?'Enquiry only · Delivery unavailable':p.purchasable?'In stock · Local delivery':'Out of stock'
function detail(id){
  const p=bySku(id)
  if(!p)throw Error('This product is no longer listed.')
  selected=id
  show('detail',esc(p.name),`<img class="photo" src="${esc(p.photo)}" alt=""><small>${esc(p.sku)} · ${dept[p.category]}</small><div>${esc(details(p))}</div>
   <strong>${money(p.price)}</strong><p>${availability(p)}</p>
   ${p.purchasable?btn('add','Add to basket','strong',id):''}${btn('messages','Ask the shop','','item:'+id)}`)
}
function pinForm(){
  show('pin','Check local delivery',`<form id="pinForm">${pinInput()}${submit('Check PIN')}</form><div id="pinResult"></div><small>Delivery depends on your PIN, locality and items.</small>`)
}
async function checkPin(value){
  zone=await api('/quote','POST',{pin:value})
  pin=value
  destination={city:zone.city||'',locality:zone.locality||''}
  home()
  if(screen==='pin')$('pinResult').innerHTML=(zone.coverage==='in_zone'?`<strong>${esc(zone.locality)}, ${esc(zone.city)} · ${money(zone.fee)}</strong><p>For eligible items at this address. We'll check again at checkout.</p>`:'<p>Delivery isn’t available here yet. Check the PIN or message the shop.</p>')+btn('close','Continue shopping','full')
}
function row(sku,qty){
  const p=bySku(sku)
  return `<div class="item"><div class="bar"><strong>${esc(p?.name||sku)}</strong><b>${p?money(p.price*qty):''}</b></div>
    <small>${p?esc(details(p))+' · '+money(p.price)+' each':''}</small>
    ${p&&p.fulfilment!=='local'?'<p class="bad">This item cannot be delivered. Remove it to continue.</p>'+btn('messages','Ask the shop','link','item:'+sku):!p?.purchasable?'<p class="bad">Unavailable. Remove to continue.</p>':''}
    <div class="bar"><div class="stepper">${btn('less','<span aria-label="Decrease quantity">−</span>','',sku)}${qty}${btn('more','<span aria-label="Increase quantity">+</span>','',sku)}</div>${btn('remove','Remove','link',sku)}</div></div>`
}
function totals(sub,fee,total,method='delivery'){
 return `<div class="totals"><div>Products <b>${money(sub)}</b></div><div>${method==='delivery'?'Local delivery':'Shop pickup'} <b>${fee==null?'Check address':fee===0?'Free':money(fee)}</b></div>${total!=null?'<div>Total to shop <b>'+money(total)+'</b></div>':''}</div>`
}
function basket(){
  const items=lines(),invalid=items.some(l=>!bySku(l.sku)?.purchasable||bySku(l.sku).fulfilment!=='local')
  show('cart','Your basket',items.length?
    items.map(l=>row(l.sku,l.qty)).join('')+
    (invalid?'':`<strong>Delivery address</strong>
      <form id="basketForm">${pinInput()+input('addressLine','Flat, building and street',destination.addressLine,'required maxlength="180" autocomplete="street-address"')+input('locality','Locality',destination.locality)+input('city','City',destination.city)+'<small>Use a test address. For live delivery, we share your name, mobile and address with the courier. The shop pays the rider.</small>'}
      ${totals(subtotal(),null,null)}
      ${submit('Check delivery & review')}</form>`)+btn('close','Continue shopping','link'):
      '<p>Your basket is empty.</p>'+btn('close','Continue shopping','strong'))
}
async function review(data){
  pin=data.pin
  destination={addressLine:data.addressLine,locality:data.locality,city:data.city}
  zone=undefined
  quote=await api('/quote','POST',{method:'delivery',pin,destination,lines:lines()})
  if(quote.status!=='eligible')throw Error(({out_of_zone:'We don’t deliver to this area yet. Check the PIN, city and locality.',restricted:'Remove items that cannot be delivered before continuing.',address_required:'Enter your full delivery address.'})[quote.status]||'Check the items in your basket.')
  const d=quote.destination
  const changed=quote.lines.some(line=>{
    const product=bySku(line.sku)
    return !product||product.name!==line.name||details(product)!==line.specs||product.price!==line.price
  })
  show('review','Review test order',`<p>Delivery · ${esc([d.addressLine,d.locality,d.city,d.pin].join(', '))}</p>
    ${changed?'<p class="bad">The shop updated an item. Check its size, pack and price before continuing.</p>':''}
    ${quote.lines.map(l=>'<div>'+l.qty+' × '+esc(l.name)+' · '+money(l.price)+' each<small>'+esc(l.specs)+'</small></div>').join('')}
    ${totals(quote.subtotalPaise,quote.deliveryPaise,quote.totalPaise,quote.method)}
    <form id="checkout"><small>Test mode. Use fictional contact details. No real charge or trip.</small>
    ${input('name','Name',contact.name)}${input('phone','Mobile',contact.phone,phone)}
    ${submit('Place test order · '+money(quote.totalPaise))}</form>
    ${btn('cart','Edit basket','link')}`)
}
function payment(o){
  selected=o.id
  show('payment','Test payment',`<p>Order ${esc(o.id)}</p><h3>Pay the shop ${money(o.totalPaise)}</h3>
  <p>${o.method==='delivery'?'Delivery included. Nothing to pay the rider. ':''}This simulates payment. No money will move. Complete this step within 15 minutes.</p>
  ${btn('pay','Simulate payment · '+money(o.totalPaise),'strong',o.id)}${btn('fail','Simulate failed payment','link',o.id)}`)
}
async function pay(id,success){
  const {paymentId}=await api('/orders/'+id+'/payment','POST',{})
  const o=await api('/orders/'+id+'/simulate','POST',{paymentId,success})
  order(o)
  products=(await api('/products')).products
  list()
}
async function orders(){
 const {orders}=await api('/orders')
 orders.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
 show('orders','Your orders',`<small>${cfg.signedIn?'Orders placed with your Google account.':'Guest orders are saved on this browser only.'}</small>${cfg.googleEnabled&&!cfg.signedIn?googleSignInButton('customer',true):''}${orders.map(o=>btn('order',`${esc(o.id)} · ${money(o.totalPaise)}<small>${when(o.createdAt)} · ${esc(label(o.status))}</small>`,'left',o.id)).join('')||'<p>No orders yet.</p>'+btn('close','Browse the shop','strong')}${btn('orders','Refresh','link')}`)
}
function order(o){
 selected=o.id
 latestStatus=o.customerUpdate
 const p=o.porter
 const active=['rider_booked','in_transit','arrived','delivered'].includes(o.status)
 const tracking=p?.tracking||''
 show('order','Test order '+esc(o.id),`<section id="summary">
  <h3>${esc(label(o.status))}</h3><p>${esc(o.customerUpdate)}</p>
  ${p&&active?`<strong>Porter · ${p.source==='manual'?'Recorded by shop':'Simulated confirmation'}</strong><div>Preview reference · ${esc(p.bookingRef)}</div><small>${when(p.confirmedAt)}</small>
  ${/^https:\/\//i.test(tracking)?'<a href="'+esc(tracking)+'" target="_blank" rel="noopener noreferrer">Tracking link ↗</a>':esc(tracking)}`:
  o.status==='porter_pending'?'Porter request pending. No confirmed rider yet.':''}
  </section>
  <div>${esc(label(o.method))} · Payment ${esc(o.paymentStatus)}</div>
  ${o.method==='pickup'?'<p>'+esc(o.pickupAddress||cfg.pickupAddress)+'</p>':'<p>Delivery is included. Nothing to pay the rider.</p>'}
  ${o.lines.map(l=>'<div>'+l.qty+' × '+esc(l.name)+'<small>'+esc(l.specs)+'</small></div>').join('')}
  ${totals(o.subtotalPaise,o.deliveryPaise,o.totalPaise,o.method)}
  ${o.status==='new'&&o.method==='delivery'?btn('payment','Continue to test payment','strong',o.id):''}
  <details><summary>Order history</summary>${o.history.map(h=>'<p>'+esc(label(h.status))+' · '+when(h.occurredAt)+'</p>').join('')}</details>
  ${btn('order','Refresh status','',o.id)}${btn('messages','Ask about this order','',o.id)}${btn('orders','All orders','link')}`)
}
const wa=(text='')=>{
 let n=(cfg.whatsappNumber||'').replace(/\D/g,'')
 if(n.length===10)n='91'+n
 return n?`<a href="https://wa.me/${n}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">Open WhatsApp ↗</a>`:''
}
async function messages(id){
 const {enquiries}=await api('/enquiries')
 const item=id.startsWith('item:')?bySku(id.slice(5)):null
 const orderId=item?'':id
 const subject=item?item.name:orderId?'Order '+id:''
 show('messages','Message the shop',`<small>Test mode. The shop can read your message and reply in its dashboard. Use test details only.</small>
 ${enquiries.filter(t=>!orderId||t.orderId===orderId).map(t=>btn('thread',esc(t.subject)+'<small>'+esc(t.messages.at(-1).text.slice(0,70))+'</small>','left',t.id)).join('')}
 <form id="message" data-order="${esc(orderId)}">${input('subject','Subject',subject)}${messageInput()}${submit('Send test message')}</form>
 ${wa(subject)}${btn('messages','All messages','link')}`)
}
const messageInput=()=>'<label>Message<textarea name="text" rows="3" required maxlength="500"></textarea></label>'
function thread(t){
 show('thread',esc(t.subject),t.messages.map(m=>`<div class="bubble ${m.from==='shop'?'reply':''}"><small>${m.from==='shop'?'Shop':'You'} · ${when(m.at)}</small>${esc(m.text)}</div>`).join('')+
 `<form id="reply" data-id="${esc(t.id)}">${messageInput()}${submit('Send test reply')}</form>`+btn('thread','Check replies','',t.id)+btn('messages','All messages','link'))
}
function info(contact){
 show('info',contact?'Contact the shop':'Shop information',contact?
   `<strong>Suraj Hardware</strong><div>${esc(cfg.pickupAddress)}</div><div>${esc(cfg.pickupHours||'Shop hours awaiting confirmation')}</div><div>${esc(cfg.shopContact||'Phone awaiting confirmation')}</div>${wa()}${btn('messages','Message the shop','strong')}`:
   ['Delivery','Returns','Privacy'].map((p,i)=>`<section><h3>${p}</h3><p>${['We offer local delivery only. Availability depends on the items, address and PIN. Pay the shop once including delivery.','If the shop can’t fulfil your order, it refunds the full amount including delivery.','Use fictional delivery details. Google sign-in uses Supabase to connect orders to your account. A live delivery would share your name, mobile and address with the courier.'][i]}</p><small>${esc(cfg['policy'+p]||'Full policy awaiting shop approval.')}</small></section>`).join('')+btn('contact','Contact the shop'))
}
function tour(){
 const steps=[
  ['Try a delivery','Choose an example. This tour won’t change your basket.',`<div class="choices">${btn('demo',art('plumbing')+'Plumbing fitting','tile plumbing','plumbing')}${btn('demo',art('paint')+'Paint brush','tile paint','paint')}</div>`],
  ['Check the item',practice==='paint'?'Check brush size and pack quantity. This example is a dry tool. Ask the shop about liquid paint.':'Check diameter, thread and pack size. This example is a dry fitting.','Add to basket'],
  ['Where should we deliver?','Enter your PIN, street, locality and city in the basket. Only approved items and addresses can continue.','Check delivery'],
  ['Review your order','Check the item price, delivery fee and total. For a live delivery the shop shares your address with the courier.','Place practice order'],
  ['Pay the shop once','Delivery is included. The shop checks payment and stock before packing. You owe the rider nothing.','Practise payment'],
  ['Porter request pending','The shop packs your order and requests a rider. Open Orders to see the confirmation.','View simulated confirmation'],
  ['Rider booked','Your booking reference appears here. The shop rebooks if the rider cancels before collecting the parcel.','Rider collects parcel'],
  ['On the way','Follow the delivery in Orders. Send the shop a message if you need help.','Practise receiving order'],
  ['Delivered','The shop marks your order delivered when you receive the parcel.','Finish tour']
 ]
 const [title,body,cta]=steps[tourStep]
 show('tour',tourStep?`Practice · ${tourStep+1} of ${steps.length}`:'Practice order',`<div class="tour-progress" aria-label="Step ${tourStep+1} of ${steps.length}">${steps.map((_,i)=>`<span class="${i<=tourStep?'done':''}"></span>`).join('')}</div><h3>${title}</h3><p>${body}</p>
  ${tourStep?'<div class="sample '+practice+'">'+art(practice)+'<strong>DEMO 001<small>Price not set</small></strong></div>'+btn(tourStep===steps.length-1?'close':'next',cta+' '+icon('arrow'),'strong'):cta}
  <small>Practice only. No order, payment or rider.</small>
  <div class="bar">${tourStep?btn('back','Back','link'):''}${btn('close','Exit tour','link')}</div>`)
}
function search(field){
 clearTimeout(searchTimer)
 query=field.value.trim()
 category=''
 limit=12
 remember('')
 list()
}
function remember(hash){
 history.replaceState(null,'',location.pathname+location.search+(hash?'#'+hash:''))
}
function handle(action,id){
 if(cfg.orderingEnabled===false && ['pin','cart','messages','orders','order','payment','thread','add','checkout','pay'].includes(action)){
   return show('unavailable','Online orders are opening soon','<p>We’re confirming stock and delivery areas. You can practise the steps without sharing your details.</p>'+btn('tour','Start tour','strong')+btn('close','Keep browsing'))
 }
 if(screen==='cart'&&$('basketForm')){
   const values=Object.fromEntries(new FormData($('basketForm')))
   pin=values.pin||''
   destination={city:values.city,locality:values.locality,addressLine:values.addressLine}
   zone=undefined
 }
 switch(action){
 case 'signout':return api('/auth/logout','POST',{}).then(()=>location.replace('/'))
 case 'close':return panel.close()
 case 'tour':tourStep=0;practice=category==='plumbing'?'plumbing':'paint';return tour()
 case 'next':tourStep++;return tour()
 case 'back':tourStep--;return tour()
 case 'demo':practice=id;tourStep++;return tour()
 case 'contact':case 'policies':return info(action==='contact')
 case 'pin':return pinForm()
 case 'retry':return start()
 case 'filter':filter=filter===id?'':id;limit=12;list();return document.querySelector('[data-act="filter"][data-id="'+id+'"]')?.focus({preventScroll:true})
 case 'moreProducts':limit+=12;list();return document.querySelectorAll('.product')[limit-12]?.focus()
 case 'category':case 'all':category=action==='all'?'':id;query='';filter='';limit=12;remember(category);home();return $('list').scrollIntoView({block:'nearest'})
 case 'detail':return detail(id)
 case 'add':case 'more':case 'less':case 'remove':{
  const items={...cart.get().items}
  const n=action==='remove'?0:(items[id]||0)+(action==='less'?-1:1)
  if(n>99)throw Error('Maximum quantity is 99.')
  if(n>0)items[id]=n
  else delete items[id]
  cart.set({items})
  save()
  return basket()
 }
 case 'cart':return basket()
 case 'orders':return orders()
 case 'order':return api('/orders/'+id).then(order)
 case 'payment':return api('/orders/'+id).then(payment)
 case 'pay':case 'fail':return pay(id,action==='pay')
 case 'messages':return messages(id)
 case 'thread':return api('/enquiries').then(r=>thread(r.enquiries.find(t=>t.id===id)))
 }
}
async function send(form){
 const data=Object.fromEntries(new FormData(form))
 switch(form.id){
 case 'find':search(form.querySelector('input'));return $('list').scrollIntoView({block:'nearest'})
 case 'pinForm':return checkPin(data.pin)
 case 'basketForm':return review(data)
 case 'checkout':{
  contact=data
  const o=await api('/orders','POST',{quoteId:quote.quote.id,summaryRevision:quote.summaryRevision,contact})
  cart.set({items:{}});save()
  return payment(o)
 }
 case 'message':return thread(await api('/enquiries','POST',{...data,...(form.dataset.order?{orderId:form.dataset.order}:{})}))
 case 'reply':return thread(await api('/enquiries/'+form.dataset.id,'POST',data))
 }
}
async function run(fn){
 if(busy)return
 busy=true
 document.body.setAttribute("aria-busy","true")
 try{await fn()}
 catch(e){
  if(panel.open&&$('warning')){$('warning').textContent=e.message;$('warning').scrollIntoView({block:'nearest'})}
  else notice(e.message)
 }finally{busy=false;document.body.removeAttribute("aria-busy")}
}
document.addEventListener('input',e=>{
 if(e.target.matches('#find input')){
   clearTimeout(searchTimer)
   searchTimer=setTimeout(()=>search(e.target),225)
 }
})
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]')
 if(b)run(()=>handle(b.dataset.act,b.dataset.id||''))
})
document.addEventListener('submit',e=>{e.preventDefault();run(()=>send(e.target))})
setupGoogleSignIn()
async function start(){
 try{
   const [config,catalog]=await Promise.all([api('/config'),api('/products')])
   cfg=config;products=catalog.products
 }catch(err){
   main.innerHTML='<section class="empty">The shop could not load. '+btn('retry','Try again')+'</section>'
   throw err
 }
 save();home()
 await openHash()
}
async function openHash(){
 const hash=location.hash.slice(1)
 if(Object.hasOwn(dept,hash))return handle('category',hash)
 if(['orders','tour','cart','messages','pin','contact','policies'].includes(hash))return handle(hash,'')
 if(hash.startsWith('order/')&&/^DEMO-[0-9A-F]+$/.test(hash.slice(6)))return handle('order',hash.slice(6))
 if(hash.startsWith('product/'))return detail(hash.slice(8))
}
addEventListener('hashchange',()=>run(openHash))
// Refresh open tracking only. Never submit or retry an order in the background.
setInterval(async()=>{
 if(screen!=='order'||busy||document.hidden||!panel.open)return
 const id=selected
 try{
   const update=await api('/orders/'+id)
   if(screen==='order'&&selected===id&&!busy&&update.customerUpdate!==latestStatus)order(update)
 }catch{/* Manual refresh stays available. */}
},15000)
run(start)

// Refresh stock when returning from the shop desk without losing a typed address.
addEventListener('pageshow',e=>{if(e.persisted)refreshCatalog()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCatalog()})
async function refreshCatalog(){
  if(busy||panel.open||!$('list'))return
  try{
    const result=await api('/products')
    if(!busy&&!panel.open){products=result.products;list()}
  }catch{notice('Could not refresh stock. Try reloading the shop.')}
}
