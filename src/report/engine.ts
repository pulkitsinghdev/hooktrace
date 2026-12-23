import {canonical,digest} from './sha256.ts'
import type {Claim,Fact,Manifest,Metrics,Panel,PublicReport,Record_,Report,Scene,Span,SpanKind,Trust} from './types.ts'

export type {Report,PublicReport,Record_} from './types.ts'
export const fact=(f:Omit<Fact,'digest'>):Fact=>({...f,digest:digest(f)})
const t=(at:string)=>Date.parse(at)
export function plural(n:number,one:string,many=one+'s'){return n+' '+(n===1?one:many)}
export function duration(ms:number){
 if(ms<1000)return ms+' ms'
 const s=Math.round(ms/1000),parts=[[Math.floor(s/3600),'h'],[Math.floor(s%3600/60),'min'],[s%60,'s']].filter(([n])=>n)
 return parts.slice(0,2).map(p=>p.join(' ')).join(' ')
}
// Splits the window at every span boundary, then gives each slice to one state only. Work wins over a scheduled
// wait, which wins over waiting for a person. What is left is idle, so the four parts always add up to the window.
export function split(window:{from:string,to:string},spans:Span[]){
 const from=t(window.from),to=t(window.to),clipped=spans.map(s=>({kind:s.kind,a:Math.max(from,t(s.start)),b:Math.min(to,t(s.end))})).filter(s=>s.b>s.a)
 const edges=clipped.flatMap(s=>[{at:s.a,kind:s.kind,by:1},{at:s.b,kind:s.kind,by:-1}]).sort((x,y)=>x.at-y.at)
 const open:Record<SpanKind,number>={active:0,scheduled:0,waiting:0},total={active:0,scheduled:0,waiting:0,idle:0}
 let last=from
 for(const e of [...edges,{at:to,kind:'active' as SpanKind,by:0}]){
  const state=open.active?'active':open.scheduled?'scheduled':open.waiting?'waiting':'idle'
  total[state]+=e.at-last;last=e.at;open[e.kind]+=e.by
 }
 return total
}
export function measure(r:Record_):Metrics{
 const time=split(r.window,r.spans),n=(outcome:string)=>r.executions.filter(e=>e.outcome===outcome).length,inside=r.facts.filter(f=>t(f.at)>=t(r.window.from)&&t(f.at)<=t(r.window.to)),kind=(label:string)=>inside.filter(f=>f.type==='history'&&f.label===label).length
 return {time:{elapsedMs:t(r.window.to)-t(r.window.from),activeMs:time.active,scheduledMs:time.scheduled,waitingMs:time.waiting,unresolvedMs:split(r.window,r.spans.filter(s=>s.kind==='waiting')).waiting,idleMs:time.idle},
  counts:{executions:r.executions.length,successful:n('successful'),failed:n('failed'),uncertain:n('uncertain'),pending:n('pending'),cancelled:n('cancelled'),recovered:r.executions.filter(e=>e.recovered).length,
   received:inside.filter(f=>f.type==='event').length,duplicates:kind('duplicate'),refused:kind('signature rejected'),attempts:inside.filter(f=>f.type==='attempt'||f.type==='receipt').length}}
}
const cap=50
function ledger(r:Record_,m:Metrics):Claim[]{
 const c=m.counts,claims:Claim[]=[],byId=new Map(r.facts.map(f=>[f.id,f]))
 const add=(id:string,statement:string,value:Claim['value'],calculation:string,facts:string[],trust?:Trust,complete?:number)=>{
  const used=facts.map(f=>byId.get(f)).filter(f=>!!f),proven=used.filter(f=>f.proof).length
  // A claim is verified only when every record under it carries a proof that was checked. Anything calculated is derived at best.
  const level=trust??(used.length&&proven===used.length?'VERIFIED':'DERIVED'),completeness=complete??(facts.length?used.length/facts.length:1)
  claims.push({id,statement,trust:level,value,calculation,completeness:Math.round(completeness*100)/100,facts:used.slice(0,cap).map(f=>f.id),factCount:used.length,
   confidence:level==='UNVERIFIED'||level==='UNCERTAIN'?'low':completeness<1||r.gaps.length?'medium':'high'})
 }
 const of=(outcome:string)=>r.executions.filter(e=>e.outcome===outcome).flatMap(e=>e.facts),events=r.facts.filter(f=>f.type==='event').map(f=>f.id),named=(label:string)=>r.facts.filter(f=>f.type==='history'&&f.label===label).map(f=>f.id)
 const {one,many}=r.noun,spans=(k:SpanKind)=>[...new Set(r.spans.filter(s=>s.kind===k).map(s=>s.fact))]
 add('window','The report covers '+duration(m.time.elapsedMs)+'.',m.time.elapsedMs,'window end minus window start',r.facts.filter(f=>f.type==='window').map(f=>f.id),r.facts.some(f=>f.type==='window')?undefined:'DERIVED')
 add('time-active',m.time.activeMs?'Recorded work took '+duration(m.time.activeMs)+'.':'No work was recorded.',m.time.activeMs,'union of recorded work intervals inside the window',spans('active'),'DERIVED')
 add('time-scheduled',m.time.scheduledMs?'Scheduled waits took '+duration(m.time.scheduledMs)+'.':'No scheduled waits.',m.time.scheduledMs,'union of waits for a retry or timer, minus recorded work',spans('scheduled'),'DERIVED')
 add('time-waiting',m.time.unresolvedMs?'Something waited for a person for '+duration(m.time.unresolvedMs)+(m.time.unresolvedMs>m.time.waitingMs?', '+duration(m.time.unresolvedMs-m.time.waitingMs)+' of it alongside other activity.':'.'):'Nothing waited for a person.',m.time.unresolvedMs,'union of time with an unresolved item, including overlaps',spans('waiting'),'DERIVED')
 add('time-idle',m.time.idleMs?'Nothing was recorded for '+duration(m.time.idleMs)+'.':'No idle time.',m.time.idleMs,'elapsed minus work, scheduled waits and waiting for a person',[],'DERIVED')
 if(events.length)add('received',plural(c.received,'event')+' accepted after a signature check.',c.received,'count of event records',events)
 add('executions',plural(c.executions,one,many)+' ran or waited.',c.executions,'count of '+many,r.executions.flatMap(e=>e.facts),'DERIVED')
 if(c.successful)add('successful',plural(c.successful,one,many)+' succeeded.',c.successful,'count where the last recorded result is success',of('successful'))
 if(c.failed)add('failed',plural(c.failed,one,many)+' failed.',c.failed,'count where the last recorded result is a final failure',of('failed'))
 if(c.uncertain)add('uncertain',plural(c.uncertain,one,many)+' '+(c.uncertain===1?'has':'have')+' an unknown outcome.',c.uncertain,'count where data may have arrived but no result was recorded',of('uncertain'),'UNCERTAIN')
 if(c.pending)add('pending',plural(c.pending,one,many)+' '+(c.pending===1?'was':'were')+' still in progress at the end.',c.pending,'count with no final result inside the window',of('pending'),'UNCERTAIN')
 if(c.cancelled)add('cancelled',plural(c.cancelled,one,many)+' '+(c.cancelled===1?'was':'were')+' cancelled.',c.cancelled,'count where the last change is a cancellation',of('cancelled'),'DERIVED')
 if(c.recovered)add('recovered',plural(c.recovered,one,many)+' succeeded after an earlier failure or interruption.',c.recovered,'count of successes with an earlier unsuccessful attempt',r.executions.filter(e=>e.recovered).flatMap(e=>e.facts))
 if(c.duplicates)add('duplicates',plural(c.duplicates,'duplicate')+' recognised and not delivered again.',c.duplicates,'count of duplicate records',named('duplicate'),'DERIVED')
 // Refusals are recorded at most once an hour for each source, so this is a lower bound.
 if(c.refused)add('refused','Forged or invalid requests were refused in at least '+plural(c.refused,'source-hour')+'.',c.refused,'count of refusal records, limited to one per source each hour',named('signature rejected'),'DERIVED')
 if(r.handovers.length)add('handovers',plural(r.handovers.length,'handover')+' recorded.',r.handovers.length,'count of recorded handovers',r.handovers.flatMap(h=>h.facts))
 for(const f of r.facts.filter(f=>f.type==='task'&&f.detail.cause))add('task-'+f.id,'A local model suggested '+String(f.detail.cause)+(f.detail.agrees?', which matches the rule-based assessment.':', which does not match the rule-based assessment.'),String(f.detail.cause),'model answer copied from its receipt',[f.id],'UNVERIFIED')
 if(r.gaps.length)add('gaps',plural(r.gaps.length,'known gap')+' in this record.',r.gaps.length,'count of listed gaps',[],'UNCERTAIN',0)
 return claims
}
const priority:Scene[]=['interrupted','uncertain','dead-letter','recovery','refused','handover','diagnosis','retry','duplicate','delivery','arrivals']
// Each panel is a fixed sentence filled from a claim. Nothing is invented and the same record gives the same strip.
function comic(r:Record_,m:Metrics,claims:Claim[]):Panel[]{
 const c=m.counts,found:Omit<Panel,'n'>[]=[],has=(id:string)=>claims.some(x=>x.id===id)
 const first=(test:(f:Fact)=>boolean)=>r.facts.filter(test).sort((a,b)=>t(a.at)-t(b.at)||(a.id<b.id?-1:1))[0]
 const add=(scene:Scene,claim:string,f:Fact|undefined,caption:string)=>{if(f&&has(claim))found.push({scene,claim,at:f.end??f.at,caption,facts:[f.id]})}
 const ends=(outcome:string,recovered=false)=>{const ids=new Set(r.executions.filter(e=>e.outcome===outcome&&(!recovered||e.recovered)).map(e=>e.facts.at(-1)));return first(f=>ids.has(f.id))}
 const {one,many}=r.noun
 add('arrivals','received',first(f=>f.type==='event'),'The night begins. '+plural(c.received,'event')+' signed in at the door.')
 add('delivery','successful',ends('successful'),plural(c.successful,one,many)+' done, with a receipt for each.')
 add('duplicate','duplicates',first(f=>f.label==='duplicate'),'Déjà vu. '+plural(c.duplicates,'repeat')+' recognised and turned away.')
 add('refused','refused',first(f=>f.label==='signature rejected'),'Nice try. A bad signature does not get past the door.')
 add('retry','executions',first(f=>f.type==='attempt'&&/retry$/.test(String(f.detail.result))),'Not now? We set an alarm and tried again later.')
 add('interrupted','executions',first(f=>f.detail.result==='interrupted'||f.label==='interrupted'),'Lights out in the middle of the job. Nobody guessed what happened next.')
 add('uncertain','uncertain',ends('uncertain'),'A question mark. '+plural(c.uncertain,one,many)+' may have landed, so nobody sent '+(c.uncertain===1?'it':'them')+' twice.')
 add('dead-letter','failed',ends('failed'),plural(c.failed,one,many)+' ran out of tries and waits for a person.')
 add('recovery','recovered',ends('successful',true),'Second act. '+plural(c.recovered,one,many)+' made it after a setback.')
 add('handover','handovers',r.handovers[0]&&first(f=>r.handovers[0].facts.includes(f.id)),'Baton passed. '+plural(r.handovers.length,'handover')+' on the record.')
 const task=first(f=>f.type==='task'&&!!f.detail.cause)
 if(task)add('diagnosis','task-'+task.id,task,'A second opinion arrived. A person still decides.')
 const chosen=[...found].sort((a,b)=>priority.indexOf(a.scene)-priority.indexOf(b.scene)).slice(0,10).sort((a,b)=>t(a.at!)-t(b.at!)||priority.indexOf(b.scene)-priority.indexOf(a.scene))
 if(!chosen.length)chosen.push({scene:'quiet',at:null,claim:'executions',caption:'A quiet night. Nothing arrived and nothing broke.',facts:[]})
 const left=r.proposed.length
 chosen.push({scene:'shift-end',at:r.window.to,claim:'window',caption:left?'Morning. '+plural(left,'item')+' on your desk.':'Morning. Nothing is waiting for you.',facts:[]})
 return chosen.map((p,i)=>({n:i+1,...p}))
}
export function build(record:Record_):Report{
 const order=<T extends {at:string}>(rows:T[],id:(r:T)=>string)=>[...rows].sort((a,b)=>t(a.at)-t(b.at)||(id(a)<id(b)?-1:1))
 const r:Record_={...record,facts:order(record.facts,f=>f.id),handovers:order(record.handovers,h=>h.facts.join()),performed:order(record.performed,p=>p.facts.join())}
 const metrics=measure(r),claims=ledger(r,metrics),c=metrics.counts,{one,many}=r.noun
 const say=(id:string)=>claims.filter(x=>x.id===id).map(x=>({text:x.statement,claim:x.id}))
 const open=r.proposed.length
 const headline=!c.executions?'Nothing ran in this window.':c.uncertain||c.failed?plural(c.successful,one,many)+' of '+c.executions+' succeeded. '+plural(open,'item')+' '+(open===1?'needs':'need')+' your decision.':
  c.pending?plural(c.successful,one,many)+' of '+c.executions+' succeeded so far.':'All '+plural(c.executions,one,many)+(c.cancelled?' finished or were cancelled.':' succeeded.')
 const sentences=['received','executions','successful','recovered','failed','uncertain','pending','cancelled','duplicates','refused','gaps'].flatMap(say)
 const timeline=order(r.facts.map(f=>({at:f.at,type:f.type,text:f.label+(f.type==='attempt'&&f.detail.result?' · '+f.detail.result:''),fact:f.id})),x=>x.fact)
 // Spoken text uses verified and derived claims. Uncertain counts are read out as uncertain. Model answers are never spoken.
 const spoken=claims.filter(x=>x.trust!=='UNVERIFIED'&&(!x.id.startsWith('time-')||x.id==='time-active')&&x.id!=='executions')
 const briefing=[{text:'Good morning. Here is '+r.source.label+'.',claims:[]},...spoken.map(x=>({text:x.statement,claims:[x.id]})),
  ...(open?[{text:plural(open,'item')+' '+(open===1?'needs':'need')+' your decision.',claims:[]},...r.proposed.slice(0,3).map(a=>({text:a.title+'. Suggested step: '+a.step,claims:[]}))]:[{text:'Nothing needs your decision.',claims:[]}])]
 const body={version:1 as const,record:r,summary:{headline,sentences},metrics,ledger:claims,timeline,comic:comic(r,metrics,claims),attention:{proposed:r.proposed,performed:r.performed},briefing}
 const sections=Object.fromEntries(Object.entries(body).filter(([k])=>k!=='version').map(([k,v])=>[k,digest(v)]))
 const manifest:Manifest={algorithm:'SHA-256',encoding:'sorted-key compact JSON, UTF-8',sections,facts:r.facts.map(f=>({id:f.id,digest:f.digest})),report:digest(sections)}
 return {...body,manifest}
}
// Rebuilds the report from its own record and checks every fact digest. Any edited number, label or panel shows up here.
export function verify(report:Report){
 const problems:string[]=[]
 try{
  for(const {digest:d,...f} of report.record.facts)if(digest(f)!==d)problems.push('Record '+f.id+' does not match its digest')
  const again=build(report.record)
  for(const [k,d] of Object.entries(again.manifest.sections)){
   if(report.manifest.sections[k]!==d)problems.push('Section '+k+' does not match the manifest')
   if(canonical((report as unknown as Record<string,unknown>)[k])!==canonical((again as unknown as Record<string,unknown>)[k]))problems.push('Section '+k+' was not produced by this record')
  }
  if(report.manifest.report!==again.manifest.report||canonical(report.manifest.facts)!==canonical(again.manifest.facts))problems.push('Manifest does not match')
 }catch{problems.push('The report is incomplete or malformed')}
 return {ok:!problems.length,facts:report.record?.facts?.length??0,problems:problems.slice(0,20)}
}
// Counts, durations and fixed sentences only. No IDs, times of day, names, addresses, hashes of private records or free text.
export function publish(report:Report):PublicReport{
 const body={version:1 as const,kind:'public' as const,source:{kind:report.record.source.kind,label:publicLabel[report.record.source.kind]},metrics:report.metrics,completeness:report.record.gaps.length?'has gaps' as const:'complete' as const,
  ledger:report.ledger.map(c=>({statement:c.statement,trust:c.trust,confidence:c.confidence,calculation:c.calculation})),comic:report.comic.map(p=>({n:p.n,scene:p.scene,caption:p.caption})),
  recoveries:report.record.recoveries.map(r=>({outcome:r.outcome,steps:r.steps.length})),attention:{open:report.attention.proposed.length,performed:report.attention.performed.length}}
 return {...body,digest:digest(body)}
}
export const publicLabel={'cloud-workspace':'A hosted HookTrace workspace','local-workspace':'A local HookTrace workspace','local-archive':'A local unattended audit run','playground':'Synthetic playground data'} as const
export const shareText=(p:PublicReport)=>'The Morning After · '+p.source.label+' · '+plural(p.metrics.counts.successful,'success','successes')+' of '+p.metrics.counts.executions+' in '+duration(p.metrics.time.elapsedMs)+' · '+plural(p.metrics.counts.recovered,'recovery','recoveries')+' · '+p.metrics.counts.uncertain+' uncertain · '+p.ledger.filter(l=>l.trust==='VERIFIED').length+' verified claims'
