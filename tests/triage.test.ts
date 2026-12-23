import {randomUUID} from 'node:crypto'
import {mkdirSync,rmSync} from 'node:fs'
import {AgentWorkflowRunner,OmegaRuntime,ProviderRegistry,ToolRegistry,defineWorkflow,inputStep,outputStep} from '@future-agi/omega-core'
import {expect,it,onTestFinished,vi} from 'vitest'
import {folder,read,save,type Meta} from '../src/store.ts'
import {authorized,triage} from '../src/triage.ts'
import {brief,source,empty,parseResult} from '../src/worker.ts'
import {grade,names} from '../src/policy.mjs'
import {runStage,verify,report} from '../src/roles.ts'

const turn={input_tokens:120,cached_input_tokens:35,output_tokens:12,provider_request_attempts:1}
const price={billing:'subscription',provider_profile:'chatgpt',provider:'openai_codex',model:'hosted-test-model'}
function output(answer:object,changes:object={}){
 return JSON.stringify({session_id:'sess_'+('finding' in answer?'first':'second'),outcome:{status:'completed'},exit_code:0,
   provider:price.provider,effective_model:price.model,sandbox_degraded:false,approval_bypass:false,
   usage:{pricing_status:[price],turn},final_text:JSON.stringify(answer),...changes})
}
const yes=output({finding:'duplicate-credit'})
const approve=output({decision:'ignore-id-conflict',reason:'retry-overcredit-distinct-preserved'})
function fixture(){
 const job:Meta={id:randomUUID(),mode:'audit',start:new Date().toISOString(),revision:'unit'}
 const {id}=job
 mkdirSync(folder(id),{recursive:true})
 onTestFinished(()=>rmSync(folder(id),{recursive:true,force:true}))
 const scenarios=names.map((name,i)=>{
   const effects=[2,8,0,1,0,0,2,2][i]
   const codes=[[204,204],Array(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]][i]
   return {name,effects,codes,timeline:['private trace'],...grade(name,effects,codes)}
 })
 save(id,'contract',JSON.parse(source('sample/contract.json')))
 save(id,'scenarios',scenarios)
 save(id,'plan',{confirmed:true,brief})
 return {job,scenarios}
}
async function run(job:Meta,launch:(prompt:string)=>string){
 const {agents,steps,provider}=triage(job,launch)
 const runtime=new OmegaRuntime({providers:new ProviderRegistry().register(provider),tools:new ToolRegistry()})
 const workflow=defineWorkflow({id:'unit',name:'unit',steps:[inputStep(),...steps,outputStep('final',{inputFrom:'nodes.remediation.content'})]}).workflow
 return new AgentWorkflowRunner({runtime,agents}).run(workflow,{input:'private input'})
}
it('runs two native nodes, passes only the validated finding, and reuses both receipts',async()=>{
 const {job}=fixture()
 const launch=vi.fn<(prompt:string)=>string>().mockReturnValueOnce(yes).mockReturnValueOnce(approve)
 await run(job,launch)
 expect(launch).toHaveBeenCalledTimes(2)
 const [first,second]=launch.mock.calls.flat()
 expect(first).toContain('Crash and retry')
 expect(second).toContain('"finding":"duplicate-credit"')
 expect(first+second).not.toMatch(/private|write\.ts|sess_/)
 expect(read(job.id,'diagnosis')).toMatchObject({source:'diagnosis',target:'remediation',session:'sess_first',usage:turn})
 expect(read(job.id,'remediation')).toMatchObject({source:'remediation',target:'worker',session:'sess_second',usage:turn})
 expect(authorized(job)).toBe(true)
 expect(await runStage(job,'worker')).toMatchObject({kind:'reference',ok:true})
 await run(job,launch)
 expect(launch).toHaveBeenCalledTimes(2)
 save(job.id,'remediation',{decision:'ignore-id-conflict'})
 expect(()=>authorized(job)).toThrow()
})
it('withholds worker authority when the repair decision has no justification',async()=>{
 const {job}=fixture()
 const launch=vi.fn<(prompt:string)=>string>().mockReturnValueOnce(yes).mockReturnValueOnce(output({decision:'ignore-id-conflict'}))
 await run(job,launch).catch(()=>undefined)
 expect(launch).toHaveBeenCalledTimes(2)
 expect(()=>authorized(job)).toThrow()
 expect(read(job.id,'worker')).toBeUndefined()
})
it.each([[yes,output({decision:'block'})],[output({finding:'uncertain'}),approve]])('requires agreement before worker execution',async(first,second)=>{
 const {job}=fixture()
 await run(job,vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second))
 expect(await runStage(job,'worker')).toMatchObject({kind:'none',ok:false})
})
it.each([output({finding:'duplicate-credit',extra:'unsafe'}),output({},{session_id:null}),output({},{final_text:'x'.repeat(257)}),
 output({},{usage:{pricing_status:[price],turn:{...turn,provider_request_attempts:2}}}),output({},{usage:{turn,pricing_status:[]}})])('stops on bad evidence and never repeats an uncertain launch',async invalid=>{
 const {job}=fixture()
 const launch=vi.fn(()=>invalid)
 await run(job,launch).catch(()=>undefined)
 expect(read(job.id,'diagnosis-started')).toBeDefined()
 expect(read(job.id,'diagnosis')).toBeUndefined()
 await run(job,launch).catch(()=>undefined)
 expect(launch).toHaveBeenCalledTimes(1)
 expect(()=>authorized(job)).toThrow()
})
it('rejects mismatch before launch and omits agents entirely outside explicit modes',async()=>{
 const {job,scenarios}=fixture()
 for(const mode of ['demo','watch'] as const)expect(triage({...job,mode}).steps).toEqual([])
 expect(triage({...job,mode:'repair'}).steps).toHaveLength(2)
 scenarios[0].effects=1
 save(job.id,'scenarios',scenarios)
 const launch=vi.fn(()=>yes)
 await run(job,launch).catch(()=>undefined)
 expect(launch).not.toHaveBeenCalled()
 expect(read(job.id,'diagnosis-started')).toBeUndefined()
})

