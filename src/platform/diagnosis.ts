import {z} from 'zod'
import {all,hash,one,requireThat,type DB} from './store.ts'
import {causes,suggestions,type Cause} from './causes.ts'
import {localTurnReceiptSchema} from '../local-receipt.ts'
import {defaultLocalModel} from '../local-model.ts'

export type AttemptFact={n:number,code:number|null,result:string|null,sent:boolean|null,error:string|null,ms:number|null}
export type Facts={kind:string,attempts:AttemptFact[],triesAllowed:number,receiverDeclaredIdempotent:boolean,provider:string}
// Fixed rules over recorded attempts. This works with no model and no network.
export function assess(f:Facts):{cause:Cause,basis:string}{
 const last=f.attempts.at(-1)
 if(!last)return {cause:'insufficient-evidence',basis:'No attempt was recorded.'}
 if(last.error==='ownership_unproven')return {cause:'ownership-lapsed',basis:`Attempt ${last.n} stopped because ownership could not be proved.`}
 if(last.sent===false)return {cause:'receiver-unreachable',basis:`Attempt ${last.n} ended before any data was sent (${last.error??'no detail'}).`}
 if(last.code===408||last.code===429)return {cause:'receiver-throttling',basis:`Attempt ${last.n} received HTTP ${last.code}.`}
 if(last.code&&last.code<500)return {cause:'receiver-rejected',basis:`Attempt ${last.n} received HTTP ${last.code}.`}
 return {cause:'outcome-uncertain',basis:last.code?`Attempt ${last.n} received HTTP ${last.code} after the data was sent.`:`Attempt ${last.n} sent data but has no recorded response.`}
}
// Numbers and fixed codes only. Payloads, URLs, names, event IDs and secrets are never part of a prompt.
async function facts(t:DB,space:string,incident:string):Promise<Facts&{job:string}>{
 const row=await one(t,`select i.kind,i.job,d.tries,d.idempotent,s.provider from ht_incident i join ht_job j on j.space=i.space and j.id=i.job join ht_dest d on d.space=j.space and d.id=j.dest
  join ht_source s on s.space=d.space and s.id=d.source where i.space=$1 and i.id=$2`,space,incident)
 requireThat(row)
 const attempts=await all(t,'select n,code,result,sent,error,ms from ht_attempt where space=$1 and job=$2 order by n desc limit 10',space,row.job)
 return {job:row.job,kind:row.kind,triesAllowed:row.tries,receiverDeclaredIdempotent:row.idempotent,provider:row.provider,
  attempts:attempts.reverse().map(a=>({n:a.n,code:a.code,result:a.result,sent:a.sent,error:/^[A-Za-z0-9_-]{1,60}$/.test(a.error??'')?a.error:null,ms:a.ms}))}
}
export function prompt(f:Facts){
 return ['Classify the likely cause of one failed webhook delivery from its recorded attempts.',
  'sent=false means no data left the sender. code is the HTTP status, or null when no response arrived.',
  'Choose receiver-unreachable, receiver-throttling, receiver-rejected, ownership-lapsed, outcome-uncertain or insufficient-evidence.',
  'Answer with JSON such as {"cause":"insufficient-evidence"}.','Record:',JSON.stringify(f)].join('\n')
}
export async function propose(t:DB,space:string,actor:string,incident:string){
 const {job:_job,...f}=await facts(t,space,incident),text=prompt(f)
 void _job
 const row=await one(t,`insert into ht_task(space,incident,prompt,evidence,digest,requested) values($1,$2,$3,$4,$5,$6) on conflict(space,incident) do nothing returning id`,space,incident,text,JSON.stringify({facts:f,assessment:assess(f)}),hash(text),actor)
 requireThat(row,409,'This incident already has a diagnosis task','task_exists')
 return row.id as string
}
const answer=z.strictObject({cause:z.enum(causes)})
// A receipt proves which prompt was answered, by which pinned local model, in one attempt. It does not prove the answer is right.
export async function accept(t:DB,space:string,id:string,input:unknown){
 const task=await one(t,"select digest,evidence from ht_task where space=$1 and id=$2 and state='approved' for update",space,id)
 requireThat(task,409,'Only an approved task can receive a result','task_not_approved')
 const receipt=localTurnReceiptSchema.safeParse(input)
 requireThat(receipt.success&&receipt.data.promptSha256===task.digest&&receipt.data.model===defaultLocalModel,422,'This receipt does not belong to the task','receipt_mismatch')
 let cause:Cause
 try{cause=answer.parse(JSON.parse(receipt.data.finalText)).cause}catch{cause='insufficient-evidence'}
 const agrees=cause===task.evidence.assessment.cause
 // A result that disagrees with the recorded evidence is kept, but marked for review.
 await t.query('update ht_task set state=$3,receipts=$4,ended=now() where space=$1 and id=$2',[space,id,agrees?'completed':'uncertain',JSON.stringify([{...receipt.data,cause,agrees}])])
 return {id,cause,agrees,suggestion:suggestions[task.evidence.assessment.cause as Cause]}
}
export async function taskBundle(t:DB,space:string,id:string){
 const task=await one(t,'select id,incident,state,prompt,evidence,digest,receipts,requested,approved,created,ended from ht_task where space=$1 and id=$2',space,id)
 requireThat(task)
 const assessment=task.evidence.assessment as ReturnType<typeof assess>
 const later=(await one(t,`select j.state,(select max(n) from ht_attempt a where a.space=j.space and a.job=j.id)::int as n from ht_incident i join ht_job j on j.space=i.space and j.id=i.job where i.space=$1 and i.id=$2`,space,task.incident))!
 const known=(task.evidence.facts.attempts.at(-1)?.n??0) as number
 return {version:1,...task,suggestion:suggestions[assessment.cause],
  boundary:{runs:'On the operator’s own computer, offline',model:defaultLocalModel,maximumModelRequests:1,tools:'none',automaticActions:'none'},
  // Regression check: did an attempt made after this diagnosis succeed?
  verification:later.n>known?(later.state==='delivered'?'passed':'not passed'):'no later attempt'}
}
