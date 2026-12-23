import {z} from 'zod'
import {all,audit,one,requireThat,type DB,type Vault} from './store.ts'
import type {Limits} from './limits.ts'

const cursor=z.string().max(200).transform((v,ctx)=>{
 try{return z.tuple([z.string().max(40).regex(/^[0-9:.+\- ]+$/),z.uuid()]).parse(JSON.parse(Buffer.from(v,'base64url').toString()))}
 catch{ctx.addIssue({code:'custom',message:'cursor'});return z.NEVER}
})
export const pageQuery=z.object({before:cursor.optional(),limit:z.coerce.number().int().min(1).max(100).default(50),state:z.string().max(20).regex(/^[a-z]+$/).optional()})
export type Page=z.infer<typeof pageQuery>
// Newest first. next is null on the last page.
async function page(t:DB,space:string,q:Page,select:string,time:string,filter=''){
 const rows=await all(t,`select ${select},${time}::text as pos from ${filter} and ($2::timestamptz is null or (${time},x.id)<($2::timestamptz,$3::uuid)) and ($4::text is null or x.state=$4) order by ${time} desc,x.id desc limit $5`,
  space,q.before?.[0]??null,q.before?.[1]??null,q.state??null,q.limit+1)
 const more=rows.length>q.limit,items=rows.slice(0,q.limit),last=items.at(-1)
 const next=more&&last?Buffer.from(JSON.stringify([last.pos,last.id])).toString('base64url'):null
 for(const r of items)delete r.pos
 return {items,next}
}
const jobColumns='x.id,x.event,x.dest,x.state,x.attempt,x.due,x.created,x.deadline,x.requested,x.approved'
export const events=(t:DB,space:string,q:Page)=>page(t,space,{...q,state:undefined},'x.id,x.source,x.external,x.digest,x.created,x.kind,x.media,x.bytes,x.body is not null as retained','x.created','(select e.*,null::text as state from ht_event e) x where x.space=$1')
export const jobs=(t:DB,space:string,q:Page)=>page(t,space,q,jobColumns,'x.created','ht_job x where x.space=$1')
export const incidents=(t:DB,space:string,q:Page)=>page(t,space,q,'x.id,x.job,x.kind,x.state,x.opened,x.resolved,x.actor,x.note','x.opened','ht_incident x where x.space=$1')

export async function event(t:DB,space:string,actor:string,role:string,id:string,box:Vault){
 const row=await one(t,'select id,source,external,digest,created,kind,media,bytes,body from ht_event where space=$1 and id=$2',space,id)
 requireThat(row)
 const {body,...detail}=row
 let payload:{encoding:'utf8'|'base64',data:string}|null=null
 if(body&&role!=='viewer'){
  const raw=box.open(space+':event:'+id,body),text=raw.toString('utf8'),plain=Buffer.from(text).equals(raw)
  payload={encoding:plain?'utf8':'base64',data:plain?text:raw.toString('base64')}
  await audit(t,space,actor,'payload viewed',id)
 }
 return {...detail,retained:!!body,payload,jobs:await all(t,`select ${jobColumns} from ht_job x where x.space=$1 and x.event=$2 order by x.created`,space,id)}
}
const attempts='select job,n,started,finished,code,ms,result,sent,error,size,media from ht_attempt where space=$1'
export async function job(t:DB,space:string,id:string){
 const row=await one(t,`select ${jobColumns} from ht_job x where x.space=$1 and x.id=$2`,space,id)
 requireThat(row)
 return {...row,attempts:await all(t,attempts+' and job=$2 order by n',space,id),history:await all(t,'select seq::int as seq,kind,actor,ref,at from ht_log where space=$1 and ref=$2 order by seq',space,id)}
}
export async function incident(t:DB,space:string,id:string){
 const row=await one(t,'select id,job,kind,state,opened,resolved,actor,note from ht_incident where space=$1 and id=$2',space,id)
 requireThat(row)
 const detail=await job(t,space,row.job)
 const received=(await one(t,'select id,source,external,digest,created,kind,body is not null as retained from ht_event where space=$1 and id=$2',space,(detail as unknown as {event:string}).event))!
 // One ordered story from the event record, attempts, history and the incident itself.
 const timeline=[
  {at:received.created,kind:'event received',ref:'event:'+received.id},
  ...detail.attempts.flatMap(a=>[{at:a.started,kind:'attempt '+a.n+' started',ref:'attempt:'+a.job+':'+a.n},...(a.finished?[{at:a.finished,kind:'attempt '+a.n+' '+a.result,ref:'attempt:'+a.job+':'+a.n}]:[])]),
  ...detail.history.map(h=>({at:h.at,kind:h.kind,ref:'log:'+h.seq,actor:h.actor})),
  {at:row.opened,kind:'incident opened',ref:'incident:'+id},...(row.resolved?[{at:row.resolved,kind:'incident resolved',ref:'incident:'+id,actor:row.actor}]:[])
 ].sort((a,b)=>new Date(a.at).getTime()-new Date(b.at).getTime())
 return {...row,delivery:detail,event:received,timeline,tasks:await all(t,'select id,state,digest,receipts,requested,approved,created,ended from ht_task where space=$1 and incident=$2',space,id)}
}
// Task state for Agent activity. Prompts and evidence stay in the single-task view.
export const tasks=(t:DB,space:string)=>all(t,`select k.id,k.incident,i.kind,k.state,k.receipts->0->>'cause' as cause,(k.receipts->0->>'agrees')::boolean as agrees,k.created,k.approved is not null as approved,k.ended from ht_task k join ht_incident i on i.space=k.space and i.id=k.incident
 where k.space=$1 order by k.created desc,k.id desc limit 50`,space)
