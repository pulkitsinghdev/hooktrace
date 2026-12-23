import {assessCode,backoff,decide} from '../src/platform/rules.ts'
import {suggestions} from '../src/platform/causes.ts'
import {build,fact} from '../src/report/engine.ts'
import {trace,type Item} from '../src/report/trace.ts'
import type {Record_,Report} from '../src/report/types.ts'

type Step={status:number,sent?:boolean,crash?:boolean}
export type Scenario={id:string,title:string,text:string,steps:Step[],duplicate?:boolean,forged?:boolean,tries?:number}
// Receiver behaviour is scripted. The retry and outcome decisions come from the same rules the service uses.
export const scenarios:Scenario[]=[
 {id:'success',title:'Successful delivery',text:'The receiver answers 200.',steps:[{status:200}]},
 {id:'duplicate',title:'Duplicate event',text:'The sender repeats an event ID.',steps:[{status:200}],duplicate:true},
 {id:'forged',title:'Invalid signature',text:'The signature does not match.',steps:[],forged:true},
 {id:'timeout',title:'Receiver timeout',text:'Data was sent, but no answer came.',steps:[{status:0}]},
 {id:'retry',title:'Automatic retry',text:'The receiver asks us to slow down, then accepts.',steps:[{status:429},{status:200}]},
 {id:'dead',title:'Dead letter',text:'The receiver refuses every connection.',steps:[{status:0,sent:false},{status:0,sent:false}],tries:2},
 {id:'recovery',title:'Crash recovery',text:'The worker stops in the middle of a send.',steps:[{status:0,crash:true}]},
 {id:'replay',title:'Successful replay',text:'A person fixes the receiver and sends the event again.',steps:[{status:404},{status:200}]}
]
export function simulate(chosen:string[],scripts=scenarios):Report{
 const start=Date.UTC(2026,0,1,22),iso=(ms:number)=>new Date(ms).toISOString(),r:Record_={source:{kind:'playground',label:'Synthetic playground data'},window:{from:iso(start),to:iso(start+8*3600000)},noun:{one:'delivery',many:'deliveries'},gaps:[],
  notes:['Simulated in your browser with a fixed clock. No request was sent and no real system was involved.'],facts:[],spans:[],executions:[],handovers:[],recoveries:[],proposed:[],performed:[]}
 scripts.forEach((s,i)=>{
  if(!chosen.includes(s.id))return
  let at=start+(i*45+10)*60000
  if(s.forged){r.facts.push(fact({id:'history:'+s.id,type:'history',at:iso(at),label:'signature rejected',detail:{by:'HookTrace'}}));return}
  const event='event:'+s.id,tries=s.tries??5,items:Item[]=[{at:iso(at),kind:'created',result:null,fact:event}]
  r.facts.push(fact({id:event,type:'event',at:iso(at),subject:s.id,label:'Event accepted',detail:{synthetic:true}}))
  if(s.duplicate)r.facts.push(fact({id:'history:'+s.id,type:'history',at:iso(at+4000),subject:s.id,label:'duplicate',detail:{by:'HookTrace'}}))
  let last:{status:number,sent:boolean}|undefined
  s.steps.forEach((step,k)=>{
   const n=k+1,sent=step.sent!==false,state=step.crash?'interrupted':decide({status:step.status,sent,n,tries,idempotent:false}),result=sent?state:'not sent, '+state,id='attempt:'+s.id+':'+n,begin=at+1000,end=begin+(step.crash?60000:step.status?240:8000)
   r.facts.push(fact({id,type:'attempt',at:iso(begin),end:iso(end),subject:s.id,label:'Attempt '+n,detail:{result,code:step.status||null,ms:end-begin,sent}}))
   items.push({at:iso(begin),end:iso(end),kind:'attempt',result,fact:id});last={status:step.status,sent};at=end
   if(state==='retry')at+=backoff(n,()=>.5)*1000
   else if(s.steps[k+1]){
    at+=20*60000
    const f='history:replay-'+s.id
    r.facts.push(fact({id:f,type:'history',at:iso(at),subject:s.id,label:'replay',detail:{by:'Member A'}}))
    items.push({at:iso(at),kind:'change',result:'replay',fact:f});r.performed.push({at:iso(at),by:'Member A',title:'Requested a replay',facts:[f]});r.handovers.push({at:iso(at),from:'Member A',to:'Delivery worker',status:'Replay requested',facts:[f]})
   }
  })
  const life=trace({id:s.id,items,windowEnd:r.window.to})
  r.executions.push(life.execution);r.spans.push(...life.spans)
  if(life.recovery)r.recoveries.push(life.recovery)
  if(['failed','uncertain'].includes(life.execution.outcome)&&last)r.proposed.push({id:'incident:'+s.id,severity:life.execution.outcome==='uncertain'?'high':'medium',title:s.title+(life.execution.outcome==='uncertain'?' has an unknown outcome':' stopped without success'),why:s.text,step:suggestions[assessCode(last)],facts:[life.execution.facts.at(-1)!]})
 })
 return build(r)
}
