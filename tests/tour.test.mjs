import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('Offline walkthrough scripts and handoff for both delivery examples',async t=>{
const dir=mkdtempSync(join(tmpdir(),'suraj-walkthrough-'))
t.after(()=>rmSync(dir,{recursive:true,force:true}))
const file=join(dir,'walkthrough.html')
execFileSync('python3',['make-tour.py',file])
const code=readFileSync(file,'utf8').split('<script>')[1].split('</script>')[0]
const ctx={document:{getElementById(){return {setAttribute(){}}},querySelector(){return {style:{},addEventListener(){}}}},console,structuredClone,assert}
await vm.runInNewContext(code+`
for(const html of [pages.admin,pages.shop]){
  new Function(html.split('<script type="module">')[1].split('</script>')[0])
  assert.ok(html.includes('width=device-width'))
  assert.ok(html.includes('@media(max-width:'))
}
;(async()=>{
 switchView('shop',true)
 assert.ok(frame.srcdoc.includes('await start();handle("tour"'))
 begin('plumbing')
 assert.equal(demo.totalPaise,14000)
 assert.equal(demo.subtotalPaise + demo.deliveryPaise,demo.totalPaise)
 assert.equal((await offline('/staff/variants')).variants[0].data.count,9)
 assert.equal((await offline('/products')).products.length,0)
 for(const action of ['VERIFY_STOCK','PACK','REQUEST_PORTER','CONFIRM_PORTER','RIDER_CANCELLED','REQUEST_PORTER','CONFIRM_PORTER','PARCEL_COLLECTED','ARRIVED','DELIVER'])await offline('/staff/orders/DEMO-001/actions','POST',{action,payload:{confirmed:true}})
 assert.equal(demo.status,'delivered')
 assert.equal((await offline('/staff/variants')).variants[0].available,9)
 demo=null
 assert.equal((await offline('/staff/variants')).variants.length,0)
 begin('paint')
 assert.equal(demo.method,'delivery')
 assert.match(demo.lines[0].name,/Paint brush/)
 assert.doesNotMatch(pages.shop,/Free shop pickup|data-act="pickup"/i)
 assert.ok(pages.shop.includes('parent.begin(practice)'))
 assert.ok(pages.shop.includes('Practice orders disappear when you reload or restart the tour.'))
 assert.doesNotMatch(pages.shop,/Guest orders are saved on this browser only/)
 for(const action of ['VERIFY_STOCK','PACK','REQUEST_PORTER','CONFIRM_PORTER','PARCEL_COLLECTED','ARRIVED','DELIVER']){
   await offline('/staff/orders/DEMO-001/actions','POST',{action,payload:{confirmed:true}})
   if(action==='PACK')assert.match(promptBar.textContent,/Porter/)
 }
 assert.equal(demo.status,'delivered')
})()`,ctx)
})
