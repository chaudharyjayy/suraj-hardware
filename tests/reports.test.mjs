import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shopReports, syncReports } from '../src/infra/reports.mjs'
const entry={id:'DEMO-123',createdAt:'2026-12-30T00:00:00Z',status:'new',paymentStatus:'unpaid',
  subtotalPaise:2450,deliveryPaise:500,totalPaise:2950,lines:[{sku:'S',qty:1,name:'Brush'}],
  contact:{name:'Customer Secret',phone:'9876543210'},destination:{addressLine:'Secret Road'}}
const snapshot={revision:2,state:{entries:[['order/1',entry],['variant/S',{sku:'S',gaps:[],data:{count:3,category:'paint',name:'=1+1'}}],
  ['variant/D',{sku:'D',gaps:['stock'],data:{count:null,name:'Primer',category:'paint'}}],['replay/1',{token:'secret-token'}]]}}
test('Sheets export keeps unknown stock empty, subtracts holds, excludes contact details and treats formulas as text',async()=>{
  const reports=shopReports(snapshot)
  assert.deepEqual(reports.Stock[0].slice(3),[null,0,null,'Draft'])
  assert.deepEqual(reports.Stock[1].slice(3,6),[3,1,2])
  assert.deepEqual(reports.Orders[0].slice(5),[24.5,5,29.5])
  const sheets=Object.keys(reports).map((title,sheetId)=>({properties:{title,sheetId,gridProperties:{columnCount:10,rowCount:30}}}))
  let called=0
  const mock=async (url,options)=>{
    called++
    assert.equal(new URL(url).host,'sheets.googleapis.com')
    if(!options.body)return Response.json({sheets})
    assert.doesNotMatch(options.body,/Secret|9876543210|secret-token|formulaValue/)
    assert.match(options.body,/"stringValue":"=1\+1"/)
    assert.equal(JSON.parse(options.body).requests.length,3)
    return Response.json({})
  }
  await syncReports({},null,mock,()=>assert.fail())
  await syncReports({SHOP_MODE:'connected',SHOP_SHEET_ID:'a'.repeat(25),GOOGLE_PRIVATE_KEY:'test',
    GOOGLE_SERVICE_ACCOUNT_EMAIL:'test@example.invalid'},{read:()=>snapshot},mock,()=> 'test')
  assert.equal(called,2)
})
