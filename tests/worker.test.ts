import {describe,expect,it,onTestFinished} from 'vitest'
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {create,folder,read} from '../src/store.ts'
import {vi} from 'vitest'
import {finishWorker,hostedModel,codingExecutable,git,source,checkCandidate,empty,parseResult,receipt} from '../src/worker.ts'

describe('isolated candidate',()=>{
 const green='approved\n'
 function fixture(){
   const root=mkdtempSync(join(tmpdir(),'hooktrace-test-'))
   onTestFinished(()=>rmSync(root,{recursive:true,force:true}))
   const cwd=join(root,'worker')
   mkdirSync(join(cwd,'.git'),{recursive:true})
   writeFileSync(join(cwd,'write.ts'),'approved\r\n')
   return cwd
 }
 it('accepts the ordinary layout and empty tool directories',()=>{
   const cwd=fixture()
   expect(checkCandidate(cwd,green)).toEqual({text:green})
   mkdirSync(join(cwd,'.agents'))
   mkdirSync(join(cwd,'.tirion'))
   expect(checkCandidate(cwd,green)).toEqual({text:green})
 })
 it.each(['extra.ts','.agents','.tirion','.git'])('rejects file %s',(name)=>{
   const cwd=fixture()
   if(name==='.git')rmSync(join(cwd,name),{recursive:true})
   writeFileSync(join(cwd,name),'')
   expect(checkCandidate(cwd,green)).toEqual({reason:'Unexpected file set'})
 })
 it('rejects unexpected directories',()=>{
   const cwd=fixture()
   mkdirSync(join(cwd,'extra'))
   expect(checkCandidate(cwd,green)).toEqual({reason:'Unexpected file set'})
 })
 it.each(['.agents','.tirion'])('rejects nonempty %s',(name)=>{
   const cwd=fixture()
   mkdirSync(join(cwd,name))
   writeFileSync(join(cwd,name,'.hidden'),'')
   expect(checkCandidate(cwd,green)).toEqual({reason:'Unexpected file set'})
 })
 it.each(['.agents','.tirion','.git'])('rejects linked %s',(name)=>{
   const cwd=fixture()
   const target=join(cwd,'..','empty')
   mkdirSync(target)
   if(name==='.git')rmSync(join(cwd,name),{recursive:true})
   symlinkSync(target,join(cwd,name),process.platform==='win32'?'junction':'dir')
   expect(checkCandidate(cwd,green)).toEqual({reason:'Unexpected file set'})
 })
})

const price={billing:'subscription',provider_profile:'chatgpt',provider:'openai_codex',model:'hosted-test-model'}
const valid={outcome:{status:'completed'},exit_code:0,provider:price.provider,effective_model:price.model,
 sandbox_degraded:false,approval_bypass:false,usage:{pricing_status:[price]}}
const parse=(changes:object)=>parseResult(JSON.stringify({...valid,...changes}))

