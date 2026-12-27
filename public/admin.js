import { api, esc, money, label } from '/common.js'

const $ = q => document.querySelector(q)
const desk = $('#desk'), sheet = $('#sheet'), notice = $('#notice')
const tabs = {orders:'Orders', stock:'Stock', messages:'Messages', setup:'Settings'}
const icons = {
  orders:'M5 4h14v17H5z M9 2h6v4H9z M9 11h6 M9 15h4',
  stock:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5',
  messages:'M3 4h18v13H9l-6 4z M7 9h10 M7 13h6',
  setup:'M3 6h4m4 0h10M3 17h10m4 0h4 M7 4h4v5H7z M13 14h4v5h-4z',
  close:'M6 6l12 12M18 6L6 18',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2l-2 2v1M12 17v.1',
  refresh:'M21 5v6h-6M3 19v-6h6M21 11a9 9 0 0 0-16-5M3 13a9 9 0 0 0 16 5',
  plus:'M12 4v16 M4 12h16',
}
const icon = (id,n=20) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[id]}"/></svg>`
let cursor=0
const selected=new Set()
let page, staff = false, records = [], zones = [], timer, loading = 0, photo = ''
const safe = value => esc(String(value ?? ''))
const when = value => value ? new Date(value).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : ''
const badge = (value,warning=false) => `<span class="badge${warning?' alert':''}">${safe(value)}</span>`
const field = (name,title,value='',attrs='') => `<label>${title}<input name="${name}" value="${safe(value)}" ${attrs}></label>`
const area = (name,title,value='',attrs='') => `<label>${title}<textarea name="${name}" rows="3" ${attrs}>${safe(value)}</textarea></label>`
const check = (name,title,value=false,attrs='') => `<label class="check"><input type="checkbox" name="${name}" ${value?'checked':''} ${attrs}>${title}</label>`
const select = (name,title,value,options,attrs='') => `<label>${title}<select name="${name}" ${attrs}>${Object.entries(options).map(([key,text])=>`<option value="${key}" ${value===key?'selected':''}>${text}</option>`).join('')}</select></label>`
const priceField = (name,title,value) => field(name,title,value==null?'':(value/100).toFixed(2),'type="number" step=".01" min="0" inputmode="decimal"')
const btn = (action,title,css='quiet',i='') => `<button type="button" class="${css}" data-do="${action}" data-i="${i}">${title}</button>`
const issue = '<p role="alert" class="problem"></p>'
const guide = `<ol class="guide">
  <li><strong>List a product</strong><p>In Stock, add one size or variant at a time. Save unfinished items as drafts. Confirm the details to list one in this preview.</p></li>
  <li><strong>Set up delivery</strong><p>In Settings, add the PIN, city, locality and fee using a Porter quote. Keep liquids on pickup.</p></li>
  <li><strong>Try a checkout</strong><p>Open the storefront and place a demo order. In Orders, refresh, check payment and stock, then pack it.</p></li>
  <li><strong>Hand over the parcel</strong><p>Mark pickup ready or request Porter. Wait for a separate booking confirmation before handing it over. Update the order through delivery.</p></li>
</ol>`
function toast(text) {
  clearTimeout(timer)
  notice.textContent = text
  notice.hidden = false
  timer = setTimeout(()=>notice.hidden = true,4500)
}
function problem(error) {
  const host = sheet.open ? sheet : desk
  const p = host.querySelector('.problem')
  if (!p) return toast(error.message)
  p.textContent = error.message
  p.scrollIntoView({block:'center'})
}
function modal(title,content,action='',submit='',i='',extra='',css='') {
  sheet.innerHTML = `<div class="between sheet-head"><h2 id="sheet-title">${title}</h2><button class="quiet icon" type="button" aria-label="Close" data-do="close">${icon('close')}</button></div>
    <form data-save="${action}" data-i="${i}" data-extra="${extra}">
      <div class="sheet-content stack">${content}${issue}</div>
      <div class="buttons row actions">${btn('close',submit?'Cancel':'Done')}${submit?`<button class="${css}">${submit}</button>`:''}</div>
    </form>`
  sheet.showModal()
  sheet.scrollTop = 0
}
function login() {
  desk.innerHTML = `<div class="columns login">
    <form data-save="login" class="panel stack">
      <div class="stack tight"><div class="eyebrow">Staff access</div><h1>Shop desk</h1>
      <p>Manage orders, stock and customer messages.</p></div>
      ${field('staffId','Staff ID','owner','autocomplete="username" required')}
      ${field('password','Password','','type="password" autocomplete="current-password" required')}
      ${issue}<button>Sign in</button>
      <small>Use the private password in <code>.local/staff.txt</code> on the shop computer.</small>
    </form>
    <section class="stack"><h2>First time here?</h2>${guide}</section>
  </div>`
}
const lead = (title,actions='') => `<div class="lead">
   <div class="stack tight"><div class="eyebrow">Shop desk</div><h1>${title}</h1></div>
   <div class="row actions">${btn('guide',icon('help')+' Guide')}${btn('refresh',icon('refresh')+' Refresh')}${actions}</div>
  </div>${issue}`
