"""Build an offline tour from the public templates without reading any owner data."""
import json,re,sys
from pathlib import Path
here=Path(__file__).parent
def read(f):
    return (here/'public'/f).read_text()
def module(name):
    source=(here/'public'/'js'/(name+'.js')).read_text()
    source=re.sub(r'^import .*?$\n?','',source,flags=re.M)
    return re.sub(r'^export ','',source,flags=re.M)
def page(admin):
    name='admin' if admin else 'shop'
    h=read('admin.html' if admin else 'index.html')
    h=re.sub(r'<link rel="stylesheet" href="/(.*?)">',lambda m:'<style>'+read(m[1])+'</style>',h)
    h=re.sub(r'<script type="module".*?</script>','',h)
    h=h.replace('Shop preview','Practice only').replace('Test orders only','No data saved')
    h=h.replace('href="/admin"','href="#" data-go="admin"').replace('href="/"','href="#" data-go="shop"')
    h=h.replace('</head>','<style>[data-do="logout"]{display:none!important}</style></head>')
    modules=['state','ui','order-actions','order-view','product-form','image'] if admin else ['state']
    js='\n'.join(module(m) for m in modules+[name])
    js=js.replace("history.replaceState(null,'',location.pathname+location.search+(hash?'#'+hash:''))","return")
    if not admin:
        js=js.replace("Guest orders are saved on this browser only.","Practice orders disappear when you reload or restart the tour.")
        js=js.replace("Price not set","Illustrative ₹100 · not a real price")
        js=js.replace("Check the item price, delivery fee and total. For a live delivery the shop shares your address with the courier.","Illustrative only: item ₹100 + delivery ₹40 = ₹140. In a live delivery, the shop shares your address with the courier.")
    js=js.replace("Text autosaves in this tab until sign-out.","Practice only. Saving is disabled.").replace("sessionStorage.","sandboxStorage.").replace("localStorage.","sandboxStorage.")
    js=js.replace("Text saved in this tab. Reattach any photo before saving.","Practice only. Saving is disabled.")
    js=js.replace("case 'next':tourStep++;return tour()", """case 'next':
  if (tourStep===4) { parent.begin(practice);return }
  tourStep++;return tour()""")
    if admin:
        js=js.replace('location.hash.slice(1)','tabName')
        js+='''
let tabName='orders'
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="#"]')
 if(!a)return
 e.preventDefault()
 if(a.hash){tabName=a.hash.slice(1);render()}
})'''
    shared='const esc ='+read('js/common.js').split('export const esc =',1)[1].replace('export const','const')
    init="""
const googleSignInButton=()=>'',setupGoogleSignIn=()=>{}
const sandboxStorage={getItem(){return null},setItem(){},removeItem(){}}
const api=(...a)=>parent.offline(...a)
document.addEventListener('click',e=>{const l=e.target.closest('[data-go]');if(l){e.preventDefault();parent.switchView(l.dataset.go)}})
"""
    return h.replace('</body>','<script type="module">'+init+shared+'\n'+js+'</script></body>')