describe('Tirion result-json',()=>{
 it('refuses every hosted result while no hosted model is configured',()=>{
   expect(parse({})).not.toBeNull()
   try{
     vi.stubEnv('HOOKTRACE_HOSTED_MODEL','');expect(parse({})).toBeNull();expect(parse({effective_model:''})).toBeNull();expect(hostedModel).toThrow('HOOKTRACE_HOSTED_MODEL')
     vi.stubEnv('HOOKTRACE_HOSTED_MODEL','another-model');expect(parse({})).toBeNull();expect(hostedModel()).toBe('another-model')
   }finally{vi.unstubAllEnvs()}
 })
 it('keeps only validated metadata and an optional native session',()=>{
   const metadata=parse({session_id:'sess_test-123',response:'private',outcome:{status:'completed',text:'private'},
     usage:{pricing_status:[{...price,extra:'private'}]}})
   expect(metadata).toEqual({session:'sess_test-123',evidence:valid})
   expect(parse({})).toEqual({session:null,evidence:valid})
   const success={...empty('tirion','test'),ok:true,exit:0}
   expect(receipt.safeParse(success).success).toBe(false)
   expect(receipt.parse({...success,...metadata})).toEqual({...success,...metadata})
 })
 it.each([{billing:'metered'},{billing:undefined},{provider_profile:'default'},{provider:undefined},
   {provider:'other'},{model:'other'}])('rejects any mismatched pricing entry %j',change=>{
   expect(parse({usage:{pricing_status:[price,{...price,...change}]}})).toBeNull()
 })
 it.each([{sandbox_degraded:true},{approval_bypass:true},{effective_model:'other'},{provider:undefined},
   {usage:undefined},{usage:{}},{usage:{pricing_status:[]}},{exit_code:1},{outcome:{status:'failed'}},
   {session_id:'invalid'},{session_id:'sess_'+'a'.repeat(101)}])('rejects invalid evidence %j',change=>{
   expect(parse(change)).toBeNull()
 })
 it('rejects malformed output',()=>expect(parseResult('{')).toBeNull())
})

it('checks the actual isolated Git delta and requires a complete native response',()=>{
 const {id}=create('repair','unit-test')
 const dir=mkdtempSync(join(tmpdir(),'hooktrace-receipt-'))
 onTestFinished(()=>{
   rmSync(dir,{recursive:true,force:true})
   rmSync(folder(id),{recursive:true,force:true})
 })
 const file=join(dir,'write.ts')
 git(['init','-q'],dir)
 writeFileSync(file,source('fixtures/red.ts'))
 git(['add','write.ts'],dir)
 git(['-c','user.name=HookTrace','-c','user.email=check@example.invalid','-c','commit.gpgsign=false','commit','-qm','fixture'],dir)
 const base=git(['rev-parse','HEAD'],dir)
 const request={sequence:1,attempt:1,response_accepted:true,settlement:'settled',requested_provider:price.provider,
   provider_profile:price.provider_profile,served_model:price.model,requested_service_tier:'standard',reasoning_effort:'medium'}
 const stdout=JSON.stringify({...valid,session_id:'sess_test',turn_ids:['test'],usage:{pricing_status:[price],
   turn:{provider_request_attempts:1,provider_requests:[request]}}})
 const result={status:0,stdout}
 expect(finishWorker(id,dir,base,result).ok).toBe(false)
 writeFileSync(file,source('sample/write.ts'))
 expect(finishWorker(id,dir,base,{...result,status:1}).ok).toBe(false)
 expect(finishWorker(id,dir,base,{...result,error:Error('timeout')}).ok).toBe(false)
 expect(finishWorker(id,dir,base,{...result,stdout:'{}'}).ok).toBe(false)
 expect(finishWorker(id,dir,'different',result).ok).toBe(false)
 git(['add','write.ts'],dir)
 expect(finishWorker(id,dir,base,result).ok).toBe(false)
 expect(read(id,'candidate')).toBeUndefined()
 git(['restore','--staged','--','write.ts'],dir)
 const receipt=finishWorker(id,dir,base,result)
 expect(receipt).toMatchObject({ok:true,session:'sess_test',files:['write.ts']})
 expect(receipt.diff).toContain('DO NOTHING')
 expect(read(id,'worker-usage')).toEqual({attempts:1})
 expect(read(id,'candidate')).toMatchObject({text:source('sample/write.ts')})
},30000)
it('requires a trusted absolute executable file instead of searching the calling directory',()=>{
 try{
   for(const path of ['', 'tirion',tmpdir()]){
     vi.stubEnv('HOOKTRACE_TIRION_PATH',path)
     expect(()=>codingExecutable()).toThrow()
   }
   vi.stubEnv('HOOKTRACE_TIRION_PATH',process.execPath)
   expect(codingExecutable()).toBe(process.execPath)
 }finally{vi.unstubAllEnvs()}
})