const empty = (title,description,action='') => `<section class="panel empty stack">${icon(page,78)}<h2>${title}</h2><p>${description}</p>${action}</section>`
const pages = {
  orders:['orders',showOrders], stock:['variants',showStock],
  messages:['enquiries',showMessages], setup:['setup',showSetup]
}
async function render() {
  const id = ++loading
  if (sheet.open) sheet.close()
  page = Object.hasOwn(tabs, location.hash.slice(1)) ? location.hash.slice(1) : 'orders'
  $('nav').hidden = $('[data-do="logout"]').hidden = !staff
  records = []; zones = []; cursor=0; selected.clear()
  if (!staff) return login()
  $('nav .wrap').innerHTML = Object.entries(tabs).map(([id,title])=>`<a href="#${id}" ${page===id?'aria-current="page"':''}>${icon(id)}${title}</a>`).join('')
  document.title = tabs[page]+' · Suraj Hardware'
  desk.innerHTML = '<p>Loading…</p>'
  try {
    const data = await api('/staff/'+pages[page][0])
    if (id===loading) pages[page][1](data)
  } catch(error) {
    if (id===loading) desk.innerHTML = lead(tabs[page])+`<p class="problem">${safe(error.message)} Refresh or sign in again.</p>`
  }
}
function filters(options) {
  return `<div class="filter"><label>Search ${tabs[page].toLowerCase()}<input type="search" id="search"></label>${select('view','Show','',options,'id="view"')}</div><div id="bulk" class="row actions" hidden><span id="picked"></span>${btn('bulk-pause','Pause sales')}${btn('bulk-resume','Resume sales')}</div><div id="results" class="stack"></div>`
}
function filterList(){
  const q=$('#search').value.toLowerCase().trim(), v=$('#view').value
  const stock = page==='stock'
  const ids=records.map((r,i)=>{
    const terms=stock?[r.sku,r.data.name,r.data.category,r.data.specification]:[r.id,r.contact.name,r.contact.phone,r.status,r.porter?.bookingRef,...r.lines.map(l=>l.name)]
    const group=stock?r.group:orderGroup(r)
    return (!v||group===v)&&terms.join(' ').toLowerCase().includes(q)?i:null
  }).filter(i=>i!==null)
  $('#results').innerHTML = paged(ids,i=>(stock?productRow:orderRow)(records[i],i)) || '<p>No matches. Change your search or filter.</p>'
}
desk.addEventListener('input',e=>{if (['search','view'].includes(e.target.id)) {cursor=0;filterList()}})