export async function usage(t:DB,space:string,limits:Limits){
 const days=await all(t,'select day::text as day,events,bytes::float8 as bytes,sends from ht_usage where space=$1 and day>current_date-30 order by day desc',space)
 const retained=(await one(t,'select count(*)::int as n,coalesce(sum(bytes),0)::float8 as bytes from ht_event where space=$1 and body is not null',space))!
 const today=(await one(t,'select events,bytes::float8 as bytes,sends from ht_usage where space=$1 and day=current_date',space))??{events:0,bytes:0,sends:0}
 return {today,retained,days,limits:{eventsPerDay:limits.eventsPerDay,bytesPerDay:limits.bytesPerDay,payloadBytes:limits.payloadBytes,sources:limits.sources,destinations:limits.destinations,members:limits.members}}
}
export async function metrics(t:DB,space:string,hours:number){
 const since="now()-make_interval(hours=>$2)"
 const states=await all(t,`select state,count(*)::int as n from ht_job where space=$1 and created>${since} group by state`,space,hours)
 const total=(await one(t,`select count(*)::int as events from ht_event where space=$1 and created>${since}`,space,hours))!
 const sent=(await one(t,`select count(*)::int as attempts,count(*) filter(where result='delivered')::int as delivered,count(*) filter(where sent is false)::int as "notSent",
  percentile_cont(0.5) within group(order by ms)::float8 as "p50Ms",percentile_cont(0.95) within group(order by ms)::float8 as "p95Ms" from ht_attempt where space=$1 and started>${since} and finished is not null`,space,hours))!
 const waiting=(await one(t,"select count(*)::int as n,min(due) as next from ht_job where space=$1 and state in ('queued','retry')",space))!
 const open=(await one(t,"select count(*)::int as n from ht_incident where space=$1 and state='open'",space))!
 return {hours,events:total.events,deliveries:Object.fromEntries(states.map(s=>[s.state,s.n])),...sent,queue:{waiting:waiting.n,next:waiting.next},openIncidents:open.n}
}
export async function overview(t:DB,space:string,role:string){
 const get=(sql:string)=>all(t,sql,space)
 return {role,
  workspace:(await get('select id,name,retention,alerts,created from ht_space where id=$1'))[0],
  members:await get('select a.id,login,role from ht_member join ht_account a on actor=a.id where space=$1 order by login'),
  invitations:role==='owner'?await get('select id,login,role,expires from ht_invite where space=$1 and expires>now() order by created'):[],
  sources:await get('select id,name,provider,suspended,created,secret is not null as enabled,previous_until as "previousUntil" from ht_source where space=$1 and deleted is null order by created'),
  destinations:await get('select id,source,name,url,challenge,method,verified,tries,idempotent,checked,created from ht_dest where space=$1 and deleted is null order by created'),
  events:await get('select id,source,external,digest,created,kind,media,bytes,body is not null as retained from ht_event where space=$1 order by created desc limit 100'),
  jobs:await get(`select ${jobColumns} from ht_job x where space=$1 order by due desc limit 100`),
  attempts:await get(attempts+' order by started desc limit 200'),
  incidents:await get("select id,job,kind,state,opened,resolved,note from ht_incident where space=$1 order by opened desc limit 100"),
  history:await get('select seq::int as seq,kind,actor,ref,at from ht_log where space=$1 order by ht_log.seq desc limit 200')}
}
