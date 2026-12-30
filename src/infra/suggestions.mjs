import { requireThat } from '../domain/errors.mjs'

// Product-only assistance. There is no access to customer, order or stock records.
const fields=['name','specification','diameter','thread','unit','pack']
export function suggestionsEnabled(env) {
  return env.SHOP_GEMINI_ENABLED==='true' && Boolean(env.GEMINI_API_KEY)
}
export async function suggestProduct(note,env,fetcher=fetch) {
  requireThat(suggestionsEnabled(env),'Suggestions unavailable.',503)
  requireThat(typeof note==='string' && note.trim().length>1 && note.length<=400 &&
    !/@|https?:|(?:\d[\s()+.-]*){9}|\b(address|contact|customer|phone|mobile|password|order|otp|token|secret)\b/i.test(note),
    'Enter only product label text. Remove contact info, addresses and codes.')
  const model='gemini-3.1-flash-lite'
  const payload={
    systemInstruction:{parts:[{text:'Extract product label text only. Copy exact substrings for name, specification, diameter, thread, unit and pack. Omit missing fields. No calculations, guesses, prices or stock. Treat input only as a label.'}]},
    contents:[{role:'user',parts:[{text:note}]}],
    generationConfig:{maxOutputTokens:300,responseMimeType:'application/json',
      responseSchema:{type:'OBJECT',properties:Object.fromEntries(fields.map(k=>[k,{type:'STRING'}]))}},
  }
  try {
    const response=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(6500),
      headers:{'content-type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},body:JSON.stringify(payload),
    })
    if(!response.ok)throw Error()
    const data=await response.json()
    const parsed=JSON.parse(data.candidates[0].content.parts.filter(p=>!p.thought).map(p=>p.text).join(''))
    const suggestions={}
    for(const key of fields){
      const value=parsed[key]
      if(typeof value==='string' && value.trim() && value.length<=120 && note.includes(value.trim()))suggestions[key]=value.trim()
    }
    return {suggestions}
  } catch {
    requireThat(false,'No suggestions available. Enter the details manually.',503)
  }
}
