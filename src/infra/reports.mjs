// One-way private test reports. Only these columns may leave the shop.
import { createInventory } from '../store/inventory.mjs'
import { previewDocs } from './preview-state.mjs'
import { deliveryApproved } from '../domain/catalog.mjs'

const ist = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})
const title = status => status.replaceAll('_', ' ')
export function shopReports({revision, state}, now = Date.now()) {
  const docs = previewDocs(state.entries)
  const inventory = createInventory(docs)
  const orders = docs.all('order')
  const products = docs.all('variant').map(inventory.stock)
  const status = p => p.gaps.length ? 'Draft' : p.paused ? 'Paused' : !p.available ? 'Out of stock'
    : deliveryApproved(p.data) ? 'Available' : 'Enquiry only'
  const sum = key => orders.filter(o => o.paymentStatus === key).reduce((n,o) => n+o.totalPaise,0) / 100
  return {
    Summary: [
      ['Sync status','Test data only'], ['Updated (IST)',ist.format(now)], ['Source revision',revision],
      ['Total orders',orders.length], ['Delivered',orders.filter(o=>o.status==='delivered').length],
      ['Paid, excluding refunds (₹)',sum('paid')], ['Refunded (₹)',sum('refunded')],
      ['Draft products',products.filter(p=>p.gaps.length).length],
      ['Out of stock',products.filter(p=>status(p)==='Out of stock').length],
    ],
    Orders: orders.map(o=>[o.id,ist.format(new Date(o.createdAt)),title(o.status),title(o.paymentStatus),
      o.lines.map(l=>l.qty+' × '+l.name+' ('+l.sku+')').join('\n'),
      o.subtotalPaise/100,o.deliveryPaise/100,o.totalPaise/100]),
    Stock: products.map(p=>[p.sku,p.data.name,p.data.category,p.data.count,p.reserved,p.available,status(p)]),
  }
}

// Explicit stringValue keeps text beginning with "=" from running as a formula.
function toCell(value) {
  if (value == null) return {}
  return { userEnteredValue: typeof value==='number' ? {numberValue:value} : {stringValue:value} }
}
export function reportBatch(tabs,reports) {
  const requests=[]
  for(const [name,rows] of Object.entries(reports)) {
    const tab=tabs.find(t=>t.properties.title===name)?.properties
    const width={Summary:2,Orders:8,Stock:7}[name]
    if(!tab || tab.gridProperties.columnCount < width) throw Error('Check report tabs')
    if(tab.gridProperties.rowCount < rows.length+1) {
      requests.push({appendDimension:{sheetId:tab.sheetId,dimension:'ROWS',length:rows.length+1-tab.gridProperties.rowCount}})
    }
    // Replace only the data rows of these dedicated columns, preserving the header and formatting.
    requests.push({updateCells:{
      range:{sheetId:tab.sheetId,startRowIndex:1,startColumnIndex:0,endColumnIndex:width},
      fields:'userEnteredValue', rows:rows.map(row=>({values:row.map(toCell)})),
    }})
  }
  const body=JSON.stringify({requests})
  if(Buffer.byteLength(body)>1_900_000)throw Error('Report too large')
  return body
}

export function reportingEnabled(env) {
  return env.SHOP_MODE==='connected' && /^[a-zA-Z0-9_-]{20,120}$/.test(env.SHOP_SHEET_ID || '') &&
    Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_PRIVATE_KEY)
}

export async function syncReports(env,db,fetcher=fetch,authorize=accessToken) {
  if(!reportingEnabled(env))return
  const token=await authorize(env)
  const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+env.SHOP_SHEET_ID
  async function send(suffix,body) {
    const res=await fetcher(endpoint+suffix,{
      method:body?'POST':'GET', signal:AbortSignal.timeout(6000), redirect:'error',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},body,
    })
    if(!res.ok)throw Error('Report update unavailable')
    return res.json()
  }
  const {sheets}=await send('?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))')
  const snapshot=await db.read()
  await send(':batchUpdate',reportBatch(sheets,shopReports(snapshot)))
}

async function accessToken(env) {
  const {JWT}=await import('google-auth-library')
  const client=new JWT({
    email:env.GOOGLE_SERVICE_ACCOUNT_EMAIL, key:env.GOOGLE_PRIVATE_KEY.replaceAll('\\n','\n'),
    scopes:['https://www.googleapis.com/auth/spreadsheets'],
  })
  const {token}=await client.getAccessToken()
  if(!token)throw Error('Report credentials unavailable')
  return token
}
