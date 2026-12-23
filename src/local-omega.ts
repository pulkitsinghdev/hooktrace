import {createHash} from 'node:crypto'
import {AgentWorkflowRunner,OmegaRuntime,ProviderRegistry,ToolRegistry,agentStep,defineWorkflow,inputStep,outputStep,type AgentSpec,type ModelProvider} from '@future-agi/omega-core'
import {z} from 'zod'
import {confirmed,grade,names} from './policy.mjs'

export type LocalAsk = (role:'diagnosis'|'remediation',prompt:string)=>Promise<string>
type NativeCheckpoint=NonNullable<Parameters<AgentWorkflowRunner['resume']>[2]>['checkpoint']
export type LocalOmegaCheckpoint={version:1,measurementDigest:string,checkpoint:NativeCheckpoint}
export type LocalOmegaOptions={
  checkpoint?:LocalOmegaCheckpoint
  saveCheckpoint?:(value:LocalOmegaCheckpoint)=>void|Promise<void>
  // Verified completed receipt lookup ONLY. Never start a model from replay.
  replay?:LocalAsk
}

// Only a small, verified projection of the eight measured scenarios leaves this
// module. Do not forward trace strings, HTTP headers, filesystem paths or code.
const summaryRow=z.object({
  name:z.string().max(32),effects:z.int().min(0).max(1_000_000),
  codes:z.array(z.int().min(0).max(599)).min(1).max(8),
  expected:z.int().min(0).max(2),pass:z.boolean(),
})
const finding=z.strictObject({count:z.int().nonnegative(),finding:z.enum(['duplicate-credit','no-fault-observed','uncertain'])})
const decision=z.strictObject({count:z.int().nonnegative(),decision:z.enum(['recommend-idempotency','no-change','block'])})
const providerId='local-audit-only'
const diagnostician:AgentSpec={id:'diagnosis',name:'Measured retry diagnostician',model:providerId,tools:[],instructions:[
  'Audit synthetic webhook deliveries. Each row includes expected and actual SQLite credit counts and acknowledgement codes (0 means no acknowledgement).',
  'If sequential, concurrent and crash retries overcredit, and distinct IDs and rejected deliveries are correct, choose duplicate-credit.',
  'If every scenario passes, choose no-fault-observed. Otherwise choose uncertain. Give the excess credit count first and then the finding in JSON.',
].join(' ')}
const reviewer:AgentSpec={id:'remediation',name:'Independent remediation reviewer',model:providerId,tools:[],instructions:[
  'Review a diagnosis independently against the eight measured scenarios. Recommend only; do not change files.',
  'For a supported duplicate-credit finding with distinct IDs and denials preserved choose recommend-idempotency.',
  'For a supported no-fault-observed finding with every row passing choose no-change. Otherwise choose block. Give the excess credit count first and then the decision in JSON.',
].join(' ')}

const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
function answer<T>(text:string,schema:z.ZodType<T>):T{
  if(typeof text!=='string'||!text.length||text.length>512)throw Error('Invalid local model response size')
  try{return schema.parse(JSON.parse(text))}catch{throw Error('Local role returned invalid decision JSON')}
}