function showStock({variants,drafts}){
  records = [...variants.map(r=>({...r,group:r.paused?'paused':r.available>0?'available':'out'})),...drafts.map(r=>({...r,group:'draft'}))]
  desk.innerHTML = lead('Stock',btn('add',icon('plus')+' Add product','accent')) +
   (records.length ? filters({'':'All products',available:'In stock',out:'Out of stock',draft:'Drafts',paused:'Paused'}) :
    empty('Your shelves are empty','Add a product to begin. Only checked listings with complete details appear in the storefront.'))
  if (records.length) filterList()
}
const gaps = r => r?.gaps?.length ? `<p class="note warm">Missing or unverified · ${safe(r.gaps.join(', '))}</p>` : ''
function productRow(r,i) {
  const p=r.data, draft=r.group==='draft'
  return `<article class="record stack">
    <div class="between">
      <div class="item">${draft?'':check('selection','',selected.has(i),`value="${i}" aria-label="Select ${safe(p.name)}"`)}${p.photo?`<img loading="lazy" alt="" class="thumb" src="${safe(p.photo)}">`:`<div class="thumb">${icon('stock',28)}</div>`}
        <div><small>${safe(r.sku)} ${p.category?' · '+safe(label(p.category)):''}</small><h3>${safe(p.name||'Untitled draft')}</h3><small>${safe([p.specification,p.unit].filter(Boolean).join(' · '))}</small></div>
      </div>
      ${badge(({draft:'Draft',paused:'Sales paused',out:'Out of stock',available:'In stock'})[r.group],r.group!=='available')}
    </div>
    ${gaps(r)}
    <details><summary>Listing details</summary>
      <dl class="ledger">
      ${[['Department',label(p.category)],['Specification',p.specification],['Pack quantity',p.pack],['Selling unit',p.unit],
          ...(p.fitting?[['Diameter',p.diameter],['Thread',p.thread]]:[]),
          ['Fulfilment',p.fulfilment==='local'?'Local delivery and pickup':p.fulfilment==='pickup'?'Pickup only':''],
          ...(p.fulfilment==='local'?[['Courier approval',p.approval]]:[]),['Revision',r.revision]].map(([key,value])=>
            `<div><dt>${key}</dt><dd>${safe(value||'Not set')}</dd></div>`).join('')}
      </dl>
    </details>
    <div class="between divide">
      <dl class="metrics">
        <div><dt>Price</dt><dd>${money(p.price)}</dd></div>
        <div><dt>On hand</dt><dd>${safe(p.count??'Not set')}</dd></div>
        ${draft?'':`<div><dt>Reserved</dt><dd>${r.reserved}</dd></div><div><dt>Available</dt><dd>${r.available}</dd></div>`}
      </dl>
      <div class="row actions">
        ${draft?'':btn('pause',r.paused?'Resume sales':'Pause sales','quiet',i)}
        ${btn('edit',draft?'Edit draft':'Edit product',draft?'':'quiet',i)}
        ${draft?'':btn('count','Adjust stock','',i)}
      </div>
    </div>
  </article>`
}
function editor(i) {
  const r=records[i], draft=i===''?getDraft():null, p=r?.data||draft||{}
  photo = p.photo || ''
  modal(r?'Edit product':'Add product',`
    <small>Add one variant per listing. Leave unknown details blank to keep it as a draft.</small>
    ${gaps(r)}
    ${r?'':`<div class="between"><small id="autosave">${draft?'Unsaved fields restored. Reattach any photo.':'Text autosaves in this tab until sign-out.'}</small><button type="button" class="quiet" data-do="discard" ${draft?'':'hidden'}>Clear draft</button></div>`}
    <details class="stage" open><summary>1 · Product and size</summary><div class="stack">
    ${field('name','Product name',p.name)}
    ${select('category','Department',p.category,{'':'Choose department',paint:'Paint',plumbing:'Plumbing',electrical:'Electrical'})}
    ${field('specification','Size, shade, rating or other specification',p.specification)}
    <div class="two">
      ${field('pack','Pack quantity',p.pack)}
      ${field('unit','Selling unit',p.unit)}
    </div>
    <div id="plumbing" class="stack">
      ${check('fitting','Plumbing fitting',p.fitting)}
      <div class="two" id="details">
        ${field('diameter','Diameter with unit',p.diameter)}
        ${field('thread','Thread type',p.thread)}
      </div>
    </div>
    </div></details>
    <details class="stage"><summary>2 · Photo, price and stock</summary><div class="stack">
    <fieldset class="stack"><legend>Photo</legend>
      <div class="row" id="preview" ${photo?'':'hidden'}>
        <img class="thumb" id="picture" ${photo?`src="${safe(photo)}"`:''} alt="Product preview">
        ${btn('remove-photo','Remove photo')}
      </div>
      <label>Choose a photo <small>JPG, PNG or WebP · up to 12 MB, resized on this device</small><input name="upload" type="file" accept="image/jpeg,image/png,image/webp"></label>
    </fieldset>
    <fieldset class="stack"><legend>Price and stock</legend>
      <div class="two">
        ${priceField('price','Price per unit (₹)',draft?paise(p.price):p.price)}
        ${field('count','Stock on hand',p.count,'type="number" min="0" step="1" inputmode="numeric"')}
      </div>
      ${r?.reserved?`<small>${r.reserved} reserved. Include these in the count.</small>`:''}
    </fieldset>
    </div></details>
    <details class="stage"><summary>3 · Pickup and delivery</summary><div class="stack">
    <fieldset class="stack"><legend>Fulfilment</legend>
      ${select('fulfilment','How can customers get this?',p.fulfilment,{'':'Choose a method',pickup:'Pickup only',local:'Pickup and local delivery'})}
      <small>Keep paint, thinner and liquid adhesives on pickup only.</small>
      <div id="delivery" class="stack">
        ${check('dry','This is a dry item approved for delivery.',p.dry)}
        ${field('approval','Courier approval reference',p.approval)}
      </div>
    </fieldset>
    </div></details>
    ${check('checked','I verified the product details, stock and price. List this variant in the preview if complete.')}
    ${r&&r.group!=='draft'?'<p class="note warm">Saving as a draft removes this listing from the storefront.</p>':''}
  `,'product','Save draft',i)
  const form = sheet.querySelector('form')
  form.addEventListener('change', () => editorState(form))
  form.addEventListener('invalid', e=>{const stage=e.target.closest('details');if(stage)stage.open=true},true)
  editorState(form)
}
function editorState(form) {
  const f=form.elements
  $('#plumbing').hidden = f.category.value!=='plumbing'
  $('#details').hidden = !f.fitting.checked
  $('#delivery').hidden = f.fulfilment.value!=='local'
  sheet.querySelector('.buttons button:last-child').textContent=f.checked.checked?'Save product':'Save draft'
}
function fileData(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(Error('Choose a readable image.'))
    reader.onload=()=>resolve(reader.result)
    reader.readAsDataURL(file)
  })
}
sheet.addEventListener('change',async e=>{
  if(e.target.name!=='upload')return
  const file=e.target.files[0]
  if(!file)return
  const submit = sheet.querySelector('.buttons button:last-child')
  submit.disabled=true
  try{
    if(file.size>12000000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a JPG, PNG or WebP up to 12 MB, resized on this device.')
    const original=await fileData(file)
    const img=new Image()
    img.src=original
    await img.decode()
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
    const ctx=canvas.getContext('2d')
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    let data=canvas.toDataURL('image/webp',0.84)
    if(!data.startsWith('data:image/webp;') || data.length>1390000){
      ctx.globalCompositeOperation='destination-over'
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      data=canvas.toDataURL('image/jpeg',0.76)
    }
    if(data.length>1390000)throw Error('Choose a smaller photo.')
    if(e.target.isConnected && e.target.files[0]===file) {
      photo=data
      $('#picture').src=data
      $('#preview').hidden=false
      sheet.querySelector('.problem').textContent=''
    }
  }catch(err){e.target.value=''; problem(err)}
  finally{submit.disabled=false}
})
function stockChange(i,changeCount) {
  const r=records[i]
  const action=changeCount?'SET_COUNT':r.paused?'RESUME_SALES':'PAUSE_SALES'
  const text=changeCount?'Save stock':r.paused?'Resume sales':'Pause sales'
  modal(changeCount?'Adjust stock':text,`
    <h3>${safe(r.data.name)}</h3>
    ${changeCount?field('value','Stock on hand',r.data.count,`type="number" step="1" min="${r.reserved}" required inputmode="numeric"`)+`<small>Include all ${r.reserved} reserved units. Zero shows out of stock.</small>`:
      `<p>${r.paused?'Allow new orders again if stock is available.':'Stop new orders for this item without changing the stock count.'}</p>`}
    ${field('reason','Reason for change','','required')}
  `,'stock-change',text,i,action)
}
const number = value => value===''||value==null ? null : Number(value)
const paise = value => number(value)===null ? null : Math.round(Number(value)*100)
async function saveProduct(f,r) {
  const fitting=f.category==='plumbing' && !!f.fitting, local=f.fulfilment==='local'
  const result=await api('/staff/products','POST',{
    sku:r?.sku,revision:r?.revision||0,name:f.name,photo,category:f.category,specification:f.specification,
    diameter:fitting?f.diameter:'',thread:fitting?f.thread:'',fitting,unit:f.unit,pack:f.pack,
    price:paise(f.price),count:number(f.count),checked:!!f.checked,fulfilment:f.fulfilment,
    approval:local?f.approval:'',dry:local&&!!f.dry
  })
  return result.gaps?.length || !f.checked ? 'Draft saved. Check missing details in Stock.' : 'Product saved.'
}


const actionNames = {
  VERIFY_STOCK:'Verify payment & stock', PACK:'Mark packed', READY:'Ready for pickup', COLLECT:'Mark collected',
  REQUEST_PORTER:'Request Porter', CONFIRM_PORTER:'Simulate confirmation', PORTER_DECLINED:'Simulate decline',
  SAVE_BOOKING:'Record manual booking', RIDER_CANCELLED:'Rider cancelled', PARCEL_COLLECTED:'Rider picked up',
  ARRIVED:'Mark arrived', DELIVER:'Mark delivered', DELIVERY_FAILED:'Delivery failed',
  REQUEST_RETURN:'Request return', RETURN_TO_SHOP:'Received at shop', REQUEST_REFUND:'Full refund'
}
const orderGroup=o=>['delivered','collected','refunded','payment_failed'].includes(o.status)?'closed':
  ['delivery_failed','return_pending','rebook_needed','returned'].includes(o.status)?'attention':'active'
function showOrders({orders}){
  records=orders
  desk.innerHTML = lead('Orders') + (records.length ? filters({'':'All orders',active:'In progress',attention:'Needs attention',closed:'Closed'}):
    empty('No orders yet','When a customer checks out, refresh this page to see the order and check payment before packing.',
      '<a class="button" href="#stock">Manage stock</a>'))
  if (records.length) filterList()
}
function orderRow(o,i){
  const p=o.porter, d=o.destination
  return `<article class="record stack">
    <div class="between">
      <div><small>${when(o.createdAt)} · ${o.method==='delivery'?'Local delivery':'Shop pickup'}</small>
      <h2>${safe(o.id)}</h2></div>
      <div class="row">${badge('Payment · '+label(o.paymentStatus),o.paymentStatus!=='paid')}${badge(o.verified&&o.status==='paid'?'Stock verified':label(o.status),orderGroup(o)==='attention')}</div>
    </div>
    <div class="columns divide">
      <div class="stack tight">
        <h3>${safe(o.contact.name)} · ${safe(o.contact.phone)}</h3>
        <p>${safe(d?[d.addressLine,d.locality,d.city,d.pin].join(', '):o.pickupAddress)}</p>
        ${o.lines.map(l=>`<div><strong>${l.qty} × ${safe(l.name)}</strong> · ${money(l.price*l.qty)}
            <br><small>${safe(l.sku)} · ${safe(l.specs)}</small></div>`).join('')}
      </div>
      <div class="stack tight"><dl class="ledger">
        <div><dt>Items</dt><dd>${money(o.subtotalPaise)}</dd></div>
        <div><dt>${d?'Delivery':'Shop pickup'}</dt><dd>${money(o.deliveryPaise)}</dd></div>
        <div><dt>${o.refundState==='refunded'?'Refunded':'Order total'}</dt><dd>${money(o.totalPaise)}</dd></div>
      </dl>
      ${d?'<small>Shop pays the courier. Nothing due to the rider.</small>':''}
      </div>
    </div>
    ${p?`<div class="note stack tight">
      <strong>Porter · ${safe(label(p.state))} · Attempt ${p.attempt} · ${p.source==='manual'?'Entered by staff':'Simulation'}</strong>
      ${p.bookingRef?`<span>${safe(p.bookingRef)} · ${when(p.confirmedAt)}</span>`:'<span>No booking confirmation yet.</span>'}
      ${p.tracking?`<span>Tracking · ${safe(p.tracking)}</span>`:''}
    </div>`:''}
    ${o.evidence?`<p class="note warm">Staff note · ${safe(o.evidence)}</p>`:''}
    <p><strong>Customer sees</strong> · ${safe(o.customerUpdate)}</p>
    ${o.actions.length?`<div class="row actions">${o.actions.map((a,j)=>btn('action-'+a,actionNames[a],a==='REQUEST_REFUND'?'warn':j?'quiet':'',i)).join('')}</div>`:''}
    <details class="divide"><summary>Order history</summary>
      <div class="stack tight">
        ${o.history.map(h=>`<p>${when(h.occurredAt)} · ${safe(label(h.status))}</p>`).join('')}
        ${(o.attempts||[]).map(a=>`<p>Attempt ${a.attempt} · ${safe(label(a.state))} · ${safe(a.bookingRef||'No reference')}</p>`).join('')}
      </div>
    </details>
  </article>`
}
function orderAction(i,a) {
  const o=records[i]
  const contents={
    VERIFY_STOCK:`<p>Payment received · ${money(o.totalPaise)} in test mode</p>
      ${o.lines.map(l=>`<p>${l.qty} × ${safe(l.name)} · ${safe(l.specs)}</p>`).join('')}
      ${check('confirmed','I checked the payment and all items are available.',false,'required')}`,
    PACK:'<p>Confirm the parcel is packed and labelled. You can arrange handover next.</p>',
    READY:'<p>Confirm this order is ready at the shop.</p>',
    COLLECT:'<p>Confirm the customer collected this order.</p>',
    REQUEST_PORTER:`<p>From · ${safe(o.pickupAddress)}</p><p>To · ${safe(o.contact.name)} · ${safe(o.contact.phone)}</p>
      <p>${safe([o.destination?.addressLine,o.destination?.locality,o.destination?.city,o.destination?.pin].join(', '))}</p>
      <p class="note">Demo only. No details will leave this computer. The shop covers delivery. A separate confirmation is needed before pickup.</p>`,
    SAVE_BOOKING:`<p>Use a test reference. This records a staff entry only and does not contact Porter.</p>
      ${field('bookingRef','Booking reference','','required minlength="2" maxlength="80"')}
      ${field('tracking','Tracking link (optional)','','type="url" maxlength="1000"')}`,
    CONFIRM_PORTER:'<p>Generate a demo booking reference. The parcel stays with the shop until pickup.</p>',
    PORTER_DECLINED:'<p>The order will stay open for a new booking.</p>',
    RIDER_CANCELLED:'<p>Confirm the parcel is still at the shop. You can rebook without charging the customer.</p>',
    PARCEL_COLLECTED:'<p>Confirm the rider picked up the parcel.</p>',
    ARRIVED:'<p>Confirm the rider reached the delivery address.</p>',
    DELIVER:'<p>Confirm the customer has received the parcel.</p>',
    DELIVERY_FAILED:area('evidence','Where is the parcel and who has it?','','required maxlength="500"')+'<small>Staff note only. Arrange its return next.</small>',
    REQUEST_RETURN:'<p>Confirm you arranged for the parcel to come back to the shop.</p>',
    RETURN_TO_SHOP:'<p>Confirm the parcel is physically back at the shop. Inspect the items before refunding or packing again.</p>',
    REQUEST_REFUND:`<p class="note warm">Refund ${money(o.totalPaise)} in test mode, including ${money(o.deliveryPaise)} for ${o.method==='delivery'?'delivery':'pickup'}.</p>
      ${area('evidence','Reason for refund','','required maxlength="500"')}
      <h3>Unavailable or damaged units</h3>
      <p>Enter the quantity that cannot go back into stock. Enter 0 if all units are sellable.</p>
      ${o.lines.map((l,k)=>field('damaged'+k,safe(l.name)+' · out of '+l.qty,'',`type="number" min="0" max="${l.qty}" step="1" required inputmode="numeric"`)).join('')}`
  }
  modal(actionNames[a],`<strong>${safe(o.id)}</strong>${contents[a]}`,'order',
    a==='REQUEST_REFUND'?'Confirm full refund':a==='VERIFY_STOCK'?'Confirm checks':actionNames[a],i,a,a==='REQUEST_REFUND'?'warn':'')
}
async function applyAction(o,a,f){
  const payload={}
  if(a==='VERIFY_STOCK')payload.confirmed=!!f.confirmed
  if(a==='SAVE_BOOKING')Object.assign(payload,{bookingRef:f.bookingRef,tracking:f.tracking})
  if(f.evidence)payload.evidence=f.evidence
  if(a==='REQUEST_REFUND')payload.damaged=Object.fromEntries(o.lines.map((l,k)=>[l.sku,number(f['damaged'+k])]))
  await api('/staff/orders/'+encodeURIComponent(o.id)+'/actions','POST',{expectedVersion:o.version,action:a,payload})
  return 'Demo order updated.'
}


function showMessages({enquiries}){
  records=enquiries
  desk.innerHTML=lead('Messages')+(records.length?`<div id="threads" class="stack"></div>`:
    empty('No messages yet','Questions from the storefront will appear here. Send replies straight to the customer’s browser.'))
  if (records.length) showThreads()
}
function showThreads() {
  $('#threads').innerHTML=paged(records.map((_,i)=>i),i=>{
    const t=records[i]
    return `<article class="record stack">
      <div class="between"><h2>${safe(t.subject)}</h2>
      ${t.orderId?badge(t.orderId):''}${t.messages.at(-1)?.from==='customer'?badge('Needs reply',true):badge('Replied')}</div>
      ${t.messages.map(m=>`<div class="chat ${m.from==='shop'?'shop':''}"><small>${m.from==='shop'?'Shop':'Customer'} · ${when(m.at)}</small>${safe(m.text)}</div>`).join('')}
      <form class="stack" data-i="${i}" data-save="reply">
        ${area('text','Your reply','','required maxlength="2000"')}<div><button>Send reply</button></div>
      </form>
    </article>`
  })
}
function showSetup({settings:s,zones:list}) {
  zones=list
  const keys={pickupAddress:'pickup address',pickupHours:'hours',shopContact:'contact',whatsappNumber:'WhatsApp number',policyDelivery:'delivery policy',policyReturns:'return policy',policyPrivacy:'privacy policy',gstVerified:'GST review'}
  const missing=Object.entries(keys).filter(([k])=>!s[k]).map(([,v])=>v)
  desk.innerHTML=lead('Settings')+`<div class="columns">
    <form class="panel stack" data-save="settings">
      <h2>Shop details</h2>
      ${missing.length?`<p class="note warm">To verify · ${missing.join(', ')}</p>`:''}
      ${field('pickupAddress','Pickup address',s.pickupAddress)}
      ${field('pickupHours','Pickup hours',s.pickupHours)}
      ${field('shopContact','Shop contact',s.shopContact)}
      ${field('whatsappNumber','WhatsApp with country code',s.whatsappNumber,'type="tel"')}
      <details class="stage"><summary>Shop policies and GST</summary><div class="stack">
        ${area('policyDelivery','Delivery',s.policyDelivery)}
        ${area('policyReturns','Returns and refunds',s.policyReturns)}
        ${area('policyPrivacy','Privacy',s.policyPrivacy)}
        ${check('gstVerified','Our CA has checked GST and invoicing.',s.gstVerified)}
      </div></details>
      <button>Save settings</button>
    </form>
    <section class="panel stack">
      <div class="between"><h2>Local delivery</h2>${btn('zone',icon('plus')+' Add zone','')}</div>
      <p>One locality per PIN. The city, locality and PIN must match at checkout. Set a fee from an actual Porter quote.</p>
      ${list.length?list.map((z,i)=>`<div class="stack divide">
        <div class="between"><h3>${safe(z.locality)}, ${safe(z.city)} ${safe(z.pin)}</h3>
        <strong>${money(z.fee)}</strong></div><p>Quote · ${safe(z.reference)}</p>
        <div class="row actions">${btn('zone','Edit','quiet',i)}${btn('delete-zone','Remove','warn',i)}</div>
      </div>`).join(''):'<div class="note warm">No zones yet. Only pickup is available.</div>'}
    </section>
    </div>
    <div id="security"></div>`
  document.dispatchEvent(new CustomEvent('shop:settings'))
}
function zone(i){
  const z=zones[i]||{}
  modal(z.pin?'Edit zone':'Add zone',`
    ${field('pin','PIN code',z.pin,`inputmode="numeric" pattern="[1-9][0-9]{5}" required ${z.pin?'readonly':''}`)}
    ${field('city','City',z.city,'required')}
    ${field('locality','Locality',z.locality,'required')}
    ${field('fee','Delivery charge (₹)',z.fee==null?'':(z.fee/100).toFixed(2),'type="number" min=".01" step=".01" required inputmode="decimal"')}
    ${field('reference','Porter quote reference',z.reference,'required')}
  `,'zone','Save zone',i)
}
async function apply(form){
  const {save,extra,i}=form.dataset
  const r=records[i], f=Object.fromEntries(new FormData(form))
  if(save==='login'){
    staff=(await api('/staff/session','POST',f)).authenticated
    return
  }
  if(save==='settings'){
    await api('/staff/setup','POST',{...f,gstVerified:!!f.gstVerified})
    return 'Shop settings saved.'
  }
  if(save==='zone'){
    if(i===''&&zones.some(z=>z.pin===f.pin))throw Error('This PIN already has a zone. Edit the existing zone instead.')
    await api('/staff/zones','POST',{...f,fee:paise(f.fee)})
    return 'Delivery zone saved.'
  }
  if(save==='delete-zone'){
    await api('/staff/zones/'+zones[i].pin,'DELETE')
    return 'Delivery zone removed.'
  }
  if(save==='reply'){
    await api('/staff/enquiries/'+encodeURIComponent(r.id),'POST',f)
    return 'Reply sent.'
  }
  if(save==='product'){
    const result=await saveProduct(f,r)
    if(i==='') clearDraft()
    return result
  }
  if(save==='stock-change'){
    await patch(r,extra,f.reason,number(f.value))
    return 'Stock updated.'
  }
  if(save==='bulk')return bulkUpdate(extra,f.reason)
  if(save==='order')return applyAction(r,extra,f)
}
function patch(r,action,reason,value) {
  return api('/staff/variants/'+encodeURIComponent(r.sku),'PATCH',{expectedRevision:r.revision,action,reason,value})
}
let busy=false
document.addEventListener('submit',async e=>{
  if(!e.target.dataset.save)return
  e.preventDefault()
  if (busy)return
  const form=e.target
  busy=true
  if(e.submitter)e.submitter.disabled=true
  try{
    const message=await apply(form)
    await render()
    if(message)toast(message)
  }catch(error){problem(error)}
  finally{busy=false;if(e.submitter)e.submitter.disabled=false}
})
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-do]')
  if(!b||busy)return
  const {do:action,i}=b.dataset
  try{
    if(action.startsWith('action-'))return orderAction(i,action.slice(7))
    switch(action){
      case 'close':sheet.close(); break
      case 'logout':
        await api('/staff/session','DELETE')
        clearDraft()
        staff=false
        await render()
        break
      case 'guide':modal('Shop guide',guide);break
      case 'refresh':await render();break
      case 'add':editor('');break
      case 'edit':editor(i);break
      case 'pause':case 'count':stockChange(i,action==='count');break
      case 'zone':zone(i);break
      case 'delete-zone':modal('Remove zone?',`<p>Local delivery will stop for ${safe(zones[i].locality)} (${zones[i].pin}).</p>`,'delete-zone','Remove zone',i,'','warn');break
      case 'remove-photo':
        photo=''
        $('#picture').removeAttribute('src')
        $('#preview').hidden=true
        sheet.querySelector('input[type=file]').value=''
        break
      case 'next':case 'prev':
        cursor+=action==='next'?1:-1
        if(page==='messages')showThreads();else filterList()
        desk.scrollIntoView()
        break
      case 'discard':clearDraft();sheet.close();editor('');break
      case 'bulk-pause':case 'bulk-resume':bulkModal(action==='bulk-pause');break
    }
  }catch(error){problem(error)}
})
window.addEventListener('hashchange',render)
api('/staff/session').then(session=>{
  staff=session.authenticated
  return render()
}).catch(error=>{login();problem(error)})


