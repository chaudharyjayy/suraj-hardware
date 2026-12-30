import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestProduct } from '../src/infra/suggestions.mjs'
test('Label assistance never guesses missing data or approves a sale', async()=>{
  const env={SHOP_GEMINI_ENABLED:'true',GEMINI_API_KEY:'fixture'}
  const offline=()=>assert.fail('Unexpected request')
  await assert.rejects(suggestProduct('Brush',{},offline),{status:503})
  await assert.rejects(suggestProduct('Contact 9876543210',env,offline),{status:400})
  const note='Brush 20 mm'
  const result=await suggestProduct(note,env,async(url,req)=>{
    assert.equal(new URL(url).host,'generativelanguage.googleapis.com')
    assert.equal(JSON.parse(req.body).contents[0].parts[0].text,note)
    const text=JSON.stringify({name:'Brush',specification:'20 mm',pack:'Invented',count:50,price:500,checked:true})
    return Response.json({candidates:[{content:{parts:[{text}]}}]})
  })
  assert.deepEqual(result.suggestions,{name:'Brush',specification:'20 mm'})
})
