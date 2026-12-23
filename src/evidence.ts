import {z} from 'zod'
import {busy,history,meta,read,stages,type Meta} from './store.ts'
import {inspect,proposal,needsApproval,approval} from './control.ts'
import {receipt,transportReason} from './worker.ts'
import {needsTriage,rows} from './triage.ts'
import {verification} from './roles.ts'

function agent(job:Meta,name:string){
 const value=read(job.id,name)
 if(!value){
   const intent=read(job.id,name+'-started')
   if(!intent)return
   const pending=z.object({job:z.literal(job.id),source:z.literal(name),target:z.string(),started:z.iso.datetime()}).safeParse(intent)
   return {name,state:'No completed receipt',usage:undefined,started:pending.data?.started,target:pending.data?.target}
 }
 const data=z.object({job:z.literal(job.id),source:z.literal(name),target:z.string(),started:z.iso.datetime(),completed:z.iso.datetime(),
   answer:z.object({finding:z.string().optional(),decision:z.string().optional(),reason:z.string().optional()}),
   usage:z.object({provider_request_attempts:z.int(),input_tokens:z.int(),output_tokens:z.int()})}).parse(value)
 return {name,state:'Recorded',...data}
}
export function integrations(){
 return {transport:transportReason,provider:'openai_codex · chatgpt · '+(process.env.HOOKTRACE_HOSTED_MODEL??'model not configured'),auth:'Not probed',
   cloud:process.env.SONAR_PROJECT_KEY&&process.env.SONAR_TOKEN?'Environment supplied, access unverified':'Local lookup not configured'}
}
function status(job:Meta,active:boolean,events:ReturnType<typeof history>,finished:boolean){
 const {id}=job
 if(active)return 'Running'
 if(['worker','diagnosis','remediation'].some(k=>read(id,k+'-started')&&!read(id,k)))return 'Uncertain · review required'
 if(read(id,'plan')&&!read(id,'worker-started')&&!approval(job))return 'Awaiting approval'
 if(finished){
   const result=verification.parse(read(id,'verify'))
   if(!result.passed||result.gate.status==='ERROR')return 'Failed'
   return job.mode==='repair'&&result.gate.status!=='OK'?'Human review':'Completed'
 }
 const last=events.at(-1)?.event
 if(last==='cancelled')return 'Cancelled'
 if(last==='failed')return 'Failed'
 return last==='created'?'Pending':'Interrupted'
}

export function evidence(job:Meta,owned=false){
 const {id}=job
 const events=history(id)
 const active=owned||busy(id)
 const common={meta:job,history:events,owned}
 try{
   const checkpoint=inspect(job)
   const state=status(job,active,events,checkpoint?.phase==='finished')
   const agents=['diagnosis','remediation'].flatMap(name=>agent(job,name)??[])
   const worker=receipt.optional().parse(read(id,'worker'))
   const scenarios=rows.optional().parse(read(id,'scenarios'))
   const verify=verification.optional().parse(read(id,'verify'))
   const report=checkpoint?.phase==='finished'?read(id,'report'):undefined
   const modelIntents=['diagnosis','remediation'].filter(k=>read(id,k+'-started')).length+
     Number(!!read(id,'repair-task'))
   const attempts=z.object({attempts:z.int().positive()}).optional().parse(read(id,'worker-usage'))?.attempts
   const observed=agents.reduce((n,a)=>n+(a.usage?.provider_request_attempts??0),0)+(attempts??0)
   const paths=[...stages,'meta','checkpoint','diagnosis','remediation','approval','worker-usage','candidate','repair-task']
   return {...common,state,checkpoint,agents,scenarios,worker,verify,report,
     map:read(id,'map'),contract:read(id,'contract'),plan:read(id,'plan'),
     proposal:proposal(job),approval:read(id,'approval'),requiresApproval:needsApproval(job),
     canResume:!active&&job.mode==='demo'&&checkpoint?.phase!=='finished'&&!state.startsWith('Uncertain')&&state!=='Awaiting approval',
     incomplete:stages.filter(k=>!read(id,k)),reused:events.filter(e=>['skipped','retained'].includes(e.event)).map(e=>e.detail),
     invocationIntents:modelIntents,observedAttempts:observed,
     accountingComplete:!needsTriage(job)||agents.every(a=>a.usage)&&(!read(id,'repair-task')||!!attempts),
     evidence:paths.filter(k=>read(id,k)).map(k=>'runs/'+id+'/'+k+'.json').concat('runs/'+id+'/audit.jsonl')}
 }catch{
   return {...common,state:'Unverified · inspect local journal',canResume:false,agents:[],incomplete:[...stages]}
 }
}
export function jobById(id:string){
 const job=meta.parse(read(id,'meta'))
 if(job.id!==id||['offline-regression','unit-test'].includes(job.revision))throw Error('No such run')
 return job
}