function paged(ids,draw){
  const size=8, max=Math.ceil(ids.length/size)
  cursor=Math.max(0,Math.min(cursor,max-1))
  return ids.slice(cursor*size,(cursor+1)*size).map(draw).join('')+(max>1?`<div class="between">
    <span>Page ${cursor+1} of ${max}</span>
    <div class="row">${cursor>0?btn('prev','Previous'):''}${cursor<max-1?btn('next','Next'):''}</div>
  </div>`:'')
}
function bulkModal(pause){
  const n=[...selected].filter(i=>records[i].paused===!pause).length
  if(!n)return toast('No selected items need that change.')
  const title=pause?'Pause sales':'Resume sales'
  modal(title,`<p>Apply this change to ${n} selected listing(s). This updates the storefront immediately.</p>${field('reason','Reason','','required')}`,
    'bulk',title,'',pause?'PAUSE_SALES':'RESUME_SALES')
}
async function bulkUpdate(action,reason){
  let done=0, failed=0
  for(const i of selected){
    const r=records[i]
    if(r.paused===(action==='PAUSE_SALES'))continue
    try{await patch(r,action,reason);done++}
    catch{failed++}
  }
  return done+' updated.'+(failed?' '+failed+' failed. Review the list before retrying.':'')
}
desk.addEventListener('change',e=>{
  if(e.target.name!=='selection')return
  const i=+e.target.value
  if(e.target.checked)selected.add(i);else selected.delete(i)
  $('#bulk').hidden=!selected.size
  $('#picked').textContent=selected.size+' selected'
})
const draftKey='suraj-new-product-v1'
function clearDraft(){try{sessionStorage.removeItem(draftKey)}catch{}}
function getDraft(){
  try{return JSON.parse(sessionStorage.getItem(draftKey))||null}catch{return null}
}
sheet.addEventListener('input',e=>{
  const form=e.target.form
  if(form?.dataset.save!=='product'||form.dataset.i!==''||e.target.type==='file')return
  const values=Object.fromEntries(new FormData(form))
  delete values.upload
  delete values.checked
  try{
    sessionStorage.setItem(draftKey,JSON.stringify(values))
    $('#autosave').textContent='Text saved in this tab. Reattach any photo before saving.'
    sheet.querySelector('[data-do="discard"]').hidden=false
  }catch{$('#autosave').textContent='This tab cannot save changes. Save a draft before closing.'}
})
document.addEventListener('keydown',e=>{
  if(!staff||e.ctrlKey||e.altKey||e.metaKey||e.target.closest('input,textarea,select,button,[contenteditable]')||sheet.open)return
  if(e.key==='/'&&$('#search')){e.preventDefault();$('#search').focus()}
  if(e.key==='n'&&page==='stock'){e.preventDefault();editor('')}
})
