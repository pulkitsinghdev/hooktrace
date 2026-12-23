import {spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {describe,expect,it,onTestFinished,vi} from 'vitest'
import {grade,names} from '../src/policy.mjs'
import {assertTransport,parseResult,transportReason} from '../src/worker.ts'
import {runLocalOmega,type LocalOmegaCheckpoint,type LocalAsk} from '../src/local-omega.ts'
import {localArgs,parseLocalResult,createLocalWitness,checkWireReply,localTurnReceiptSchema} from '../src/local-tirion.ts'
import {journalDigest,journalRole,journalSnapshot,journalHasJob,readJournalSnapshot} from '../src/local-journal.ts'
import {assertAuditUsrMounts,assertLocalKernelState,localChildEnv} from '../src/local-isolation.ts'
import {localModels,verifyInstalledTag} from '../src/local-model.ts'

import {exercise} from '../src/scenarios.ts'
import {rows as validatedRows} from '../src/triage.ts'
import {write as faulty} from '../fixtures/red.ts'

// Synthetic fixtures only: no model server, credentials, or live inference.
const model='qwen2.5-coder:1.5b'
const prompt='evaluate local fixture'
const hash=(v:string)=>createHash('sha256').update(v).digest('hex')
function baseline(){
 const effects=[2,8,0,1,0,0,2,2]
 const codes=[[204,204],Array<number>(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]]
 return names.map((name,i)=>({name,effects:effects[i],codes:codes[i],
  deliveries:[],timeline:['PRIVATE_TIMELINE_MARKER'],...grade(name,effects[i],codes[i])}))
}

describe('old hosted path stays locked',()=>{
 it('refuses dispatch even with local model configuration present',()=>{
  vi.stubEnv('OLLAMA_HOST','http://127.0.0.1:11434')
  try{expect(()=>assertTransport()).toThrow(transportReason)}finally{vi.unstubAllEnvs()}
 })
})

describe('native Omega agents over a mocked transport',()=>{
 it('passes a validated first finding to the second role, without replaying raw traces',async()=>{
  const ask=vi.fn<(role:'diagnosis'|'remediation',prompt:string)=>Promise<string>>()
   .mockResolvedValueOnce('{"count":9,"finding":"duplicate-credit"}').mockResolvedValueOnce('{"count":9,"decision":"recommend-idempotency"}')
  const result=await runLocalOmega(baseline(),ask)
  expect(ask.mock.calls.map(([role])=>role)).toEqual(['diagnosis','remediation'])
  const [a,b]=ask.mock.calls.map(([,text])=>text)
  expect(a+b).not.toContain('PRIVATE_TIMELINE_MARKER')
  expect(a).toContain('Sequential')
  const firstPayload=JSON.parse(a.split('\n')[1])
  const reviewPayload=JSON.parse(b.split('\n')[1])
  expect(firstPayload).not.toHaveProperty('diagnosis')
  expect(reviewPayload).toMatchObject({measurementDigest:result.measurementDigest,diagnosisDigest:result.diagnosisDigest,
   diagnosis:{finding:'duplicate-credit'},rows:firstPayload.rows})
  expect(a.split('\n').at(-1)).toBe('Passed: 5 of 8. Failed: Sequential, Concurrent, Crash and retry. Excess credits (count): 9. Answer:')
  expect(b.split('\n').at(-1)).toBe('Passed: 5 of 8. Failed: Sequential, Concurrent, Crash and retry. Excess credits (count): 9. Finding: duplicate-credit. Answer:')
  expect(firstPayload.rows).toHaveLength(8)
  expect(firstPayload.observations).toEqual({passed:5,failures:['Sequential','Concurrent','Crash and retry'],excessCredits:9})
  expect(reviewPayload.observations).toEqual(firstPayload.observations)
  expect(reviewPayload).not.toHaveProperty('decision')
  expect(result).toMatchObject({diagnosis:{finding:'duplicate-credit'},review:{decision:'recommend-idempotency'}})
  for(const value of [result.measurementDigest,result.diagnosisDigest])expect(value).toMatch(/^[a-f0-9]{64}$/)
 })
 it('summarizes clean measurements without preselecting a finding or review',async()=>{
  const clean=baseline().map(row=>({...row,effects:row.expected,pass:true}))
  await runLocalOmega(clean,async(role,text)=>{
   const task=JSON.parse(text.split('\n')[1])
   expect(task.observations).toEqual({passed:8,failures:[],excessCredits:0})
   expect(task).not.toHaveProperty('decision')
   if(role==='diagnosis'){
    expect(task).not.toHaveProperty('diagnosis')
    return '{"count":0,"finding":"no-fault-observed"}'
   }
   expect(text.split('\n').at(-1)).toBe('Passed: 8 of 8. Failed: none. Excess credits (count): 0. Finding: no-fault-observed. Answer:')
   expect(task.diagnosis.finding).toBe('no-fault-observed')
   return '{"count":0,"decision":"no-change"}'
  })
 })
 it('uses identical example sets across fixtures and rejects an actual conflicting review',async()=>{
  const examples:string[]=[]
  const clean=baseline().map(row=>({...row,effects:row.expected,pass:true}))
  for(const rows of [baseline(),clean]){
   const fixture:LocalAsk=async(role,text)=>{
    const sample=text.split('\n').slice(2,-1).join('\n')
    expect(sample).not.toMatch(/[0-9]/)
    expect(sample.match(/"count":N/g)).toHaveLength(3)
    examples.push(sample)
    if(role==='diagnosis')return rows===clean?'{"count":0,"finding":"no-fault-observed"}':'{"count":9,"finding":"duplicate-credit"}'
    return rows===clean?'{"count":0,"decision":"recommend-idempotency"}':'{"count":9,"decision":"recommend-idempotency"}'
   }
   if(rows===clean)await expect(runLocalOmega(rows,fixture)).rejects.toThrow(/contradicted/)
   else await runLocalOmega(rows,fixture)
  }
  expect(examples.slice(2)).toEqual(examples.slice(0,2))
 })
 it('recovers at the native Omega role boundary and refuses mismatched evidence',async()=>{
  const rows=baseline(),checkpoints:LocalOmegaCheckpoint[]=[]
  const fixture:LocalAsk=async(role)=>role==='diagnosis'?'{"count":9,"finding":"duplicate-credit"}':'{"count":9,"decision":"recommend-idempotency"}'
  const initial=await runLocalOmega(rows,fixture,{saveCheckpoint:cp=>{checkpoints.push(cp)}})
  const checkpoint=checkpoints.find(cp=>cp.checkpoint.nextNodeIds.join()==='remediation')
  expect(checkpoint).toBeDefined()
  const ask=vi.fn(fixture),replay=vi.fn(fixture)
  expect(await runLocalOmega(rows,ask,{checkpoint,replay})).toEqual(initial)
  expect(ask.mock.calls.map(c=>c[0])).toEqual(['remediation'])
  expect(replay.mock.calls.map(c=>c[0])).toEqual(['diagnosis'])
  ask.mockClear()
  await expect(runLocalOmega(rows,ask,{checkpoint,replay:async()=>'{"finding":"uncertain"}'})).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const finished=checkpoints.find(cp=>cp.checkpoint.phase==='finished')
  expect(finished).toBeDefined()
  expect(await runLocalOmega(rows,ask,{checkpoint:finished,replay:fixture})).toEqual(initial)
  expect(ask).not.toHaveBeenCalled()
 })
 it('accepts a clean fixture only with independent observations and a no-change review',async()=>{
  const healthy=baseline().map(row=>({...row,effects:row.expected,...grade(row.name,row.expected,row.codes)}))
  const ask=vi.fn<LocalAsk>().mockResolvedValueOnce('{"count":0,"finding":"no-fault-observed"}').mockResolvedValueOnce('{"count":0,"decision":"no-change"}')
  expect(await runLocalOmega(healthy,ask)).toMatchObject({diagnosis:{finding:'no-fault-observed'},review:{decision:'no-change'}})
  expect(ask).toHaveBeenCalledTimes(2)
 })
 it('rejects wrong or missing measured counts even when the labels look right',async()=>{
  for(const invalid of ['{"finding":"duplicate-credit"}','{"count":0,"finding":"duplicate-credit"}']){
   await expect(runLocalOmega(baseline(),async()=>invalid)).rejects.toThrow(/JSON|credits/)
  }
  await expect(runLocalOmega(baseline(),async role=>role==='diagnosis'?
    '{"count":9,"finding":"duplicate-credit"}':'{"count":0,"decision":"recommend-idempotency"}')).rejects.toThrow(/credits/)
 })
 it('never asks the reviewer after a malformed or overbroad finding',async()=>{
  const ask=vi.fn(async()=>'{"finding":"duplicate-credit","execute":"anything"}')
  await expect(runLocalOmega(baseline(),ask)).rejects.toThrow()
  expect(ask).toHaveBeenCalledTimes(1)
 })
 it('rejects missing scenarios before any model call',async()=>{
  const ask=vi.fn(async()=>'{}')
  await expect(runLocalOmega(baseline().slice(1),ask)).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
 })
})

type Result={session:string;value:string}
function journalFixture(){
 const directory=mkdtempSync(join(tmpdir(),'hooktrace-journal-test-'))
 onTestFinished(()=>rmSync(directory,{recursive:true,force:true}))
 const binding={directory,jobId:randomUUID(),revision:'a'.repeat(40),measurementDigest:journalDigest(baseline()),
  role:'diagnosis' as const,model,transport:'ollama',prompt}
 function inspect(x:unknown){
  if(!x||typeof x!=='object'||!('session' in x)||typeof x.session!=='string'||
     !('value' in x)||typeof x.value!=='string')throw new Error('invalid synthetic receipt')
  return {sessionId:x.session,result:{session:x.session,value:x.value} satisfies Result}
 }
 return {directory,binding,inspect}
}

describe('restart and linkage: SQLite, no inference',()=>{
 it('keeps the same measured snapshot for resume without silently running it again',async()=>{
  const {binding,inspect}=journalFixture()
  const create=vi.fn(async()=>({session:'sess_snapshot',value:'observation'}))
  const validated=(x:unknown)=>inspect(x).result
  const load=(revision:string)=>journalSnapshot(binding.directory,binding.jobId,revision,'measurements',create,validated)
  expect(await load(binding.revision)).toEqual({session:'sess_snapshot',value:'observation'})
  expect(await load(binding.revision)).toEqual({session:'sess_snapshot',value:'observation'})
  await expect(load('b'.repeat(40))).rejects.toThrow()
  expect(create).toHaveBeenCalledTimes(1)
 })
 it('reuses two validated results after reopening; no model repeats',async()=>{
  const {binding,inspect}=journalFixture()
  const execute=vi.fn(async()=>({session:'sess_diagnosis',value:'finding'}))
  const done=await journalRole(binding,execute,inspect)
  const review={...binding,role:'remediation' as const,prompt:'review fixture',priorReceiptDigest:done.receiptDigest}
  const reviewExecute=vi.fn(async()=>({session:'sess_review',value:'decision'}))
  const reviewed=await journalRole(review,reviewExecute,inspect)
  expect(reviewed.reused).toBe(false)
  expect((await journalRole(binding,execute,inspect))).toMatchObject({...done,reused:true})
  expect((await journalRole(review,reviewExecute,inspect))).toMatchObject({...reviewed,reused:true})
  expect(execute).toHaveBeenCalledTimes(1)
  expect(reviewExecute).toHaveBeenCalledTimes(1)
 })
 it('prevents a racing second caller from opening the same role',async()=>{
  const {binding,inspect}=journalFixture()
  let release!:()=>void
  let began!:()=>void
  const started=new Promise<void>(ok=>{began=ok})
  const waiting=new Promise<void>(ok=>{release=ok})
  const execute=vi.fn(async()=>{began();await waiting;return {session:'sess_single',value:'result'}})
  const first=journalRole(binding,execute,inspect)
  await started
  try{await expect(journalRole(binding,execute,inspect)).rejects.toThrow()}finally{release()}
  expect((await first).reused).toBe(false)
  expect(execute).toHaveBeenCalledTimes(1)
 })
 it('preserves uncertainty on throw and refuses implicit retries',async()=>{
  const {binding,inspect}=journalFixture()
  const execute=vi.fn(async()=>{throw Error('simulated disconnect')})
  await expect(journalRole(binding,execute,inspect)).rejects.toThrow()
  await expect(journalRole(binding,execute,inspect)).rejects.toThrow()
  expect(execute).toHaveBeenCalledTimes(1)
 })
 it('rejects an unbound reviewer before launch',async()=>{
  const {binding,inspect}=journalFixture()
  const execute=vi.fn(async()=>({session:'sess_review',value:'decision'}))
  await expect(journalRole({...binding,role:'remediation',priorReceiptDigest:'a'.repeat(64)},execute,inspect)).rejects.toThrow()
  expect(execute).not.toHaveBeenCalled()
 })
 it('rejects reused native sessions and does not replay the ambiguous reviewer',async()=>{
  const {binding,inspect}=journalFixture()
  const bad=vi.fn(async()=>({session:'sess_same',value:'review'}))
  const first=await journalRole(binding,async()=>({session:'sess_same',value:'diagnosis'}),inspect)
  const second={...binding,role:'remediation' as const,prompt:'r',priorReceiptDigest:first.receiptDigest}
  await expect(journalRole(second,bad,inspect)).rejects.toThrow()
  await expect(journalRole(second,bad,inspect)).rejects.toThrow()
  expect(bad).toHaveBeenCalledTimes(1)
 })
 it('does not trust old evidence after prompt, revision or measurements changed',async()=>{
  const {binding,inspect}=journalFixture()
  const execute=vi.fn(async()=>({session:'sess_original',value:'answer'}))
  await journalRole(binding,execute,inspect)
  for(const replacement of [{prompt:'different'}, {revision:'b'.repeat(40)}, {measurementDigest:'0'.repeat(64)}])
   await expect(journalRole({...binding,...replacement},execute,inspect)).rejects.toThrow()
  expect(execute).toHaveBeenCalledTimes(1)
 })
 it('fails closed on a modified durable receipt without replay',async()=>{
  const {directory,binding,inspect}=journalFixture()
  const execute=vi.fn(async()=>({session:'sess_original',value:'answer'}))
  await journalRole(binding,execute,inspect)
  const db=new DatabaseSync(join(directory,'local-journal.sqlite'))
  try{expect(db.prepare('UPDATE receipts SET body=? WHERE job_id=? AND role=?')
   .run('{}',binding.jobId,'diagnosis').changes).toBe(1)}finally{db.close()}
  await expect(journalRole(binding,execute,inspect)).rejects.toThrow()
  expect(execute).toHaveBeenCalledTimes(1)
 })
})

describe('independent observations stay authoritative',()=>{
 it('does not allow positive reviews unsupported by a validated diagnosis',async()=>{
  const ask=vi.fn<(role:'diagnosis'|'remediation',prompt:string)=>Promise<string>>()
   .mockResolvedValueOnce('{"count":9,"finding":"uncertain"}').mockResolvedValueOnce('{"count":9,"decision":"recommend-idempotency"}')
  await expect(runLocalOmega(baseline(),ask)).rejects.toThrow()
  expect(ask).toHaveBeenCalledTimes(2)
 })
 it('does not accept a clean bill of health for a reproduced duplicate',async()=>{
  const ask=vi.fn(async()=>'{"count":0,"finding":"no-fault-observed"}')
  await expect(runLocalOmega(baseline(),ask)).rejects.toThrow()
  expect(ask).toHaveBeenCalledTimes(1)
 })
})
function localOutput(){
 return {session_id:'sess_fixture1',outcome:{status:'completed'},exit_code:0,provider:'ollama',
  effective_model:model,sandbox_degraded:false,approval_bypass:false,final_text:'{"finding":"uncertain"}',
  usage:{turn:{input_tokens:12,output_tokens:5,provider_request_attempts:1}}}
}
describe('local native receipt parsing (synthetic JSON)',()=>{
 it('binds the reported local model and turn to the submitted prompt',()=>{
  const r=localOutput()
  const parsed=parseLocalResult(JSON.stringify(r),model,prompt)
  expect(parsed).toMatchObject({session:r.session_id,provider:'ollama',model,finalText:r.final_text,
   attempts:1,inputTokens:12,outputTokens:5,promptSha256:hash(prompt)})
  expect(parsed.resultSha256).toMatch(/^[a-f0-9]{64}$/)
  expect(parseResult(JSON.stringify(r))).toBeNull() // not convertible to a hosted receipt
 })
 it.each([
  {provider:'openai_codex'},{effective_model:'qwen:cloud'},{effective_model:'unreported'},
  {approval_bypass:true},{sandbox_degraded:true},{outcome:{status:'interrupted'}},
  {exit_code:1},{session_id:null},{usage:{}},
  {usage:{turn:{input_tokens:0,output_tokens:2,provider_request_attempts:1}}},
  {usage:{turn:{input_tokens:2,output_tokens:0,provider_request_attempts:1}}},
  {usage:{turn:{input_tokens:2,output_tokens:2,provider_request_attempts:2}}},
 ])('does not accept contradictory or absent native evidence %j',delta=>{
  expect(()=>parseLocalResult(JSON.stringify({...localOutput(),...delta}),model,prompt)).toThrow()
 })
 it('does not infer success from malformed stdout',()=>{
  expect(()=>parseLocalResult('unparseable',model,prompt)).toThrow()
 })
 it('builds a single stdin turn with tools and network denied',()=>{
  const args=localArgs(model)
  for(const [opt,value] of [['--prompt','-'],['--access','manual'],['--max-model-requests','1'],['--deny-tool','*']]){
   expect(args).toContain(opt)
   expect(args[args.indexOf(opt)+1]).toBe(value)
  }
  for(const opt of ['--no-subagents','--no-memory-auto-save','--allow-network=deny'])expect(args).toContain(opt)
 })
})

describe('contradictory upstream accounting',()=>{
 it('rejects an Ollama label over a hosted pricing or request record',()=>{
  const native=localOutput()
  const price={billing:'subscription',provider_profile:'chatgpt',provider:'openai_codex',model:'NOT_LOCAL'}
  const hiddenRequest={sequence:1,attempt:1,response_accepted:true,settlement:'settled',requested_provider:'openai_codex',
   provider_profile:'chatgpt',served_model:'NOT_LOCAL',requested_service_tier:'standard',reasoning_effort:'medium'}
  for(const usage of [{...native.usage,pricing_status:[price]}, {turn:{...native.usage.turn,provider_requests:[hiddenRequest]}}])
   expect(()=>parseLocalResult(JSON.stringify({...native,usage}),model,prompt)).toThrow()
 })
})

const caps=['Inh','Prm','Eff','Bnd','Amb'].map(k=>'Cap'+k+':\t0000000000000000').join('\n')
const status='Name:\tnode\nUid:\t1000\t1000\t1000\t1000\n'+caps+'\nNoNewPrivs:\t1\n'
const dev='Inter-|   Receive                                                |  Transmit\n'+
 ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n'+
 '    lo:       0       0    0    0    0     0          0         0        0       0    0    0    0     0       0          0\n'
const routes='Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n'

describe('local execution boundary with synthetic kernel and Ollama metadata',()=>{
 it('accepts only the plain read-only /usr view, never a nested WSL mount',()=>{
  const root={at:'/usr',fs:'ext4',opts:['ro','nosuid','nodev']}
  const drivers={at:'/usr/lib/wsl/drivers',fs:'9p',opts:['ro','nosuid','nodev','noatime']}
  expect(()=>assertAuditUsrMounts([root])).not.toThrow()
  for(const entries of [[],[root,root],[{...root,opts:['rw']}],[{...root,fs:'9p'}],
    [root,drivers],[root,{...drivers,opts:['rw']}],[root,{...drivers,at:'/usr/other'}],
    [root,{...drivers,fs:'tmpfs'}],[root,{...drivers,at:'/usr/lib/wsl/lib',fs:'overlay'}]])
    expect(()=>assertAuditUsrMounts(entries)).toThrow('Local audit blocked')
 })
 it('permits only a non-root, loopback-only, no-new-privileges environment',()=>{
  expect(()=>assertLocalKernelState('linux',status,dev,routes)).not.toThrow()
  const bad= [
   ['win32',status,dev,routes],['linux',status.replaceAll('1000','0'),dev,routes],
   ['linux',status.replace('NoNewPrivs:\t1','NoNewPrivs:\t0'),dev,routes],
   ['linux',status.replace('CapBnd:\t0000000000000000','CapBnd:\t0000000000000001'),dev,routes],
   ['linux',status,dev+dev.split('\n')[2].replace('lo:','eth0:')+'\n',routes],
   ['linux',status,dev,routes+'eth0\t00000000\t0102A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n'],
  ]
  for(const [os,st,dv,rt] of bad)expect(()=>assertLocalKernelState(os,st,dv,rt)).toThrow()
 })
 it('does not leak inherited API keys, auth sockets, proxies, or preloads into the child',()=>{
  for(const key of ['OPENAI_API_KEY','ANTHROPIC_API_KEY','SSH_AUTH_SOCK','NODE_OPTIONS','HTTPS_PROXY','GITHUB_TOKEN','AWS_ACCESS_KEY_ID'])
   vi.stubEnv(key,'PRIVATE_STUB')
  try{
   const home=mkdtempSync(join(tmpdir(),'hooktrace-home-test-'))
   onTestFinished(()=>rmSync(home,{recursive:true,force:true}))
   const env=localChildEnv(home,model)
   expect(Object.values(env)).not.toContain('PRIVATE_STUB')
   expect(env.HOME).toBe(home)
   expect(()=>localChildEnv(home,'fake:cloud')).toThrow()
  }finally{vi.unstubAllEnvs()}
 })
 it('requires a unique exact locally installed non-cloud quantization and model digest',()=>{
  const row={name:model,model,digest:localModels[model].digest,details:{format:'gguf',family:'qwen2',families:['qwen2'],parameter_size:'1.5B',quantization_level:'Q4_K_M'}}
  expect(verifyInstalledTag(model,{models:[row]})).toEqual({model,digest:row.digest})
  for(const models of [[row,row],[{...row,digest:'not-a-digest'}],[{...row,details:{quantization_level:'F16'}}],
   [{...row,remote_host:'remote.invalid'}],[{...row,remote_model:'paid'}]]){
   expect(()=>verifyInstalledTag(model,{models})).toThrow()
  }
 })
 it('does not accept empty tags or swapped model identity',()=>{
  expect(()=>verifyInstalledTag(model,{models:[]})).toThrow()
  expect(()=>verifyInstalledTag(model,{models:[{name:'different',digest:'a'.repeat(64)}]})).toThrow()
 })
})

describe('wire witness: one bounded call and final-frame attestation',()=>{
 const wire={model,message:{role:'assistant',content:'{"finding":"uncertain"}'},done:true,
  done_reason:'stop',prompt_eval_count:12,eval_count:5}
 const native={finalText:wire.message.content,inputTokens:12,outputTokens:5}
 const bytes=(obj:unknown)=>Buffer.from(JSON.stringify(obj))
 it('attests streaming frames independently of the CLI receipt',()=>{
  const first={model,message:{role:'assistant',content:'{"finding":'},done:false}
  const last={...wire,message:{role:'assistant',content:'"uncertain"}'}}
  const body=Buffer.from([first,last].map(v=>JSON.stringify(v)).join('\n'))
  expect(checkWireReply(body,model)).toEqual(native)
  const witness=createLocalWitness()
  expect(()=>witness.confirm(native)).toThrow()
  witness.reserve();witness.accept(body,model)
  expect(()=>witness.confirm(native)).not.toThrow()
  expect(()=>witness.confirm({...native,inputTokens:99})).toThrow()
  expect(()=>witness.confirm({...native,finalText:'different'})).toThrow()
  expect(()=>witness.reserve()).toThrow()
 })
 it('will not attest a truncated stream, tool call, alien model or missing usage',()=>{
  for(const delta of [{done:false},{done_reason:'length'},{model:'qwen2.5-coder:0.5b'},
   {message:{...wire.message,tool_calls:[]}},{prompt_eval_count:0}]){
   expect(()=>checkWireReply(bytes({...wire,...delta}),model)).toThrow()
  }
 })
})

describe('measurement, native Omega, and durable receipt integration',()=>{
 it('measures the real sample, interrupts after diagnosis, and only calls the reviewer on resume',async()=>{
  const {directory,binding:{jobId,revision}}=journalFixture()
  const measure=vi.fn(()=>exercise(faulty))
  const measured=await journalSnapshot<ReturnType<typeof validatedRows.parse>>(directory,jobId,revision,'measurements',measure,v=>validatedRows.parse(v))
  expect(measured.find(r=>r.name==='Crash and retry')).toMatchObject({effects:2,codes:[0,204],pass:false})
  expect(measured.find(r=>r.name==='Distinct IDs')).toMatchObject({effects:2,codes:[204,204],pass:true})
  expect(journalHasJob(directory,jobId,revision)).toBe(true)
  const measurementDigest=journalDigest(measured)
  const modelDigest='d'.repeat(64),cliSha256='c'.repeat(64),cliVersion='synthetic-fixture'
  const ask=vi.fn(async(role:Parameters<LocalAsk>[0],text:string)=>{
   const finding=role==='diagnosis'?'{"count":9,"finding":"duplicate-credit"}':'{"count":9,"decision":"recommend-idempotency"}'
   const raw=JSON.stringify({...localOutput(),session_id:'sess_'+role,final_text:finding})
   const base=parseLocalResult(raw,model,text)
   const startedAt=new Date().toISOString()
   return localTurnReceiptSchema.parse({...base,startedAt,endedAt:new Date().toISOString(),modelDigest,cliSha256,cliVersion,ollamaVersion:'0.40.25',
    nativeRequestSha256:hash(text),nativeResponseSha256:hash(finding)})
  })
  function journalExchange(){
   let priorReceiptDigest:string|undefined
   return (readOnly:boolean):LocalAsk=>async(role,prompt)=>{
    const result=await journalRole({directory,jobId,revision,measurementDigest,model,
     transport:'tirion-local-ollama:'+modelDigest+':'+cliSha256,role,prompt,priorReceiptDigest:role==='remediation'?priorReceiptDigest:undefined},
    ()=>ask(role,prompt),value=>{
     const receipt=localTurnReceiptSchema.parse(value)
     expect(receipt.promptSha256).toBe(hash(prompt))
     return {sessionId:receipt.session,result:receipt}
    },{readOnly})
    if(role==='diagnosis')priorReceiptDigest=result.receiptDigest
    return result.result.finalText
   }
  }
  const inspectCheckpoint=(value:unknown)=>{
   expect(value).toMatchObject({version:1,checkpoint:{nextNodeIds:['remediation']}})
   return value as LocalOmegaCheckpoint
  }
  await expect(runLocalOmega(measured,journalExchange()(false),{async saveCheckpoint(value){
   if(value.checkpoint.nextNodeIds.join()!=='remediation')return
   await journalSnapshot(directory,jobId,revision,'after-diagnosis',async()=>value,inspectCheckpoint)
   throw Error('simulated stop before reviewer')
  }})).rejects.toThrow()
  expect(ask.mock.calls.map(([role])=>role)).toEqual(['diagnosis'])
  const checkpoint=readJournalSnapshot(directory,jobId,revision,'after-diagnosis',inspectCheckpoint)
  const original=readJournalSnapshot(directory,jobId,revision,'measurements',v=>validatedRows.parse(v))
  expect(checkpoint).toBeDefined()
  expect(original).toEqual(measured)
  const resumed=journalExchange()
  expect(await runLocalOmega(original,resumed(false),{checkpoint,replay:resumed(true)})).toMatchObject({
   diagnosis:{finding:'duplicate-credit'},review:{decision:'recommend-idempotency'},
  })
  expect(ask.mock.calls.map(([role])=>role)).toEqual(['diagnosis','remediation'])
  expect(measure).toHaveBeenCalledTimes(1)
 },45000)

 it.skipIf(process.platform==='win32')('survives an actual SIGKILL after the durable claim without relaunch',async()=>{
  const {binding,inspect}=journalFixture()
  const code=`
   import {journalRole} from './src/local-journal.ts'
   await journalRole(JSON.parse(process.argv[1]),async()=>{
    process.kill(process.pid,'SIGKILL')
    throw Error('SIGKILL unexpectedly returned')
   },()=>{throw Error('No completed result expected')})
  `
  const child=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',code,JSON.stringify(binding)],{
   cwd:fileURLToPath(new URL('..',import.meta.url)),env:{PATH:process.env.PATH,TEMP:tmpdir(),TMPDIR:tmpdir()},timeout:10000,encoding:'utf8',
  })
  expect(child.error).toBeUndefined()
  expect(child.signal,child.stderr).toBe('SIGKILL')
  const db=new DatabaseSync(join(binding.directory,'local-journal.sqlite'),{readOnly:true})
  try{
   expect(db.prepare('SELECT COUNT(*) AS n FROM intents WHERE job_id=?').get(binding.jobId)?.n).toBe(1)
   expect(db.prepare('SELECT COUNT(*) AS n FROM receipts WHERE job_id=?').get(binding.jobId)?.n).toBe(0)
  }finally{db.close()}
  const execute=vi.fn(async()=>({session:'sess_replay',value:'unexpected'}))
  for(const readOnly of [true,false]){
   await expect(journalRole(binding,execute,inspect,{readOnly})).rejects.toThrow(/manual review/)
  }
  expect(execute).not.toHaveBeenCalled()
 },15000)

 it('read-only lookup of an absent run never creates a journal or calls its supplied transport',async()=>{
  const {binding,inspect}=journalFixture()
  const absent={...binding,directory:join(binding.directory,'absent')}
  const execute=vi.fn(async()=>({session:'sess_replay',value:'unexpected'}))
  expect(journalHasJob(absent.directory,absent.jobId,absent.revision)).toBe(false)
  expect(readJournalSnapshot(absent.directory,absent.jobId,absent.revision,'measurements',x=>x)).toBeUndefined()
  await expect(journalRole(absent,execute,inspect,{readOnly:true})).rejects.toThrow()
  expect(existsSync(absent.directory)).toBe(false)
  expect(execute).not.toHaveBeenCalled()
 })
})
