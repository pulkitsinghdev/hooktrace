import {request,type RequestOptions} from 'node:https'
import type {ConnectionOptions} from 'node:tls'
import {Resolver} from 'node:dns/promises'
import {randomUUID} from 'node:crypto'
import type {PGlite} from '@electric-sql/pglite'
import ip from 'ipaddr.js'
import {audit,mac,one,requireThat,type Vault} from './store.ts'

export function eligible(raw:string,allowed:string[]){
 requireThat(/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9_/-]*$/.test(raw)&&allowed.includes(raw),422,'Use an operator-approved HTTPS endpoint')
 const url=new URL(raw)
 requireThat(url.href===raw&&url.hostname.includes('.')&&!ip.isValid(url.hostname)&&!url.hostname.endsWith('.'),422,'Invalid domain')
 return url
}
export function pin(addresses:string[]){
 requireThat(addresses.length&&addresses.every(value=>{
  if(!ip.isValid(value))return false
  const a=ip.parse(value)
  if(a.range()!=='unicast')return false
  if(a.kind()==='ipv4')return !value.startsWith('192.0.0.')&&value!=='168.63.129.16'
  const [hi,lo]=a.toByteArray()
  return (hi&224)===32&&!(hi===32&&lo===1)&&!/^3fff:/i.test(a.toString())
 }),422,'Non-public DNS answer')
 return addresses[0]
}
function resolver(){return new Resolver({timeout:2000,tries:1})}
export async function verified(raw:string,challenge:string,allowed:string[]){
 const host=eligible(raw,allowed).hostname
 try{return (await resolver().resolveTxt('_hooktrace.'+host)).some(r=>r.join('')==='hooktrace='+challenge)}
 catch{return false}
}
// Raised only when no request byte was handed to the connection, so sending again cannot repeat an effect.
export class NotStarted extends Error{}
type Message={url:string,challenge:string,key:string,id:string,body:Buffer}
export async function deliver(m:Message,allowed:string[]){
 let addr:string
 try{
  const host=eligible(m.url,allowed).hostname
  requireThat(await verified(m.url,m.challenge,allowed),422,'Ownership unavailable')
  const dns=resolver()
  const empty=(e:NodeJS.ErrnoException)=>{if(e.code==='ENODATA')return [];throw e}
  addr=pin((await Promise.all([dns.resolve4(host).catch(empty),dns.resolve6(host).catch(empty)])).flat())
 }catch(e){throw new NotStarted('Destination check failed',{cause:e})}
 return transmit(m,addr)
}
export function transmit(m:Message,addr:string,overrides:RequestOptions&Pick<ConnectionOptions,'pskCallback'>={}){
 const host=new URL(m.url).hostname,ts=String(Math.floor(Date.now()/1000))
 return new Promise<number>((ok,no)=>{
  let started=false
  const r=request(m.url,{method:'POST',agent:false,family:ip.parse(addr).kind()==='ipv4'?4:6,
   lookup:(_h,_o,done)=>done(null,addr,ip.parse(addr).kind()==='ipv4'?4:6),servername:host,rejectUnauthorized:true,
   signal:AbortSignal.timeout(6000),maxHeaderSize:8192,headers:{'content-type':'application/octet-stream','ht-time':ts,
    'ht-id':m.id,'idempotency-key':m.id,'ht-signature':mac(m.key,ts,m.id,m.body)},...overrides},res=>{
   let size=0
   res.on('data',(b:Buffer)=>{size+=b.length;if(size>32768)res.destroy(Error('Response limit'))})
   res.once('error',no);res.once('end',()=>ok(res.statusCode??0))
  })
  r.once('error',e=>no(started?e:new NotStarted('Connection not established',{cause:e})))
  // Nothing is written until the verified TLS session exists. Any later failure is ambiguous.
  r.once('socket',s=>s.once('secureConnect',()=>{started=true;r.end(m.body)}))
 })
}
// Seconds to wait after attempt n: 30 s, 2 min, 10 min, then 30 min.
export const backoff=(n:number)=>[30,120,600][n-1]??1800
// The receiver declined these before acting. Any other server error may follow a partial effect.
const declined=[408,429]
export async function step(db:PGlite,box:Vault,allowed:string[],send=deliver){
 const lease=randomUUID()
 const item=await db.transaction(async t=>{
  const expired=await t.query<{space:string,id:string}>("update ht_job set state='uncertain',lease=null where state='sending' and due<now() returning space,id")
  for(const e of expired.rows)await audit(t,e.space,null,'interrupted send requires reconciliation',e.id)
  const job=await one(t,`select j.*,d.url,d.secret,d.tries,d.challenge,e.body from ht_job j
   join ht_dest d on d.space=j.space and d.id=j.dest join ht_event e on e.space=j.space and e.id=j.event
   where j.state in ('queued','retry') and j.due<=now() and d.verified and e.body is not null
   order by j.due limit 1 for update of j skip locked`)
  if(!job)return
  await t.query("update ht_job set state='sending',attempt=attempt+1,lease=$3,due=now()+interval '60 seconds' where space=$1 and id=$2",[job.space,job.id,lease])
  await t.query('insert into ht_attempt(space,job,n) values($1,$2,$3)',[job.space,job.id,Number(job.attempt)+1])
  await audit(t,job.space,null,'send claimed',job.id)
  return job
 })
 if(!item)return false
 const start=Date.now(),{space,id}=item,n=Number(item.attempt)+1
 let status=0,unsent=true
 try{
  const message={id,url:item.url,challenge:item.challenge,key:box.open(space+':out:'+item.dest,item.secret).toString(),
    body:box.open(space+':event:'+item.event,item.body)}
  unsent=false
  status=await send(message,allowed)
 }catch(e){status=0;unsent||=e instanceof NotStarted}
 const state=status>=200&&status<300?'delivered':unsent||declined.includes(status)?n<Number(item.tries)?'retry':'dead':!status||status>=500?'uncertain':'dead'
 await db.transaction(async t=>{
  if(!await one(t,"update ht_job set state=$4,lease=null,due=now()+($5 * interval '1 second') where space=$1 and id=$2 and lease=$3 returning id",space,id,lease,state,backoff(n)))return
  await t.query('update ht_attempt set code=$4,ms=$5,result=$6,finished=now() where space=$1 and job=$2 and n=$3',[space,id,n,status||null,Date.now()-start,unsent?'not sent, '+state:state])
  await audit(t,space,null,state,id)
 })
 return true
}
