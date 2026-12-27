import {api,esc,money} from './common.js'

const admin=!!document.getElementById('desk')
const commands=admin?
  {orders:'Orders',stock:'Stock & products',messages:'Messages',setup:'Shop settings'}:
  {tour:'Practise an order',paint:'Paint',plumbing:'Plumbing',electrical:'Electrical',cart:'Basket',orders:'Track an order',pin:'Check delivery PIN',messages:'Message the shop',contact:'Pickup address',policies:'Delivery, returns & privacy'}
function shortcuts(){
  if(document.querySelector('dialog[open]'))return
  const d=document.createElement('dialog')
  d.className='palette'
  d.setAttribute('aria-label','Quick actions')
  d.innerHTML='<input type="search" placeholder="Go to…" aria-label="Find an action"><section></section><button type="button">Close</button>'
  document.body.append(d)
  const input=d.querySelector('input'),list=d.querySelector('section')
  d.addEventListener('close',()=>d.remove())
  d.querySelector('button').onclick=()=>d.close()
  function draw(){
    list.replaceChildren()
    for(const [key,text] of Object.entries(commands)){
      if(!text.toLowerCase().includes(input.value.trim().toLowerCase()))continue
      const b=document.createElement('button')
      b.textContent=text
      b.onclick=()=>{
        d.close()
        if(location.hash==='#'+key)window.dispatchEvent(new Event('hashchange'))
        else location.hash=key
      }
      list.append(b)
    }
    if(!list.childElementCount)list.textContent='No matching action.'
  }
  input.oninput=draw
  input.onkeydown=e=>{if(e.key==='Enter')list.firstElementChild?.click();if(e.key==='ArrowDown')list.firstElementChild?.focus()}
  draw();d.showModal();input.focus()
}
window.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();shortcuts()}
})
const shortcut=document.createElement('button')
shortcut.className='jump'
shortcut.textContent='Quick actions · ⌘ / Ctrl K'
shortcut.onclick=shortcuts
document.querySelector(admin?'header .tools':'.preview .wrap').append(shortcut)
document.addEventListener('pointerover',e=>{
  const b=e.target.closest('button')
  if(b&&!b.title)b.title=b.getAttribute('aria-label')||b.textContent.trim()
})
function margin(target){
  const box=document.createElement('details')
  box.className='panel stack cost'
  const names=['Product revenue','Delivery collected','Cost of goods','Packing cost','Payment fee','Porter quote']
  box.innerHTML='<summary>Check order margin</summary><p>Enter rupees for one test basket. This estimate excludes tax and overheads. Nothing is saved.</p>'+
    names.map(n=>'<label>'+n+' (₹)<input type="number" inputmode="decimal" min="0" max="10000000" step=".01" required></label>').join('')+'<output aria-live="polite">Enter all six amounts.</output>'
  box.oninput=()=>{
    const fields=[...box.querySelectorAll('input')]
    const complete=fields.every(f=>f.validity.valid)
    box.querySelector('output').textContent=complete?'Remaining after costs  '+money(fields.reduce((sum,f,i)=>sum+(i<2?1:-1)*Math.round(f.valueAsNumber*100),0)):'Enter all six amounts in rupees.'
  }
  target.append(box)
}
async function security(){
  const target=document.getElementById('security')
  if(!target)return
  target.replaceChildren()
  margin(target)
  const panel=document.createElement('section')
  panel.className='panel stack'
  target.append(panel)
  try{
    const [{devices,p95},{events}]=await Promise.all([api('/staff/devices'),api('/staff/audit')])
    const time=s=>new Date(s).toLocaleString('en-IN')
    panel.innerHTML='<h2>Signed-in devices</h2>'+devices.map(d=>'<div class="divide"><strong>'+ (d.current?'This device':'Other device')+'</strong><p>'+esc(d.agent)+'</p><small>'+time(d.at)+' · '+esc(d.id.slice(0,8))+'</small> '+(d.current?'':'<button data-revoke="'+esc(d.id)+'">Sign out device</button>')+'</div>').join('')+
      '<details><summary>Recent activity</summary><p>Local response time · p95 '+esc(p95)+' ms</p><button data-download>Download activity</button>'+
      events.map(e=>'<p>'+esc(e.event)+' '+esc(e.ref)+'<br><small>'+time(e.at)+' · '+esc(e.actor)+'</small></p>').join('')+'</details><p role="alert"></p>'
    panel.onclick=async e=>{
      try{
        if(e.target.dataset.revoke){await api('/staff/devices/'+e.target.dataset.revoke,'DELETE');await security()}
        if(e.target.hasAttribute('data-download'))location.assign((await api('/staff/audit-link')).url)
      }catch(err){panel.querySelector('[role=alert]').textContent=err.message}
    }
  }catch(err){panel.textContent=err.message}
}
if(admin){
  document.addEventListener('shop:settings',security)
  if(document.getElementById('security'))security()
}
