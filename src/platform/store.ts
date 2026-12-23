import {createHash,createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual,scrypt} from 'node:crypto'
import {all,type Database,type DB} from './db.ts'
export {all,one,type Database,type DB,type Row} from './db.ts'

export class Fault extends Error{
 constructor(readonly status:number,message:string,readonly code?:string){super(message)}
}
export function requireThat(value:unknown,status=404,message='Record unavailable',code?:string):asserts value{
 if(!value)throw new Fault(status,message,code)
}
export const token=()=>randomBytes(32).toString('hex')
export const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex')
export const mac=(key:string,ts:string,id:string,b:Buffer)=>createHmac('sha256',key).update(ts+'.'+id+'.').update(b).digest('hex')
export const equal=(a:string,b:string)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
// Password hashing is memory hard. Two at a time keeps a small host responsive.
let active=0
const waiting:(()=>void)[]=[]
export async function password(value:string,salt:string){
 requireThat(waiting.length<20,503,'Busy. Try again shortly.','busy')
 if(active>=2)await new Promise<void>(ok=>waiting.push(ok))
 active++
 try{return await new Promise<string>((ok,no)=>scrypt(value,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},(e,k)=>e?no(e):ok('n15:'+k.toString('hex'))))}
 finally{active--;waiting.shift()?.()}
}
// Verifiers written before the cost increase stay valid until the next password change.
export async function passwordMatches(value:string,salt:string,verifier:string){
 if(verifier.startsWith('n15:'))return equal(await password(value,salt),verifier)
 const old=await new Promise<Buffer>((ok,no)=>scrypt(value,salt,64,(e,k)=>e?no(e):ok(k)))
 return equal(old.toString('hex'),verifier)
}
export type Key={id:string,key:Buffer}
// The first key seals new values. The rest only open older ones.
export function vault(input:Buffer|Key[]){
 const keys=Buffer.isBuffer(input)?[{id:'1',key:input}]:input
 requireThat(keys.length&&new Set(keys.map(k=>k.id)).size===keys.length&&keys.every(k=>k.key.length===32&&/^[a-z0-9]{1,16}$/.test(k.id)),500,'Expected unique 32-byte encryption keys')
 const decrypt=(key:Buffer,scope:string,data:string)=>{
  const raw=Buffer.from(data,'base64'),cipher=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12),{authTagLength:16})
  cipher.setAAD(Buffer.from(scope));cipher.setAuthTag(raw.subarray(-16))
  return Buffer.concat([cipher.update(raw.subarray(12,-16)),cipher.final()])
 }
 return {
  seal(scope:string,plain:Buffer){
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keys[0].key,iv,{authTagLength:16})
   cipher.setAAD(Buffer.from(scope))
   return keys[0].id+':'+Buffer.concat([iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]).toString('base64')
  },
  open(scope:string,data:string){
   const at=data.indexOf(':')
   if(at>0){
    const key=keys.find(k=>k.id===data.slice(0,at))
    if(!key)throw Error('Unknown encryption key')
    return decrypt(key.key,scope,data.slice(at+1))
   }
   // Values from schema version 1 carry no key name. Authentication selects the right key.
   for(const {key} of keys)try{return decrypt(key,scope,data)}catch{/* try the next key */}
   throw Error('Unreadable value')
  },
  current:(data:string)=>data.startsWith(keys[0].id+':')
 }
}
export type Vault=ReturnType<typeof vault>
export function keyring(text:string):Key[]{
 return text.split(',').map(part=>{
  const [id,value]=part.trim().split(':')
  return {id,key:Buffer.from(value??'','base64')}
 })
}
export async function audit(db:DB,space:string|null,actor:string|null,kind:string,ref=''){
 await db.query('insert into ht_log(space,actor,kind,ref) values($1,$2,$3,$4)',[space,actor,kind,ref])
}
// Re-encrypts every stored value under the first key. Safe to repeat after an interruption.
export async function rekey(db:Database,box:Vault){
 let changed=0
 const columns=[['ht_source','secret',':in:','id'],['ht_source','previous',':in:','id'],['ht_dest','secret',':out:','id'],['ht_event','body',':event:','id']]
 for(const [table,column,label,id] of columns)for(;;){
  const n=await db.owner(async t=>{
   const rows=(await all(t,`select space,${id} as id,${column} as value from ${table} where ${column} is not null and ${column} not like $1 limit 200 for update`,box.seal('probe',Buffer.alloc(0)).split(':')[0]+':%'))
   for(const r of rows){
    const scope=r.space+label+r.id
    await t.query(`update ${table} set ${column}=$3 where space=$1 and id=$2`,[r.space,r.id,box.seal(scope,box.open(scope,r.value))])
   }
   return rows.length
  })
  changed+=n
  if(n<200)break
 }
 return changed
}
