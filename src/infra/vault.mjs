import {createCipheriv,createDecipheriv,randomBytes,timingSafeEqual,createHmac} from 'node:crypto'
import * as crypto from 'node:crypto'
import {promisify} from 'node:util'
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'

const passwordHash=(message,nonce)=>promisify(crypto.argon2)('argon2id',{message,nonce,parallelism:1,tagLength:32,memory:19456,passes:3})
const save=(file,str)=>writeFileSync(file,str,{mode:0o600,flag:'wx'})
export function codec(key){
  function seal(context,value){
    const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce)
    cipher.setAAD(Buffer.from(context))
    const body=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
    return Buffer.concat([nonce,cipher.getAuthTag(),body]).toString('base64')
  }
  function open(context,value){
    const b=Buffer.from(value,'base64')
    const c=createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
    c.setAAD(Buffer.from(context))
    c.setAuthTag(b.subarray(12,28))
    return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString())
  }
  return {seal,open}
}
export async function vault(dir){
  mkdirSync(dir,{recursive:true,mode:0o700})
  const keyFile=join(dir,'vault.key'),authFile=join(dir,'owner.json')
  if(!existsSync(keyFile)){
    if(existsSync(join(dir,'shop.sqlite')))throw Error('Restore vault.key before opening this database.')
    save(keyFile,randomBytes(32))
  }
  const key=readFileSync(keyFile)
  if(!existsSync(authFile)){
    const secret=randomBytes(18).toString('base64url'),salt=randomBytes(16)
    const hash=await passwordHash(secret,salt)
    save(join(dir,'staff.txt'),'Owner ID  owner\nPassword  '+secret+'\nSave in your password manager and remove this file.\n')
    save(authFile,JSON.stringify({salt:salt.toString('hex'),hash:hash.toString('hex')}))
  }
  const owner=JSON.parse(readFileSync(authFile))
  return credentials(key,owner)
}
export function credentials(key,owner){
  if(key.length!==32||!/^([0-9a-f]{32})$/.test(owner.salt)||!/^([0-9a-f]{64})$/.test(owner.hash))throw Error('Check the shop credentials')
  const verify=async(name,password)=>{
    const valid=typeof password==='string'&&password.length<=256
    const result=await passwordHash(valid?password:'',Buffer.from(owner.salt,'hex'))
    return timingSafeEqual(result,Buffer.from(owner.hash,'hex'))&&valid&&name==='owner'
  }
  const sign=sessionSigner(key)
  return {verify,sign,key}
}
export function sessionSigner(key){
  return data=>createHmac('sha256',key).update('shop-session:'+data).digest('hex')
}