it('requires independent worker identity, file scope and candidate bytes after a validated review',async()=>{
 const {job}=fixture()
 job.mode='repair'
 await run(job,vi.fn().mockReturnValueOnce(yes).mockReturnValueOnce(approve))
 const worker={...empty('tirion','test'),...parseResult(output({},{session_id:'sess_coding'})),ok:true,exit:0,files:['write.ts']}
 for(const invalid of [{session:null},{session:'sess_first'},{session:'sess_second'},{files:['write.ts','extra.ts']}]){
   save(job.id,'worker',{...worker,...invalid})
   await expect(verify(job)).rejects.toThrow('Unverified worker')
 }
 save(job.id,'worker',worker)
 await expect(verify({...job,mode:'demo'})).rejects.toThrow('Unverified worker')
 save(job.id,'candidate',{text:'outside approved change'})
 await expect(verify(job)).rejects.toThrow('Candidate changed')
 save(job.id,'worker',empty('tirion','timeout'))
 const result=await verify(job)
 expect(result).toMatchObject({passed:false,after:[],gate:{status:'pending'}})
 save(job.id,'verify',result)
 expect(report(job)).toMatchObject({decision:'rejected',action:'Inspect worker and checks'})
})
it('rejects a stale diagnosis even if the answer text matches',async()=>{
 const {job}=fixture()
 await run(job,vi.fn().mockReturnValueOnce(yes).mockReturnValueOnce(approve))
 save(job.id,'diagnosis',{...read(job.id,'diagnosis') as object,completed:'2000-01-01T00:00:00.000Z'})
 expect(()=>authorized(job)).toThrow('intent mismatch')
})
