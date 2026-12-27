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
