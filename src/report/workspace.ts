import {all,hash,one,type DB,type Vault} from '../platform/store.ts'
import {assess,type AttemptFact} from '../platform/diagnosis.ts'
import {suggestions} from '../platform/causes.ts'
import {fact} from './engine.ts'
import {trace,type Item} from './trace.ts'
import type {Action,Execution,Fact,Handover,Performed,Record_,Recovery,SourceKind,Span} from './types.ts'

const cap=2000,recheckBytes=4_000_000
const iso=(d:Date|string)=>new Date(d).toISOString()
const short=(id:string)=>id.slice(0,8)
// These history entries repeat what an event or attempt record already says.
const repeated=['send claimed','event accepted','delivered','retry','dead','uncertain','interrupted send requires reconciliation']
const changes=['cancel','replay','approve','reject','retry lifetime expired','deliver']
const titles:Record<string,string>={replay:'Requested a replay',approve:'Approved a replay',reject:'Rejected a replay',cancel:'Cancelled a delivery',resolve:'Resolved an incident',verify:'Verified a destination',pause:'Paused a destination',rotate:'Rotated a source secret',revoke:'Revoked a source secret',erase:'Deleted a payload',purge:'Deleted a payload',
 deliver:'Sent a stored event',diagnose:'Asked for a diagnosis','task-approve':'Approved a diagnosis','task-reject':'Rejected a diagnosis','task-receipt':'Uploaded a diagnosis receipt',source:'Added a source',destination:'Added a destination','source-delete':'Deleted a source','destination-delete':'Deleted a destination','destination-rotate':'Rotated a destination secret'}