export async function runLocalOmega(measurements:unknown,ask:LocalAsk,options:LocalOmegaOptions={}){
  const rows=z.array(summaryRow).length(names.length).parse(measurements)
  for(const [i,row] of rows.entries()){
    const scored=grade(row.name,row.effects,row.codes)
    if(row.name!==names[i]||row.pass!==scored.pass||row.expected!==scored.expected)
      throw Error('Unexpected or inconsistent measured scenario')
  }
  const measurementDigest=digest(rows)
  // Project counts and failures from validated rows, without a fixture label
  // or a preselected finding. Keep all eight rows for independent review.
  const observations={
    passed:rows.filter(r=>r.pass).length,
    failures:rows.filter(r=>!r.pass).map(r=>r.name),
    excessCredits:rows.reduce((sum,r)=>sum+Math.max(0,r.effects-r.expected),0),
  }
  const supported=confirmed(rows)?'duplicate-credit':rows.every(r=>r.pass)?'no-fault-observed':'uncertain'
  // Identical examples for every job. Each role must select its own answer.
  // Never include "supported", the fixture identity or a computed target label.
  const facts='Passed: '+observations.passed+' of '+rows.length+
    '. Failed: '+(observations.failures.join(', ')||'none')+
    '. Excess credits (count): '+observations.excessCredits+'.'
  const examples=[
    'Failed: unexpected failure.',
    'Failed: Sequential, Concurrent, Crash and retry.',
    'Failed: none.',
  ]
  const agents=[diagnostician,reviewer]
  const retry={maxAttempts:1}
  const definition=defineWorkflow({id:'hooktrace-local-audit',name:'Local audit with human remediation',steps:[
    inputStep(),agentStep('diagnosis',diagnostician,{input:measurementDigest,retry}),
    agentStep('remediation',reviewer,{inputFrom:'nodes.diagnosis.content',retry}),
    outputStep('final',{inputFrom:'nodes.remediation.content'}),
  ]}).workflow
  type Diagnosis=z.infer<typeof finding>
  type Review=z.infer<typeof decision>
  const state:{diagnosis?:Diagnosis,review?:Review,handoff?:string,diagnosisDigest?:string,failure?:unknown}={}
  const invoked=new Set<string>()
  async function step(id:string,input:unknown,transport:LocalAsk){
    try{
      if(invoked.has(id))throw Error('Repeated local role')
      invoked.add(id)
      if(id==='diagnosis'&&input===measurementDigest&&!state.diagnosis){
        const prompt=[diagnostician.instructions,JSON.stringify({measurementDigest,rows,observations}),
          'Examples only. N stands for the measured excess credit count. Copy the integer from the final case.',
          examples[0]+' Answer: {"count":N,"finding":"uncertain"}',
          examples[1]+' Answer: {"count":N,"finding":"duplicate-credit"}',
          examples[2]+' Answer: {"count":N,"finding":"no-fault-observed"}',
          'Measured case:',facts+' Answer:',
        ].join('\n')
        const result=answer(await transport('diagnosis',prompt),finding)
        if(result.count!==observations.excessCredits)throw Error('Diagnosis contradicted excess credits')
        if(result.finding!=='uncertain'&&result.finding!==supported)throw Error('Diagnosis contradicted measurements')
        state.diagnosis=result
        state.diagnosisDigest=digest({measurementDigest,diagnosis:result})
        state.handoff=JSON.stringify({measurementDigest,diagnosisDigest:state.diagnosisDigest,diagnosis:result})
        return {content:state.handoff}
      }
      if(id==='remediation'&&state.diagnosis&&state.handoff&&input===state.handoff&&!state.review){
        const prompt=[reviewer.instructions,JSON.stringify({measurementDigest,diagnosisDigest:state.diagnosisDigest,rows,observations,diagnosis:state.diagnosis}),
          'Examples only. N stands for the measured excess credit count. Check the diagnosis and copy the integer from the final case.',
          examples[0]+' Finding: uncertain. Answer: {"count":N,"decision":"block"}',
          examples[1]+' Finding: duplicate-credit. Answer: {"count":N,"decision":"recommend-idempotency"}',
          examples[2]+' Finding: no-fault-observed. Answer: {"count":N,"decision":"no-change"}',
          'Measured case:',facts+' Finding: '+state.diagnosis.finding+'. Answer:',
        ].join('\n')
        const result=answer(await transport('remediation',prompt),decision)
        if(result.count!==observations.excessCredits)throw Error('Review contradicted excess credits')
        const allowed=state.diagnosis.finding==='duplicate-credit'?'recommend-idempotency':state.diagnosis.finding==='no-fault-observed'?'no-change':'block'
        if(result.decision!=='block'&&result.decision!==allowed)throw Error('Review contradicted grounded diagnosis')
        state.review=result
        return {content:JSON.stringify(result)}
      }
      throw Error('Invalid Omega role or upstream handoff')
    }catch(error){state.failure=error;throw error}
  }
  const provider:ModelProvider={id:providerId,supports:['text'],async generate({agent,messages,tools}){
    if(tools.length)throw Error('Unexpected local audit tools')
    return step(agent.id,messages.at(-1)?.content,ask)
  }}
  const providers=new ProviderRegistry()
  providers.register(provider)
  const runner=new AgentWorkflowRunner({runtime:new OmegaRuntime({tools:new ToolRegistry(),providers,autoTracing:false}),agents,
    onEvent:async event=>{
      if(event.kind!=='workflow.checkpointed'||!event.checkpoint)return
      const checkpoint=event.checkpoint
      if(checkpoint.phase==='after_superstep'||checkpoint.phase==='finished')
        await options.saveCheckpoint?.({version:1,measurementDigest,checkpoint})
    },
  })
  const saved=options.checkpoint
  if(saved!==undefined){
    const cp=saved.checkpoint
    const order=['input','diagnosis','remediation','final']
    const input=z.object({measurementDigest:z.literal(measurementDigest)}).safeParse(cp?.state?.input)
    if(saved.version!==1||saved.measurementDigest!==measurementDigest||!input.success||
      !Array.isArray(cp.completedNodeIds)||!Array.isArray(cp.nextNodeIds)||
      !['after_superstep','finished'].includes(cp.phase))throw Error('Invalid local Omega checkpoint')
    const n=cp.completedNodeIds.length
    if(n<1||n>4||JSON.stringify(cp.completedNodeIds)!==JSON.stringify(order.slice(0,n))||
      JSON.stringify(cp.nextNodeIds)!==JSON.stringify(order.slice(n,n+1))||
      (cp.phase==='finished'&&n!==4))throw Error('Unexpected local Omega checkpoint frontier')
    // Recover each completed role's verified receipt without issuing inference;
    // a stored checkpoint alone is not proof that a provider turn occurred.
    for(const id of cp.completedNodeIds.filter(x=>x==='diagnosis'||x==='remediation')){
      if(!options.replay)throw Error('Completed receipt inspection required for checkpoint replay')
      const nodes=z.record(z.string(),z.unknown()).parse(cp.state.nodes)
      const actual=z.object({content:z.string()}).parse(nodes[id]).content
      const expected=await step(id,id==='diagnosis'?measurementDigest:state.handoff,options.replay)
      if(expected.content!==actual)throw Error('Omega checkpoint did not match local role receipt')
    }
  }
  const outcome=saved?.checkpoint.phase==='finished'?{status:'succeeded'}:saved?
    await runner.resume(definition,{input:{measurementDigest}},{checkpoint:saved.checkpoint}):
    await runner.run(definition,{input:{measurementDigest}})
  if(state.failure)throw state.failure
  if(outcome.status!=='succeeded'||!state.diagnosis||!state.diagnosisDigest||!state.review)
    throw Error('Local Omega audit did not complete both roles')
  return {diagnosis:state.diagnosis,review:state.review,measurementDigest,diagnosisDigest:state.diagnosisDigest}
}
