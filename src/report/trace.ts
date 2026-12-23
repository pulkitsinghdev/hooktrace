import type {Execution,Outcome,Recovery,Span} from './types.ts'

// One step in the life of a delivery. An attempt that has not finished has no result and ends with the window.
export type Item={at:string,end?:string,kind:'created'|'attempt'|'change',result:string|null,fact:string}
export type Life={id:string,items:Item[],windowEnd:string,resolvedAt?:string,awaitingApproval?:boolean,cancelled?:boolean}
const words=(x:Item)=>x.kind==='created'?'Queued for delivery':x.kind==='attempt'?'Attempt '+x.fact.split(':').at(-1)+(x.result==='interrupted'?' was interrupted. The outcome was held for review.':x.result?' ended as '+x.result:' is in progress'):
 x.result==='replay'?'Replay requested':x.result==='approve'?'Replay approved':x.result==='cancel'?'Cancelled':String(x.result)
export function trace({id,items,windowEnd,resolvedAt,awaitingApproval,cancelled}:Life):{execution:Execution,spans:Span[],recovery?:Recovery}{
 const spans:Span[]=[],tries=items.filter(x=>x.kind==='attempt')
 let outcome:Outcome='pending'
 for(const [i,x] of items.entries()){
  const next=items[i+1],until=next?.at??windowEnd,start=x.kind==='attempt'?x.end!:x.at,r=x.result??''
  if(x.kind==='attempt')spans.push({kind:'active',start:x.at,end:x.end!,fact:x.fact})
  outcome=r==='delivered'?'successful':/dead$/.test(r)||['reject','retry lifetime expired'].includes(r)?'failed':['uncertain','interrupted'].includes(r)?'uncertain':r==='cancel'?'cancelled':'pending'
  const human=outcome==='failed'||outcome==='uncertain'||r==='replay'&&(next?.result==='approve'||!next&&awaitingApproval)
  if(human)spans.push({kind:'waiting',start,end:resolvedAt&&resolvedAt<until?resolvedAt:until,fact:x.fact})
  else if(outcome==='pending'&&(x.kind!=='attempt'||x.result))spans.push({kind:'scheduled',start,end:until,fact:x.fact})
 }
 if(outcome==='pending'&&cancelled)outcome='cancelled'
 const recovered=outcome==='successful'&&tries.some(x=>x.result&&x.result!=='delivered')
 return {spans,execution:{id,outcome,recovered,facts:tries.length?tries.map(x=>x.fact):[items[0].fact]},
  recovery:recovered||items.some(x=>x.result==='interrupted'||x.result==='replay')?{id:'recovery:'+id,subject:id,outcome,steps:items.map(x=>({at:x.at,text:words(x),fact:x.fact}))}:undefined}
}