wrapper="""<!doctype html><html lang="en-IN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src 'self' about:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Suraj Hardware · Shop walkthrough</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e6e9e6;font:15px/1.4 system-ui;color:#193e35;display:flex;flex-direction:column;height:100vh;height:100dvh}
aside{background:#fffdf8;border-bottom:1px solid #c8cec8;padding:10px max(10px,3vw);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav{display:flex;gap:6px;flex-wrap:wrap}button{font:600 14px system-ui;background:white;color:#193e35;cursor:pointer;border:1px solid #c3cbc6;border-radius:6px;padding:9px 13px}
button[aria-pressed=true]{color:white;background:#193e35}#start{color:#a0381a;border-color:#a0381a}
iframe{display:block;width:100%;margin:auto;border:0;flex:1;background:white;min-height:0}
#note{max-width:640px}#note strong{color:#a0381a}
#demo-summary{flex-basis:100%;font-size:13px;display:none;gap:8px;flex-wrap:wrap;align-items:center;padding-top:7px;border-top:1px solid #e1e5df}
#demo-summary.active{display:flex}#demo-summary span{padding:4px 8px;background:#edf2eb;border-radius:4px}#demo-summary strong{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#a0381a}
button:focus-visible{outline:3px solid #cc7e26;outline-offset:2px}
@media(max-width:650px){aside{font-size:13px;gap:7px}button{padding:9px;font-size:13px;min-height:40px}#width{display:none}#demo-summary{font-size:12px;gap:4px;padding-top:4px}#demo-summary span{padding:3px 5px}}
</style>
<aside><div id="note" aria-live="polite">Try a practice checkout, then switch sides to pack and dispatch it.</div>
<nav><button id="shop">Customer</button><button id="admin">Shopkeeper</button><button id="start">Start tour</button><button id="width">360 px</button></nav><div id="demo-summary" aria-label="Illustrative order and inventory"></div></aside>
<iframe title="Suraj Hardware practice"></iframe>
<script>
"""
script="""
const frame=document.querySelector('iframe'), promptBar=document.querySelector('#note')
const shop={pickupAddress:'DY Patil College Road, Pune 411047',demo:true}
let demo,side='shop'
// Invented values only for this isolated rehearsal. Never copied into the real ledger.
const sample={startingStock:10,quantity:1,price:10000,fee:4000}
function demoStock(){
 if(!demo)return []
 const item=demo.lines[0]
 const remaining=sample.startingStock-item.qty
 return [{sku:item.sku,revision:1,reserved:0,available:remaining,paused:false,gaps:[],
  reference:'Illustrative inventory only. One practice unit deducted at simulated payment. Nothing is saved.',
  data:{name:item.name,category:demo.category,price:item.price,count:remaining,pack:'1 practice unit',unit:'unit',specification:'Sample only',fulfilment:'local',dry:true,checked:true,approval:'DEMO ONLY'}}]
}
function summary(){
 const el=document.getElementById('demo-summary')
 if(!el)return
 el.className=demo?'active':''
 el.innerHTML=demo?'<strong>Practice only</strong><span>Order '+demo.id+'</span><span>₹100 + ₹40 delivery = ₹140</span><span>Stock: '+sample.startingStock+' → '+demoStock()[0].available+'</span><span>Status: '+demo.status.replaceAll('_',' ')+'</span>':''
}
const guide={
 paid:'Verify payment & stock, then mark packed.',
 porter_pending:'Simulate confirmation. A request on its own is still pending.',
 rider_booked:'Try rider pickup or cancel and rebook.',rebook_needed:'Request Porter again. The customer has already paid.',
 in_transit:'Mark the rider’s arrival.',arrived:'Mark delivered to complete the order.',
 delivered:'Delivered. Open Customer → Orders to see the completed order.',
 delivery_failed:'Request a return.',return_pending:'Confirm return at the shop.',returned:'Check the stock and repack for a second attempt.'
}
function tip(){
 summary()
 if(demo&&side==='admin'){
   if(demo.status==='paid'&&demo.verified){promptBar.textContent='Mark the order packed.';return}
   if(demo.status==='packed'){promptBar.textContent='Request a demo Porter rider, then confirm the booking.';return}
 }
 promptBar.textContent=demo?(side==='admin'?guide[demo.status]||'Practice complete.':'Open Orders → DEMO-001 for the latest status. Choose Shopkeeper to update it.'):'Choose Start tour to practise a purchase. No data is saved.'
}
function begin(kind){
 const at=new Date().toISOString()
 demo={category:kind==='plumbing'?'plumbing':'paint',id:'DEMO-001',createdAt:at,status:'paid',paymentStatus:'paid',verified:false,refundState:'none',version:1,
  contact:{name:'Practice customer',phone:'Demo only'},pickupAddress:shop.pickupAddress,
  destination:{addressLine:'Practice destination',city:'Demo city',locality:'Demo locality',pin:'Demo PIN'},
  method:'delivery',subtotalPaise:sample.price*sample.quantity,deliveryPaise:sample.fee,totalPaise:sample.price*sample.quantity+sample.fee,
  lines:[{name:kind==='plumbing'?'DEMO 001 · Plumbing fitting':'DEMO 001 · Paint brush',sku:'DEMO 001',qty:sample.quantity,price:sample.price,specs:'Illustrative item and price; not a real listing',fulfilment:'local'}],
  history:[{status:'new',occurredAt:at},{status:'paid',occurredAt:at}],attempts:[],porter:null,
  customerUpdate:'Practice payment complete. Waiting for the shop to check stock.'}
 switchView('admin')
}
async function offline(path,method='GET',b){
 if(path==='/config')return shop
 if(path==='/products')return {products:[]}
 if(path==='/staff/session')return {authenticated:true}
 if(path==='/staff/variants')return {variants:demoStock(),drafts:[]}
 if(path==='/staff/setup')return {settings:shop,zones:[]}
 if(path==='/staff/enquiries'||path==='/enquiries')return {enquiries:[]}
 if(path==='/orders'||path==='/staff/orders')return {orders:demo?[{...demo,actions:actions(demo).filter(a=>!['SAVE_BOOKING','REQUEST_REFUND','DELIVERY_FAILED'].includes(a))}]:[]}
 if(path==='/orders/DEMO-001')return demo
 if(path==='/staff/orders/DEMO-001/actions'){
    demo=transition(demo,b.action,b.payload)
    demo.version++
    demo.history.push({status:demo.status,occurredAt:new Date().toISOString()})
    tip();return demo
 }
 throw Error('This is the offline walkthrough. Open the local app for saved changes and checkout.')
}
function switchView(target,tour=false){
 side=target
 for(const k of ['shop','admin'])document.getElementById(k).setAttribute('aria-pressed',String(k===side))
 frame.srcdoc=tour?pages.shop.replace('run(start)','run(async()=>{await start();handle("tour","")})'):pages[side]
 tip()
}
document.getElementById('shop').onclick=()=>switchView('shop')
document.getElementById('admin').onclick=()=>switchView('admin')
document.getElementById('start').onclick=()=>{demo=null;switchView('shop',true)}
document.getElementById('width').onclick=e=>{
 frame.style.maxWidth=frame.style.maxWidth?'':'360px'
 e.target.textContent=frame.style.maxWidth?'Full width':'360 px'
}
frame.addEventListener('load',()=>{
 const doc=frame.contentDocument
 if(!doc||!doc.body)return
 const checkWidth=()=>{
   const root=doc.documentElement
   const dlg=doc.querySelector('dialog[open]')
   const over=root.scrollWidth>root.clientWidth+1 || (dlg && dlg.scrollWidth>dlg.clientWidth+1)
   const button=document.getElementById('width')
   button.title=over?'Content exceeds the available width':'Layout fits the available width'
   button.style.borderColor=over?'#b63818':''
 }
 new ResizeObserver(checkWidth).observe(doc.body)
 new MutationObserver(checkWidth).observe(doc.body,{childList:true,subtree:true})
})
switchView('shop')
"""
dispatch=(here/'src'/'domain'/'dispatch.mjs').read_text().replace('export function','function')
# This isolated rehearsal has no actual destination or fee. Keep those checks intact on the server.
dispatch=dispatch.replace(r'/^\d{6}$/.test(d.pin)',"d.pin==='Demo PIN'")
assert "d.pin==='Demo PIN'" in dispatch
pages=json.dumps(dict(shop=page(False),admin=page(True)),ensure_ascii=False).replace('<','\\u003c')
dest=Path(sys.argv[1]) if len(sys.argv)>1 else here/'Suraj-Walkthrough.html'
dest.write_text(wrapper+'const pages='+pages+'\n'+dispatch+script+'</script></html>')
