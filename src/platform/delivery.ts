import {randomUUID} from 'node:crypto'
import {all,audit,one,type Database,type Vault} from './store.ts'
import {backoff,decide} from './rules.ts'
import {NotStarted,deliver,type Message,type Policy,type Reply} from './network.ts'

export {backoff,decide} from './rules.ts'
export type Send=(m:Message,policy:Policy)=>Promise<Reply|number>
export type Notify=(event:{space:string,job:string,kind:'dead'|'uncertain'})=>void
export async function step(db:Database,box:Vault,policy:Policy,send:Send=deliver,notify?:Notify){
 const lease=randomUUID()
 const claim=await db.tx({},t=>one(t,'select * from ht_claim($1)',lease))
 if(!claim)return false
 const space=claim.o_space as string,id=claim.o_id as string
 const item=(await db.tx({space},t=>one(t,`select j.attempt,j.event,j.dest,d.url,d.secret,d.tries,d.challenge,d.method,d.idempotent,e.body,e.media,e.kind,s.provider from ht_job j
  join ht_dest d on d.space=j.space and d.id=j.dest join ht_event e on e.space=j.space and e.id=j.event join ht_source s on s.space=e.space and s.id=e.source where j.space=$1 and j.id=$2`,space,id)))!
 const start=Date.now(),n=Number(item.attempt)
 let reply:Reply|undefined,status=0,sent=false,error:string|null=null
 try{
  const message:Message={id,url:item.url,challenge:item.challenge,method:item.method,media:item.media,kind:item.kind,provider:item.provider,
   key:box.open(space+':out:'+item.dest,item.secret).toString(),body:box.open(space+':event:'+item.event,item.body)}
  sent=true
  const result=await send(message,policy)
  if(typeof result==='number')status=result
  else{reply=result;status=result.status}
 }catch(e){
  if(e instanceof NotStarted)sent=false
  error=String((e as {reason?:string}).reason??(sent?'no_response':'unreadable_record')).slice(0,60)
 }
 const state=decide({status,sent,n,tries:Number(item.tries),idempotent:!!item.idempotent})
 const applied=await db.tx({space},async t=>{
  if(!await one(t,"update ht_job set state=$4,lease=null,due=now()+($5 * interval '1 second') where space=$1 and id=$2 and lease=$3 returning id",space,id,lease,state,backoff(n)))return false
  await t.query('update ht_attempt set code=$4,ms=$5,result=$6,finished=now(),sent=$7,error=$8,size=$9,media=$10 where space=$1 and job=$2 and n=$3',
   [space,id,n,status||null,Date.now()-start,sent?state:'not sent, '+state,sent,error,reply?.size??null,reply?.media||null])
  await t.query('insert into ht_usage(space,sends) values($1,1) on conflict(space,day) do update set sends=ht_usage.sends+1',[space])
  await audit(t,space,null,state,id)
  if(state==='dead'||state==='uncertain')await openIncident(t,space,id,state)
  if(state==='delivered')await t.query("update ht_incident set state='resolved',resolved=now(),note='Delivered on a later attempt' where space=$1 and job=$2 and state='open'",[space,id])
  return true
 })
 if(applied&&(state==='dead'||state==='uncertain'))notify?.({space,job:id,kind:state})
 return true
}
export async function openIncident(t:Parameters<typeof audit>[0],space:string,job:string,kind:string){
 await t.query("insert into ht_incident(space,job,kind) values($1,$2,$3) on conflict(space,job) where state='open' do update set kind=excluded.kind",[space,job,kind])
}
// PostgreSQL is the only record of pending work. The worker sleeps until the next due time, so an idle
// database can suspend, and it re-reads the store hourly in case a wake-up was missed.
export class Worker{
 readonly id=randomUUID()
 private timer?:NodeJS.Timeout
 private running?:Promise<void>
 private again=false
 private stopped=false
 private cleaned=0
 private failures=0
 lastSuccess=0
 constructor(private readonly db:Database,private readonly work:()=>Promise<boolean>,private readonly slots=4,private readonly idle=3600000){}
 async start(){
  await this.db.tx({},t=>t.query('insert into ht_worker(id) values($1)',[this.id]))
  this.wake()
 }
 wake(){
  if(this.stopped)return
  if(this.running){this.again=true;return}
  clearTimeout(this.timer)
  this.running=this.cycle().finally(()=>{
   this.running=undefined
   if(this.again){this.again=false;this.wake()}
  })
 }
 private async cycle(){
  let wait=this.idle
  try{
   const drain=async()=>{while(!this.stopped&&await this.work());}
   const results=await Promise.allSettled(Array.from({length:this.slots},drain))
   const failed=results.find(r=>r.status==='rejected')
   if(failed)throw failed.reason
   const next=await this.db.tx({},async t=>{
    await t.query('update ht_worker set seen=now() where id=$1',[this.id])
    if(Date.now()-this.cleaned>3600000){await t.query('select ht_maintain()');this.cleaned=Date.now()}
    return (await all(t,'select extract(epoch from ht_next()-now()) as s'))[0].s
   })
   if(next!==null)wait=Math.min(wait,Math.max(250,Number(next)*1000+50))
   this.failures=0;this.lastSuccess=Date.now()
  }catch{
   wait=Math.min(300000,5000*2**this.failures++)
   console.error(JSON.stringify({event:'queue_error',retryMs:wait}))
  }
  if(!this.stopped)this.timer=setTimeout(()=>this.wake(),wait).unref()
 }
 async stop(){
  this.stopped=true
  clearTimeout(this.timer)
  await this.running
  await this.db.tx({},t=>t.query('update ht_worker set stopped=now() where id=$1',[this.id])).catch(()=>{})
 }
}
