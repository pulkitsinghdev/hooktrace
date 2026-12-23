import {expect,it,onTestFinished} from 'vitest'
import {createHash,randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {journalSnapshot,journalRole,journalDigest} from '../src/local-journal.ts'
import {nativeJobs,nativeEvidence} from '../src/native-report.ts'
import {grade,names} from '../src/policy.mjs'
import {reportMarkdown} from '../web/handover.ts'

async function setup(){
 const directory=mkdtempSync(join(tmpdir(),'hooktrace-handover-'))
 onTestFinished(()=>rmSync(directory,{recursive:true,force:true}))
 const jobId=randomUUID(),revision='a'.repeat(40),model='gemma3:1b'
 const started=new Date().toISOString()
 const codes=[[204,204],Array<number>(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]]
 const rows=names.map((name,i)=>{
  const effects=[1,1,0,1,0,0,1,2][i]
  return {name,started,effects,codes:codes[i],timeline:[],...grade(name,effects,codes[i])}
 })
 const data={model,fixture:'healthy',rows,modelDigest:'b'.repeat(64),cliSha256:'c'.repeat(64),ollamaVersion:'0.40.25'}
 function save(name:string,value:object){
  return journalSnapshot(directory,jobId,revision,name,async()=>value,v=>v as object)
 }
 await save('measurements',data)
 const [meta]=nativeJobs(directory)
 const hash=()=>createHash('sha256').update(readFileSync(join(directory,'local-journal.sqlite'))).digest('hex')
 const binding={directory,jobId,revision,model,transport:'test',measurementDigest:journalDigest(rows),prompt:'test'}
 return {directory,meta,data,hash,save,binding}
}

it('keeps a missing native receipt uncertain and the journal byte-identical',async()=>{
 const {binding,meta,directory,hash}=await setup()
 await expect(journalRole({...binding,role:'diagnosis'},async()=>{throw Error('offline')},()=>{throw Error()})).rejects.toThrow('offline')
 const original=hash()
 const run=nativeEvidence(meta,directory)
 expect(run.state).toContain('Uncertain')
 expect(run.canResume).toBe(false)
 expect(run.accountingComplete).toBe(false)
 expect(reportMarkdown(run)).toContain('No agent receipts were recorded')
 expect(hash()).toBe(original)
})

it('reads two linked native role receipts without leaking raw session data or synthesizing recovery',async()=>{
 const {binding,meta,directory,hash,data,save}=await setup()
 const diagnosis={count:0,finding:'no-fault-observed'},review={count:0,decision:'no-change'}
 let priorReceiptDigest:string|undefined
 for(const role of ['diagnosis','remediation'] as const){
  const record=await journalRole({...binding,role,priorReceiptDigest},async()=>{
   const at=new Date().toISOString()
   const digest='a'.repeat(64)
   return {provider:'ollama',model:data.model,session:'sess_'+role,finalText:JSON.stringify(role==='diagnosis'?diagnosis:review),
    inputTokens:1,outputTokens:1,attempts:1,startedAt:at,endedAt:at,modelDigest:data.modelDigest,cliVersion:'test',cliSha256:data.cliSha256,
    ollamaVersion:data.ollamaVersion,promptSha256:createHash('sha256').update(binding.prompt).digest('hex'),
    resultSha256:digest,nativeRequestSha256:digest,nativeResponseSha256:digest}
  },result=>({sessionId:'sess_'+role,result}))
  priorReceiptDigest=record.receiptDigest
 }
 expect(nativeEvidence(meta,directory).state).toBe('Unfinished')
 const nodes={diagnosis:{content:JSON.stringify({diagnosis})},remediation:{content:JSON.stringify(review)}}
 await save('omega-finished',{checkpoint:{phase:'finished',createdAt:new Date().toISOString(),completedNodeIds:['input','diagnosis','remediation','final'],nextNodeIds:[],state:{nodes}}})
 const original=hash()
 const run=nativeEvidence(meta,directory)
 expect(run).toMatchObject({state:'Completed',observedAttempts:2,canResume:false,reused:[]})
 expect(run.agents).toHaveLength(2)
 expect(JSON.stringify(run)).not.toContain('sess_')
 expect(reportMarkdown(run)).toContain('no-change')
 expect(hash()).toBe(original)
})
