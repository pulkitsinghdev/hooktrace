import {describe,expect,it,onTestFinished} from 'vitest'
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {checkCandidate,empty,parseResult,receipt} from '../src/worker.ts'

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

const price={billing:'subscription',provider_profile:'chatgpt',provider:'openai_codex',model:'gpt-6.3-astra'}
const valid={outcome:{status:'completed'},exit_code:0,provider:price.provider,effective_model:price.model,
 sandbox_degraded:false,approval_bypass:false,usage:{pricing_status:[price]}}
const parse=(changes:object)=>parseResult(JSON.stringify({...valid,...changes}))

describe('Tirion result-json',()=>{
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
