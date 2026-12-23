import {request,type RequestOptions} from 'node:https'
import type {ConnectionOptions} from 'node:tls'
import {Resolver} from 'node:dns/promises'
import ip from 'ipaddr.js'
import {equal,mac,requireThat} from './store.ts'

// allowed is an exact operator list for local use. Without it, ownership proof is the only gate.
export type Policy={allowed?:string[],self?:string}
const reserved=/(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|onion|test|invalid|example)$/
export function eligible(raw:string,policy:Policy){
 requireThat(raw.length<=512&&/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9._~/-]*$/.test(raw),422,'Use an HTTPS URL on the default port without a query','invalid_destination')
 const url=new URL(raw),host=url.hostname
 requireThat(url.href===raw&&host.includes('.')&&!ip.isValid(host)&&!host.endsWith('.')&&!reserved.test(host)&&/[a-z]/.test(host.split('.').at(-1)!),422,'Use a public domain name','invalid_destination')
 requireThat(host!==policy.self,422,'HookTrace cannot deliver to itself','invalid_destination')
 requireThat(!policy.allowed||policy.allowed.includes(raw),422,'Use an operator-approved HTTPS endpoint','invalid_destination')
 return url
}
export function publicAddress(value:string){
 if(!ip.isValid(value))return false
 const a=ip.parse(value)
 if(a.range()!=='unicast')return false
 if(a.kind()==='ipv4')return !value.startsWith('192.0.0.')&&value!=='168.63.129.16'
 const [hi,lo]=a.toByteArray()
 return (hi&224)===32&&!(hi===32&&lo===1)&&!/^3fff:/i.test(a.toString())
}
// One private answer rejects the whole name, so mixed DNS answers cannot be used for rebinding.
export function pin(addresses:string[]){
 requireThat(addresses.length&&addresses.every(publicAddress),422,'Destination does not resolve to public addresses only','unsafe_address')
 return addresses[0]
}
export type Dns={txt(name:string):Promise<string[]>,addresses(host:string):Promise<string[]>}
export const systemDns:Dns={
 async txt(name){return (await new Resolver({timeout:3000,tries:2}).resolveTxt(name)).map(r=>r.join(''))},
 async addresses(host){
  const dns=new Resolver({timeout:3000,tries:2})
  const empty=(e:NodeJS.ErrnoException)=>{if(e.code==='ENODATA')return [];throw e}
  return (await Promise.all([dns.resolve4(host).catch(empty),dns.resolve6(host).catch(empty)])).flat()
 }
}
// Raised only when no request byte was handed to the connection, so sending again cannot repeat an effect.
export class NotStarted extends Error{
 constructor(readonly reason:string,options?:ErrorOptions){super(reason,options)}
}
export type Reply={status:number,size:number,media:string,text:string}
export type Overrides=RequestOptions&Pick<ConnectionOptions,'pskCallback'|'ca'>
type Call={url:string,method:'GET'|'POST',headers:Record<string,string>,body?:Buffer}
// Connects only to the address already checked. TLS still validates the original host name. Redirects are never followed.
export function exchange(call:Call,addr:string,overrides:Overrides={}){
 const host=new URL(call.url).hostname,family=ip.parse(addr).kind()==='ipv4'?4:6
 return new Promise<Reply>((ok,no)=>{
  let started=false,answered=false
  const r=request(call.url,{method:call.method,agent:false,family,lookup:(_h,_o,done)=>done(null,addr,family),servername:host,rejectUnauthorized:true,minVersion:'TLSv1.2',
   signal:AbortSignal.timeout(8000),maxHeaderSize:8192,headers:{'user-agent':'HookTrace/1.0',...call.headers},...overrides},res=>{
   // The status line is conclusive. The body is only sampled up to a limit.
   answered=true
   const parts:Buffer[]=[]
   let size=0
   const finish=()=>{
    ok({status:res.statusCode??0,size,media:String(res.headers['content-type']??'').split(';')[0].slice(0,80),text:Buffer.concat(parts).toString('utf8').slice(0,1024)})
    res.destroy()
   }
   res.on('data',(b:Buffer)=>{size+=b.length;if(size<=4096)parts.push(b);if(size>32768)finish()})
   res.on('error',finish);res.once('end',finish);res.once('close',finish)
  })
  r.on('error',e=>{
   if(answered)return
   const code=(e as NodeJS.ErrnoException).code??e.name
   no(started?Object.assign(Error('No response'),{reason:String(code)}):new NotStarted(String(code),{cause:e}))
  })
  // Nothing is written until the verified TLS session exists. Any later failure is ambiguous.
  r.once('socket',s=>s.once('secureConnect',()=>{started=true;r.end(call.body)}))
 })
}
export type Target={url:string,challenge:string,method:'dns'|'https'}
export const wellKnown='/.well-known/hooktrace.txt'
async function resolved(host:string,dns:Dns){
 try{return pin(await dns.addresses(host))}
 catch(e){throw new NotStarted((e as {code?:string}).code??'DNS',{cause:e})}
}
export async function verified(target:Target,policy:Policy,dns:Dns=systemDns,overrides?:Overrides){
 const url=eligible(target.url,policy),expected='hooktrace='+target.challenge
 try{
  if(target.method==='dns')return (await dns.txt('_hooktrace.'+url.hostname)).some(v=>equal(v,expected))
  const reply=await exchange({url:url.origin+wellKnown,method:'GET',headers:{accept:'text/plain'}},await resolved(url.hostname,dns),overrides)
  // One line per destination, so several destinations can share a host.
  return reply.status===200&&reply.text.split('\n').some(line=>equal(line.trim(),expected))
 }catch{return false}
}
export type Message=Target&{key:string,id:string,body:Buffer,media?:string|null,kind?:string|null,provider?:string}
export const signed=(m:Message,ts=String(Math.floor(Date.now()/1000)))=>({'content-type':m.media||'application/octet-stream','ht-time':ts,'ht-id':m.id,'idempotency-key':m.id,
 ...(m.kind?{'ht-type':m.kind}:{}),...(m.provider?{'ht-source':m.provider}:{}),'ht-signature':mac(m.key,ts,m.id,m.body),'content-length':String(m.body.length)})
export async function deliver(m:Message,policy:Policy,dns:Dns=systemDns,overrides?:Overrides){
 let addr:string
 try{
  const host=eligible(m.url,policy).hostname
  // Ownership is proved again before every send. A lapsed proof stops delivery.
  if(!await verified(m,policy,dns,overrides))throw new NotStarted('ownership_unproven')
  addr=await resolved(host,dns)
 }catch(e){throw e instanceof NotStarted?e:new NotStarted((e as {code?:string}).code??'destination_check',{cause:e})}
 return transmit(m,addr,overrides)
}
export const transmit=(m:Message,addr:string,overrides?:Overrides)=>exchange({url:m.url,method:'POST',headers:signed(m),body:m.body},addr,overrides)
