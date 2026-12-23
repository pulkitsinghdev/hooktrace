import {createHmac} from 'node:crypto'
import {equal,requireThat} from './store.ts'

export const providers=['generic','github','stripe'] as const
export type Provider=typeof providers[number]
export type Inbound={header:(name:string)=>string|undefined,body:Buffer,now?:number}
// time is absent when the provider does not sign a timestamp.
export type Envelope={external:string,kind:string,time?:number}
const hex=/^[a-f0-9]{64}$/
const sha256=(key:string,...parts:(string|Buffer)[])=>{const h=createHmac('sha256',key);for(const p of parts)h.update(p);return h.digest('hex')}
const fresh=(time:number,now:number)=>Math.abs(now-time)<=300
const short=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_.:/-]{1,96}$/.test(v)?v:''

function bad(ok:unknown):asserts ok{requireThat(ok,400,'Invalid envelope','invalid_envelope')}
// Structure is checked first and reported as 400. It says nothing about authenticity.
export function parse(provider:Provider,r:Inbound):Envelope&{proofs:string[],signed:(string|Buffer)[]}{
 if(provider==='github'){
  const external=r.header('x-github-delivery')??'',proof=/^sha256=([a-f0-9]{64})$/.exec(r.header('x-hub-signature-256')??'')?.[1]
  bad(/^[A-Za-z0-9-]{1,96}$/.test(external)&&proof)
  return {external,kind:short(r.header('x-github-event')),proofs:[proof],signed:[r.body]}
 }
 if(provider==='stripe'){
  const pairs=(r.header('stripe-signature')??'').slice(0,2048).split(',').map(p=>{const i=p.indexOf('=');return [p.slice(0,i).trim(),p.slice(i+1).trim()]})
  const t=pairs.find(([k])=>k==='t')?.[1]??'',proofs=pairs.filter(([k,v])=>k==='v1'&&hex.test(v)).map(([,v])=>v).slice(0,8)
  bad(/^\d{10}$/.test(t)&&proofs.length)
  let event:{id?:unknown,type?:unknown}
  try{event=JSON.parse(r.body.toString('utf8'))}catch{event={}}
  bad(event&&typeof event.id==='string'&&/^[A-Za-z0-9_]{1,96}$/.test(event.id))
  return {external:event.id,kind:short(event.type),time:Number(t),proofs,signed:[t+'.',r.body]}
 }
 const ts=r.header('ht-time')??'',external=r.header('ht-id')??''
 bad(/^\d{10}$/.test(ts)&&/^[A-Za-z0-9_-]{1,96}$/.test(external))
 return {external,kind:short(r.header('ht-type')),time:Number(ts),proofs:[r.header('ht-signature')??''],signed:[ts+'.'+external+'.',r.body]}
}
export function authentic(e:ReturnType<typeof parse>,secrets:string[],now=Date.now()/1000){
 if(e.time!==undefined&&!fresh(e.time,now))return false
 let ok=false
 for(const secret of secrets){
  const expected=sha256(secret,...e.signed)
  for(const proof of e.proofs)if(equal(proof,expected))ok=true
 }
 return ok
}
// Stripe issues its own secret. The other providers use the generated one.
export const suppliedSecret=(provider:Provider)=>provider==='stripe'
export const validSupplied=(value:string)=>/^whsec_[A-Za-z0-9+/=_-]{16,120}$/.test(value)
export const mediaTypes=/^(application\/([a-z0-9.+-]+\+)?json|application\/x-www-form-urlencoded|application\/octet-stream|application\/xml|text\/(plain|xml))$/
