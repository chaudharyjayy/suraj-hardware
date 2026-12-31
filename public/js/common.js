let csrf = ''
const pending=new Map()
export function api(path,method='GET',body) {
  if(method!=='GET')return request(path,method,body)
  if(!pending.has(path))pending.set(path,request(path,method).finally(()=>pending.delete(path)))
  return pending.get(path)
}
async function request(path,method,body) {
  const headers = {}
  if (method !== 'GET') {
    headers['Content-Type']='application/json'
    headers['Idempotency-Key']=crypto.randomUUID()
    if (csrf && path.startsWith('/staff/')) headers['X-CSRF-Token']=csrf
  }
  let res
  for(let i=0;i<2;i++){
    try{
      res=await fetch('/api'+path,{method,headers,signal:AbortSignal.timeout(10000),body:body===undefined ? undefined : JSON.stringify(body)})
      if(res.status!==503||i===1||method!=='GET')break
    }catch(e){
      if(i===1||method!=='GET')throw Error(method==='GET'?'Connection unavailable. Please retry.':'Connection interrupted. Check for changes before retrying.')
    }
    await new Promise(done=>setTimeout(done,300+Math.random()*200))
  }
  const data=await res.json()
  if (!res.ok) throw new Error(data.message || 'Please try again.')
  if(path==='/staff/session') csrf=data.csrfToken || ''
  return data
}
export const esc = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const money = n => n == null || n === '' ? 'Not set' : '₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2})
export const label = s => String(s??'').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())
