import {agentStep,type AgentSpec,type ModelProvider} from '@future-agi/omega-core'
import {isDeepStrictEqual} from 'node:util'
import {z} from 'zod'
import {claim,read,save,type Meta} from './store.ts'
import {askTirion,brief,hash,parseResult,reserve,sessionId,source} from './worker.ts'
import {confirmed,grade} from './policy.mjs'

export const rows=z.array(z.object({started:z.iso.datetime().optional(),ended:z.iso.datetime().optional(),
 deliveries:z.array(z.object({at:z.iso.datetime(),id:z.string(),bytes:z.int().positive(),status:z.int()})).optional(),
 name:z.string(),effects:z.number().int(),codes:z.array(z.number().int()),timeline:z.array(z.string()),expected:z.number().int(),pass:z.boolean()})).length(8)
export const contract=z.object({route:z.literal('/webhook'),profile:z.string(),key:z.literal('svix-id'),effect:z.literal('SQLite credit'),expected:z.literal(1),assumptions:z.array(z.string())}).strict()
export const plan=z.object({confirmed:z.boolean(),brief:z.string()}).strict()
export function needsTriage(job:Meta){return job.mode==='repair'||job.mode==='audit'}

function summary(job:Meta){
 const {id}=job
 const policy=contract.parse(read(id,'contract'))
 const baseline=rows.parse(read(id,'scenarios'))
 const approved=plan.parse(read(id,'plan'))
 if(!needsTriage(job)||!approved.confirmed||approved.brief!==brief||!confirmed(baseline)||
   !isDeepStrictEqual(policy,JSON.parse(source('sample/contract.json')))||
   baseline.some(r=>r.pass!==grade(r.name,r.effects,r.codes).pass))throw Error('Unconfirmed baseline')
 const {key,effect,expected}=policy
 return {key,effect,expected,scenarios:baseline.map(({name,effects,codes,expected,pass})=>({name,effects,codes,expected,pass}))}
}

const providerId='tirion-triage'
const diagnosis:AgentSpec={id:'diagnosis',name:'Failure diagnostician',model:providerId,tools:[],
 instructions:'Diagnose the measured SQLite credit failures. Check retries against distinct IDs and denied requests. Return only JSON {"finding":"duplicate-credit"} if repeated IDs cause excess credits, otherwise {"finding":"uncertain"}.'}
const remediation:AgentSpec={id:'remediation',name:'Remediation reviewer',model:providerId,tools:[],
 instructions:'Independently check the finding against every measurement. Choose SQLite ignore-on-ID-conflict only if it addresses all failures while preserving distinct credits. If uncertain or inconsistent block. Use the reason retry-overcredit-distinct-preserved only when sequential, concurrent and crash retries overcredit while distinct IDs stay correct. Return only JSON {"decision":"ignore-id-conflict","reason":"retry-overcredit-distinct-preserved"} or {"decision":"block"}.'}
const finding=z.strictObject({finding:z.enum(['duplicate-credit','uncertain'])})
const choice=z.discriminatedUnion('decision',[
 z.strictObject({decision:z.literal('ignore-id-conflict'),reason:z.literal('retry-overcredit-distinct-preserved')}),
 z.strictObject({decision:z.literal('block')})
])
const turn=z.strictObject({input_tokens:z.int().nonnegative(),cached_input_tokens:z.int().nonnegative(),output_tokens:z.int().nonnegative(),provider_request_attempts:z.literal(1)})
const response=z.object({final_text:z.string().min(1).max(256),usage:z.object({turn:turn.loose()})})

// Bind each receipt to the exact sanitized input, including its upstream decision.
function exchange<T>(job:Meta,agent:AgentSpec,target:string,input:object,schema:z.ZodType<T>,launch?:(prompt:string)=>string){
 const {id}=job
 const prompt=agent.instructions+'\n'+JSON.stringify(input)
 const key=agent.id+'-started'
 const intent=z.strictObject({job:z.literal(id),mode:z.literal(job.mode),source:z.literal(agent.id),target:z.literal(target),
   digest:z.literal(hash(prompt)),started:z.iso.datetime()})
 const result=intent.extend({completed:z.iso.datetime(),session:sessionId,usage:turn,answer:schema})
 const prior=read(id,key),saved=read(id,agent.id)
 if(prior!==undefined||saved!==undefined||!launch){
   if(saved===undefined)throw Error('Missing or uncertain triage result')
   const started=intent.parse(prior)
   const record=result.parse(saved)
   if(record.started!==started.started||record.completed<record.started||record.started<job.start)throw Error('Triage intent mismatch')
   return record
 }
 const started=intent.parse({job:id,mode:job.mode,source:agent.id,target,digest:hash(prompt),started:new Date().toISOString()})
 claim(id,key,started)
 reserve(id,agent.id==='diagnosis'?'diagnosis':'remediation')
 const stdout=launch(prompt)
 const native=parseResult(stdout)
 if(!native?.session)throw Error('Unverified Tirion session')
 const data=response.parse(JSON.parse(stdout))
 const {input_tokens,cached_input_tokens,output_tokens,provider_request_attempts}=data.usage.turn
 const record=result.parse({...started,completed:new Date().toISOString(),session:native.session,
   usage:{input_tokens,cached_input_tokens,output_tokens,provider_request_attempts},answer:JSON.parse(data.final_text)})
 save(id,agent.id,record)
 return record
}

function review(job:Meta,handoff?:unknown,launch?:(prompt:string)=>string){
 const measured=summary(job)
 const first=exchange(job,diagnosis,remediation.id,measured,finding)
 if(launch&&handoff!==JSON.stringify(first.answer))throw Error('Invalid diagnosis handoff')
 const second=exchange(job,remediation,'worker',{...measured,...first.answer},choice,launch)
 if(first.completed>second.started||first.session===second.session)throw Error('Reused triage session')
 return {first,second}
}
export function authorized(job:Meta){
 const {first,second}=review(job)
 return first.answer.finding==='duplicate-credit'&&second.answer.decision==='ignore-id-conflict'
}

export function triage(job:Meta,launch=askTirion){
 const agents=needsTriage(job)?[diagnosis,remediation]:[]
 const retry={maxAttempts:1}
 const steps=agents.length?[
   agentStep(diagnosis.id,diagnosis,{input:'Diagnose confirmed baseline',retry}),
   agentStep(remediation.id,remediation,{inputFrom:'nodes.diagnosis.content',retry})
 ]:[]
 const provider:ModelProvider={id:providerId,supports:['text'],async generate({agent,messages,tools}){
   if(tools.length||!agents.some(a=>a.id===agent.id))throw Error('Unexpected triage request')
   // Never forward Omega system messages, history, or tool results to the CLI.
   const record=agent.id===diagnosis.id?exchange(job,diagnosis,remediation.id,summary(job),finding,launch):
     review(job,messages.at(-1)?.content,launch).second
   return {content:JSON.stringify(record.answer),usage:{inputTokens:record.usage.input_tokens,outputTokens:record.usage.output_tokens}}
 }}
 return {agents,steps,provider}
}