export async function collect(t:DB,box:Vault,space:string,asked:{from:Date,to:Date},kind:SourceKind,recheck=recheckBytes):Promise<Record_>{
 const gaps:string[]=[],notes=['Times come from the database clock. Refused requests are recorded at most once an hour for each source.']
 let from=asked.from
 const to=asked.to
 // Very busy windows are shortened to the newest records instead of being sampled.
 for(const [table,column] of [['ht_event','created'],['ht_attempt','started'],['ht_log','at']]){
  const edge=await one(t,`select ${column} as at from ${table} where space=$1 and ${column}>=$2 and ${column}<=$3 order by ${column} desc offset $4 limit 1`,space,from,to,cap)
  if(edge)from=new Date(Math.max(from.getTime(),new Date(edge.at).getTime()+1))
 }
 if(from>asked.from)gaps.push('This window holds more records than one report covers. It starts at '+iso(from)+' instead of '+iso(asked.from)+'.')
 const facts:Fact[]=[],spans:Span[]=[],executions:Execution[]=[],recoveries:Recovery[]=[],proposed:Action[]=[]
 const member=new Map((await all(t,'select actor from ht_member where space=$1 order by actor',space)).map((m,i)=>[m.actor as string,'Member '+String.fromCharCode(65+i%26)]))
 const who=(actor:string|null)=>actor?member.get(actor)??'Former member':'HookTrace'

 // The database applies the size limit, so a large window never loads every payload into memory.
 const events=await all(t,`select id,source,digest,created,kind,bytes,body is not null as retained,case when sum(case when body is null then 0 else coalesce(bytes,65536) end) over(order by created,id)<=$4 then body end as body
  from ht_event where space=$1 and created>=$2 and created<=$3 order by created,id`,space,from,to,recheck)
 let mismatched=0,skipped=0
 for(const e of events){
  let proof:Fact['proof']
  if(e.body){
   // The stored payload is opened and hashed again. A match shows the record is still what was accepted.
   let same=false
   try{same=hash(box.open(space+':event:'+e.id,e.body))===e.digest}catch{/* unreadable counts as a mismatch */}
   if(same)proof='digest matched';else mismatched++
  }else if(e.retained)skipped++
  facts.push(fact({id:'event:'+e.id,type:'event',at:iso(e.created),subject:e.id,label:'Event accepted',detail:{source:e.source,payloadSha256:e.digest,type:e.kind,bytes:e.bytes,payload:e.retained?'retained':'deleted'},proof}))
 }
 if(mismatched)gaps.push(mismatched+' stored payloads no longer match the digest taken at receipt.')
 if(skipped)gaps.push(skipped+' payload digests were not rechecked because of the size limit.')

 const log=await all(t,'select seq::int as seq,kind,actor,ref,at from ht_log where space=$1 and at>=$2 and at<=$3 order by ht_log.seq',space,from,to)
 const historical=new Map<number,string>()
 for(const h of log.filter(h=>!repeated.includes(h.kind))){
  const id='history:'+h.seq
  historical.set(h.seq,id)
  facts.push(fact({id,type:'history',at:iso(h.at),subject:h.ref||undefined,label:h.kind,detail:{by:who(h.actor)}}))
 }
 const jobs=await all(t,`select j.id,j.event,j.state,j.created,d.tries,d.idempotent,s.provider from ht_job j join ht_dest d on d.space=j.space and d.id=j.dest join ht_source s on s.space=d.space and s.id=d.source
  where j.space=$1 and j.created<=$3 and (j.created>=$2 or exists(select 1 from ht_attempt a where a.space=j.space and a.job=j.id and a.started>=$2 and a.started<=$3)) order by j.created,j.id limit 4000`,space,from,to)
 const attempts=Map.groupBy(await all(t,'select job,n,started,finished,code,ms,result,sent,error from ht_attempt where space=$1 and started<=$2 and job=any($3::uuid[]) order by n',space,to,jobs.map(j=>j.id)),a=>a.job as string)
 const incidents=await all(t,'select id,job,kind,opened,resolved,note from ht_incident where space=$1 and opened<=$2 and (resolved is null or resolved>=$3) order by opened,id limit 500',space,to,from)
 for(const i of incidents)facts.push(fact({id:'incident:'+i.id,type:'incident',at:iso(i.opened),end:i.resolved&&i.resolved<=to?iso(i.resolved):undefined,subject:i.job,label:'Incident opened',detail:{kind:i.kind}}))

 for(const j of jobs){
  const rows=(attempts.get(j.id)??[]).map(a=>{
   // A result recorded after the window ends is not part of this report.
   const done=!!a.finished&&new Date(a.finished)<=to,id='attempt:'+j.id+':'+a.n
   facts.push(fact({id,type:'attempt',at:iso(a.started),end:done?iso(a.finished):undefined,subject:j.id,label:'Attempt '+a.n,proof:done&&a.code?'receipt recorded':undefined,
    detail:{result:done?a.result:null,code:done?a.code:null,ms:done?a.ms:null,sent:done?a.sent:null,error:done?a.error:null}}))
   return {at:iso(a.started),end:done?iso(a.finished):iso(to),kind:'attempt',result:done?a.result:null,fact:id} satisfies Item
  })
  const items:Item[]=[{at:iso(j.created),kind:'created' as const,result:null,fact:'event:'+j.event},...rows,
   ...log.filter(h=>h.ref===j.id&&changes.includes(h.kind)).map(h=>({at:iso(h.at),kind:'change' as const,result:h.kind as string,fact:historical.get(h.seq)!}))].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||(a.kind==='created'?-1:b.kind==='created'?1:0))
  const resolved=incidents.find(i=>i.job===j.id&&i.resolved&&i.resolved<=to&&!/later attempt/.test(i.note??''))
  const found=trace({id:j.id,items,windowEnd:iso(to),resolvedAt:resolved&&iso(resolved.resolved),awaitingApproval:j.state==='approval',cancelled:j.state==='cancelled'})
  executions.push(found.execution);spans.push(...found.spans)
  if(found.recovery)recoveries.push(found.recovery)
 }
 const latest=Map.groupBy(await all(t,'select job,n,code,result,sent,error,ms from ht_attempt where space=$1 and job=any($2::uuid[]) and started<=$3 order by n',space,incidents.map(i=>i.job),to),a=>a.job as string)
 for(const i of incidents.filter(i=>!i.resolved||i.resolved>to)){
  const {cause,basis}=assess({kind:i.kind,attempts:(latest.get(i.job)??[]) as unknown as AttemptFact[],triesAllowed:0,receiverDeclaredIdempotent:false,provider:''}),approval=i.kind==='approval'
  proposed.push({id:'incident:'+i.id,severity:i.kind==='uncertain'?'high':'medium',facts:['incident:'+i.id],
   title:'Delivery '+short(i.job)+(approval?' waits for your approval':i.kind==='uncertain'?' has an unknown outcome':' stopped without success'),why:basis,step:approval?'Approve or reject the replay request.':suggestions[cause]})
 }
 const tasks=await all(t,'select id,incident,state,digest,receipts,created,ended from ht_task where space=$1 and created<=$2 and (created>=$3 or ended is null or ended>=$3) order by created,id limit 200',space,to,from)
 for(const x of tasks){
  const r=x.ended&&x.ended<=to?x.receipts?.[0]:undefined
  facts.push(fact({id:'task:'+x.id,type:'task',at:iso(x.created),end:x.ended&&x.ended<=to?iso(x.ended):undefined,subject:x.incident,label:'Diagnosis task',
   detail:{promptSha256:x.digest,...(r?{cause:r.cause,agrees:r.agrees,session:r.session,model:r.model,resultSha256:r.resultSha256,modelRequests:r.attempts}:{})}}))
  if(x.state==='proposed')proposed.push({id:'task:'+x.id,severity:'low',title:'A diagnosis waits for your approval',why:'Someone asked for a local model to classify an incident.',step:'Approve or reject the diagnosis task.',facts:['task:'+x.id]})
 }
 const handovers:Handover[]=log.flatMap(h=>{
  const to_=({replay:['Owner','Replay requested'],approve:['Delivery worker','Replay approved'],diagnose:['Owner','Diagnosis requested'],'task-approve':['Local agent','Diagnosis approved']} as Record<string,[string,string]>)[h.kind]
  return h.kind==='task-receipt'?[{at:iso(h.at),from:'Local agent',to:'Team',status:'Diagnosis receipt recorded',facts:[historical.get(h.seq)!]}]:to_?[{at:iso(h.at),from:who(h.actor),to:to_[0],status:to_[1],facts:[historical.get(h.seq)!]}]:[]
 })
 const performed:Performed[]=log.filter(h=>h.actor&&titles[h.kind]).map(h=>({at:iso(h.at),by:who(h.actor),title:titles[h.kind],facts:[historical.get(h.seq)!]}))
 return {source:{kind,label:kind==='cloud-workspace'?'Hosted workspace':'Local workspace'},window:{from:iso(from),to:iso(to)},noun:{one:'delivery',many:'deliveries'},gaps,notes,facts,spans,executions,handovers,recoveries,proposed,performed}
}
