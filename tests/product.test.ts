import {it,expect,onTestFinished,vi} from 'vitest'
import {once} from 'node:events'
import {rmSync} from 'node:fs'
import {create,folder,history,lease,read,sample,save,seal,onceOnly} from '../src/store.ts'
import {approve,approval,inspect,proposal} from '../src/control.ts'
import {evidence} from '../src/evidence.ts'
import {change} from '../src/workspaces.ts'
import {dashboard} from '../src/server.ts'
import {workflow} from '../src/workflow.ts'
import {names,grade} from '../src/policy.mjs'
import {askTirion,runWorker,reserve,attempts} from '../src/worker.ts'

function fixture(){
 const job=create('demo','unit-test',undefined,{...sample,review:true})
 onTestFinished(()=>rmSync(folder(job.id),{recursive:true,force:true}))
 return job
}
function measurements(){
 return names.map((name,i)=>{
   const effects=[2,8,0,1,0,0,2,2][i]
   const codes=[[204,204],Array(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]][i]
   return {name,effects,codes,timeline:[],...grade(name,effects,codes)}
 })
}
it('serializes concurrent starts and releases the job after shutdown',async()=>{
 const job=fixture()
 const release=lease(folder(job.id))
 try{
   await expect(workflow(job)).rejects.toThrow('already running')
   expect(()=>create('demo','unit-test',job.id)).toThrow()
   expect(evidence(job).state).toBe('Running')
 }finally{release()}
 expect(evidence(job).state).toBe('Pending')
 expect(history(job.id)).toHaveLength(1)
})
it('binds review to the exact run and measurements before a one-shot approval',()=>{
 const job=fixture()
 const {id}=job
 save(id,'scenarios',measurements())
 save(id,'plan',{confirmed:true,brief:'Review'})
 const q=proposal(job)!
 expect(q.after).toContain('DO NOTHING')
 expect(approval(job)).toBe(false)
 expect(()=>approve(job,'wrong')).toThrow()
 approve(job,q.digest)
 expect(approval(job)).toBe(true)
 expect(()=>approve(job,q.digest)).toThrow()
 save(id,'scenarios',measurements().map(x=>({...x,timeline:['changed']})))
 expect(()=>approval(job)).toThrow()
})
it('blocks invalid checkpoints, missing operations and corrupted saved results',()=>{
 const job=fixture()
 const {id}=job
 const cp={phase:'after_superstep',superstep:1,completedNodeIds:['input','map'],nextNodeIds:['contract'],
   state:{input:{id},nodes:{map:{ok:true,content:{operation:id+'/map'}}}}}
 save(id,'checkpoint',cp)
 expect(()=>inspect(job)).toThrow()
 save(id,'map-started',{operation:id+'/map'})
 seal(id,'map',[])
 expect(inspect(job)?.next).toEqual(['contract'])
 for(const invalid of [{phase:'finished'},{nextNodeIds:['worker']},{state:{...cp.state,input:{id:'foreign'}}}]){
   save(id,'checkpoint',{...cp,...invalid})
   expect(()=>inspect(job)).toThrow()
 }
 save(id,'checkpoint',cp)
 save(id,'map',['tampered'])
 expect(evidence(job).state).toContain('Unverified')
 expect(()=>inspect(job)).toThrow('checksum')
})
it('leaves an interrupted worker for reconciliation across repeated resumes',async()=>{
 const {id}=fixture()
 const run=vi.fn(async()=>{throw Error('lost worker')})
 await expect(onceOnly(id,'worker',run)).rejects.toThrow('lost worker')
 for(let i=0;i<2;i++)await expect(onceOnly(id,'worker',run)).rejects.toThrow('Uncertain')
 expect(run).toHaveBeenCalledTimes(1)
 expect(read(id,'worker')).toBeUndefined()
 expect(history(id).filter(e=>e.event==='human review')).toHaveLength(2)
})
it('denies unbounded native calls before issuing a prompt or creating a checkout',()=>{
 const {id}=fixture()
 expect(()=>askTirion('test')).toThrow('locked')
 expect(()=>runWorker(id,true)).toThrow('locked')
 expect(read(id,'workspace')).toBeUndefined()
})
it.each([{name:'../outside'},{retryDelayMs:3001},{review:'yes'},{url:'https://example.invalid'},{token:'example'}])('rejects unsupported workspace settings %j',extra=>{
 expect(change.safeParse({action:'create',name:'Ledger',review:true,retryDelayMs:10,...extra}).success).toBe(false)
})
it('serves the shared workspace, rejects cross-site mutation and unsupported job modes',async()=>{
 const {app}=dashboard()
 const server=app.listen(0,'127.0.0.1')
 await once(server,'listening')
 onTestFinished(()=>{server.close()})
 const address=server.address()
 if(!address||typeof address==='string')throw Error('Missing port')
 const origin='http://127.0.0.1:'+address.port
 const config=await (await fetch(origin+'/api/settings')).json()
 expect(config.spaces.some((w:{id:string})=>w.id==='sample')).toBe(true)
 expect(config.integrations.transport).toContain('locked')
 for(const site of [origin,'https://example.invalid']){
   const response=await fetch(origin+'/api/jobs',{method:'POST',headers:{origin:site,'x-hooktrace':'local','content-type':'application/json'},
     body:JSON.stringify({action:'start',workspace:'sample',mode:'repair'})})
   expect(response.status).toBe(site===origin?400:403)
 }
 expect((await fetch(origin+'/api/jobs/invalid/report')).status).toBe(400)
})

it('claims at most three calls and five request slots durably in order',()=>{
 const {id}=fixture()
 expect(()=>reserve(id,'worker')).toThrow()
 for(const role of ['diagnosis','remediation','worker'] as const){
   reserve(id,role)
   save(id,role,{})
   expect(()=>reserve(id,role)).toThrow()
 }
 expect(read(id,'reserve-worker')).toMatchObject({total:5,limit:3})
})
it('checks individual provider attempts and rejects a retry, an extra request or a routing change',()=>{
 const row={sequence:1,attempt:1,response_accepted:true,settlement:'settled',requested_provider:'openai_codex',
   provider_profile:'chatgpt',served_model:'hosted-test-model',requested_service_tier:'standard',reasoning_effort:'medium'}
 function native(records:object[]){
   return JSON.stringify({turn_ids:['turn'],usage:{turn:{provider_request_attempts:records.length,provider_requests:records}}})
 }
 expect(attempts(native([row]),'diagnosis')).toBe(1)
 const three=[row,{...row,sequence:2},{...row,sequence:3}]
 expect(attempts(native(three),'worker')).toBe(3)
 for(const records of [[{...row,attempt:2}],[{...row,served_model:'other'}],[row,row],[...three,{...row,sequence:4}]]){
   expect(()=>attempts(native(records),'worker')).toThrow()
 }
 expect(()=>attempts(native(three),'remediation')).toThrow()
})
