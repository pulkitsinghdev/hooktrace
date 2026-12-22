import {execFileSync} from 'node:child_process'
import {z} from 'zod'
import {exercise} from './scenarios.ts'
import {read,history,type Meta, type Stage} from './store.ts'
import {source,brief,empty,receipt,runWorker,hash,revision} from './worker.ts'
import {lookup,gate} from './gate.ts'
import {confirmed,decide} from './policy.mjs'
import {write as red} from '../fixtures/red.ts'
import {write as green} from '../sample/write.ts'

import {approval} from './control.ts'
import {authorized,contract,needsTriage,plan,rows} from './triage.ts'
export {rows}
const locations=z.array(z.object({file:z.string(),line:z.number().int().positive(),label:z.string()})).min(4)
export const verification=z.object({after:rows.or(z.array(z.never()).length(0)),checks:z.record(z.string(),z.boolean()),passed:z.boolean(),gate})
function map(){
 return locations.parse([['Route','app.post('],['Raw bytes','express.raw('],['Signature','verifier.verify('],['Credit','save.run(']].map(([label,match])=>({
   label,file:'sample/receiver.ts',line:source('sample/receiver.ts').split('\n').findIndex(l=>l.includes(match))+1
 })).concat([{label:'Baseline write',file:'fixtures/red.ts',line:1}]))
}
function checks():Record<string,boolean>{
 const entries=[['types','node_modules/typescript/bin/tsc','--noEmit'],['lint','node_modules/eslint/bin/eslint.js','src','sample','tests','web','fixtures','scripts'],['tests','node_modules/vitest/vitest.mjs','run']]
 return Object.fromEntries(entries.map(([name,...args]):[string,boolean]=>{
   try{execFileSync(process.execPath,args,{stdio:'ignore',timeout:150000});return [name,true]}
   catch{return [name,false]}
 }))
}
function readSession(job:Meta,name:string){return z.object({session:z.string()}).parse(read(job.id,name)).session}
export async function verify(job:Meta){
 const patch=receipt.parse(read(job.id,'worker'))
 const missing=gate.parse({status:'pending',analysis:'',revision:job.revision,reason:'No verified candidate'})
 if(patch.kind==='tirion'&&patch.ok){
   if(job.mode!=='repair'||!authorized(job)||!patch.session||patch.files.join()!=='write.ts'||
     patch.session===readSession(job,'diagnosis')||patch.session===readSession(job,'remediation'))throw Error('Unverified worker')
 }
 if(!patch.ok)return verification.parse({after:[],checks:{},passed:false,gate:missing})
 let sql:string=green
 if(patch.kind==='tirion'){
   const candidate=z.object({text:z.string()}).parse(read(job.id,'candidate'))
   if(hash(candidate.text)!==patch.digest||candidate.text!==source('sample/write.ts'))throw Error('Candidate changed')
   const match=/^export const write = "([^"\n]+)"\n$/.exec(candidate.text)
   if(!match||match[1]!==green)throw Error('Unexpected statement')
   sql=match[1]
 }
 const after=rows.parse(await exercise(sql,job.workspace?.retryDelayMs))
 const commands:Record<string,boolean> = job.mode==='watch'?{}:checks()
 const passed=after.every(r=>r.pass)&&Object.values(commands).every(Boolean)
 return verification.parse({after,checks:commands,passed,gate:passed?await lookup(patch):missing})
}
export function report(job:Meta){
 const {id}=job
 const before=rows.parse(read(id,'scenarios'))
 const patch=receipt.parse(read(id,'worker'))
 const result=verification.parse(read(id,'verify'))
 const decision=decide(patch.kind,result.passed,result.gate.status)
 return {decision,ended:new Date().toISOString(),findings:before.filter(x=>!x.pass).map(x=>x.name),
   failedChecks:Object.entries(result.checks).filter(([,ok])=>!ok).map(([key])=>key),
   remaining:result.after.filter(x=>!x.pass).map(x=>x.name),recoveries:history(id).filter(x=>x.event==='resume').length,
   action:decision==='accepted'?'Human review required before release':decision==='reference only'?'Review the reference comparison. New live dispatch is locked.':decision==='rejected'?'Inspect worker and checks':result.gate.reason,
   limit:'One provider, stable IDs and local SQLite only. External business actions remain out of scope.'}
}
export async function runStage(job:Meta,role:Stage){
 const {id}=job
 switch(role){
   case 'map':return map()
   case 'contract':locations.parse(read(id,'map'));return contract.parse(JSON.parse(source('sample/contract.json')))
   case 'scenarios':contract.parse(read(id,'contract'));return rows.parse(await exercise(red,job.workspace?.retryDelayMs))
   case 'plan':{
     const ok=confirmed(rows.parse(read(id,'scenarios')))
     return plan.parse({confirmed:ok,brief:ok?brief:'Baseline mismatch. Stop for human review.'})
   }
   case 'worker':{
     if(!plan.parse(read(id,'plan')).confirmed)return empty('none','No confirmed reproduction')
     if(needsTriage(job)&&!authorized(job))return empty('none','Triage blocked remediation')
     if(!approval(job))throw Error('Explicit approval required')
     if(job.mode==='repair'&&revision()!==job.revision)return empty('none','Revision changed')
     return receipt.parse(runWorker(id,job.mode==='repair'))
   }
   case 'verify':return verify(job)
   case 'report':return report(job)
 }
}
