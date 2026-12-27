import {readFileSync} from 'fs'
import vm from 'vm'
const nodes=new Map()
const $=id=>{
 if(!nodes.has(id))nodes.set(id,{addEventListener(){},focus(){},showModal(){},scrollIntoView(){}})
 return nodes.get(id)
}
const document={getElementById:$,querySelectorAll(){return []},addEventListener(){},body:{setAttribute(){},removeAttribute(){}}}
const state=readFileSync('public/js/state.js','utf8').replace(/^export /gm,'')
let code=readFileSync('public/js/shop.js','utf8').replace(/^import.*$/gm,'').replace('run(start)','')
const context={document,location:{pathname:'/',search:'',hash:''},history:{replaceState(){}},money:n=>n??'null',label:x=>x,esc:x=>String(x??''),clearTimeout,setTimeout,setInterval(){},addEventListener(){},console}
vm.runInNewContext(state+'\n'+code+`
cfg={pickupAddress:'DEMO'}
products=[{sku:'SH-AABB',name:'DEMO 001',specification:'test',photo:'/api/photo/SH-AABB',purchasable:true,fulfilment:'pickup',price:1},{sku:'SH-AACC',name:'DEMO 002',photo:'/api/photo/SH-AACC',purchasable:true,fulfilment:'local',price:1}]
save();home()
for(const kind of ['paint','plumbing']){
 practice=kind
 for(let i=0;i<(kind==='paint'?6:9);i++){
   tourStep=i;tour()
   if(content.innerHTML.includes('undefined'))throw Error('Tour error')
 }
}
detail(products[0].sku)
cart.set({items:{'SH-AABB':1,'SH-AACC':1}})
basket()
if(!content.innerHTML.includes('disabled'))throw Error('Mixed cart issue')
cart.set({items:{'SH-AACC':1}})
mode='delivery'
basket()
if(!content.innerHTML.includes('addressLine'))throw Error('Delivery address missing')
order({id:'DEMO-0001',method:'delivery',paymentStatus:'paid',status:'rider_booked',lines:[],history:[],porter:{bookingRef:'test',source:'simulated',tracking:'demo',confirmedAt:new Date().toISOString()}})
if(!content.innerHTML.includes('Simulated confirmation'))throw Error('Tracking missing')
console.log('Template checks passed')
`, context)
context.api=async()=>({
  quote:{id:'demo-quote'}, summaryRevision:'demo-revision', status:'eligible', method:'pickup', pickupAddress:'Current demo pickup',
  lines:[{qty:1,sku:'SH-AACC',name:'Updated demo fitting',specs:'Updated demo thread',price:7}],
  subtotalPaise:7,deliveryPaise:0,totalPaise:7
})
await vm.runInNewContext(`
  mode='pickup'
  review({}).then(()=>{
    for(const expected of ['Updated demo fitting','Updated demo thread','Current demo pickup']){
      if(!content.innerHTML.includes(expected))throw Error('Review is stale: '+expected)
    }
    if(content.innerHTML.includes('DEMO 002'))throw Error('Old basket label survived a new quote')
  })
`,context)
vm.runInNewContext(`
 mode='delivery'
 order({id:'DEMO-0002',method:'pickup',paymentStatus:'paid',status:'packed',lines:[],history:[],deliveryPaise:0})
 if(mode!=='delivery'||!content.innerHTML.includes('Shop pickup'))throw Error('Reading an older pickup changed basket delivery')
`,context)

context.FormData=class { *[Symbol.iterator](){yield ['name','Demo']} }
context.api=async(path,method,data)=>{
 if(path!=='/orders'||method!=='POST'||data.quoteId!=='demo-quote'||data.summaryRevision!=='demo-revision'){
   throw Error('Checkout must submit the reviewed quote id and revision')
 }
 return {id:'DEMO-0003',method:'pickup',status:'new',totalPaise:7}
}
await vm.runInNewContext(`
 send({id:'checkout'}).then(()=>{
   if(lines().length||!content.innerHTML.includes('Simulate payment'))throw Error('Checkout did not reach payment')
 })
`,context)
