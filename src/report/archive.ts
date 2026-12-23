import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {z} from 'zod'
import {fact} from './engine.ts'
import type {Record_} from './types.ts'

const at=z.iso.datetime({offset:true}),hex=z.string().regex(/^[a-f0-9]{64}$/)
const turn=z.object({start:at,finish:at,prior:hex.nullable(),receipt:hex,request:hex,response:hex,session:z.string()})
const cycle=z.object({completed:at,fixture:z.enum(['healthy','faulty']),job:z.uuid(),log_sha256:hex,roles:z.object({diagnosis:turn,remediation:turn})})
const verdict=z.object({jobId:z.uuid(),verdict:z.object({diagnosis:z.object({count:z.int(),finding:z.string()}),review:z.object({count:z.int(),decision:z.string()})}),repairAttempted:z.literal(false)})
const utc=(s:string)=>new Date(s).toISOString()
// Reads the archived unattended run. Files are opened read-only and each one must match the archive's own manifest.
export function archive(dir:string):Record_{
 const sums=new Map(readFileSync(join(dir,'SHA256SUMS'),'utf8').trim().split('\n').map(l=>[l.slice(66),l.slice(0,64)]))
 const load=(name:string)=>{
  const data=readFileSync(join(dir,name)),found=createHash('sha256').update(data).digest('hex')
  if(sums.get(name)!==found)throw Error('Archived file does not match its manifest: '+name)
  return {text:data.toString('utf8'),hash:found}
 }
 const json=<T>(schema:z.ZodType<T>,name:string)=>{const f=load(name);return {...f,value:schema.parse(JSON.parse(f.text))}}
 const start=json(z.object({utc:at,interval_seconds:z.int(),minimum_seconds:z.int()}),'night/window.json'),end=json(z.object({completed:at,elapsed_seconds:z.number(),jobs:z.array(z.uuid()),repair_attempted:z.literal(false)}),'night/finished.json')
 const from=utc(start.value.utc),to=utc(end.value.completed)
 if(Math.abs(Date.parse(to)-Date.parse(from)-end.value.elapsed_seconds*1000)>1000)throw Error('Recorded duration disagrees with its timestamps')
 const r:Record_={source:{kind:'local-archive',label:'Local unattended audit run'},window:{from,to},noun:{one:'audit',many:'audits'},gaps:[],facts:[],spans:[],executions:[],handovers:[],recoveries:[],proposed:[],performed:[],
  notes:['Every audit measured the same eight scenarios on synthetic fixtures. No customer data and no production service was involved.','The audits only read and recommended. They changed no code.','Scheduled time runs from the end of one audit to the first model turn of the next, so it includes start-up checks.','The recovery shown here is a deliberate drill held before the measured window. It is not counted in the results.']}
 r.facts.push(fact({id:'window',type:'window',at:from,end:to,label:'Unattended window',detail:{plannedMs:start.value.minimum_seconds*1000,intervalMs:start.value.interval_seconds*1000,fileSha256:end.hash},proof:'source file hash matched'}))
 let previous:string|undefined
 end.value.jobs.forEach((job,i)=>{
  const name='night/cycle-'+String(i).padStart(2,'0'),c=json(cycle,name+'.json').value,log=load(name+'.log'),id='cycle:'+(i+1)
  if(c.job!==job||c.log_sha256!==log.hash)throw Error('Cycle record disagrees with its log')
  const v=verdict.parse(JSON.parse(log.text.slice(log.text.indexOf('{\n'),log.text.lastIndexOf('}')+1))),{diagnosis:d,review}=v.verdict
  const expected=c.fixture==='healthy'?d.finding==='no-fault-observed'&&review.decision==='no-change':d.finding==='duplicate-credit'&&review.decision==='recommend-idempotency'
  const linked=c.roles.remediation.prior===c.roles.diagnosis.receipt,ok=v.jobId===job&&expected&&linked
  for(const [role,x] of Object.entries(c.roles)){
   r.facts.push(fact({id:id+':'+role,type:'receipt',at:utc(x.start),end:utc(x.finish),subject:id,label:(role==='diagnosis'?'Diagnosis':'Review')+' turn',proof:'receipt recorded',
    detail:{receiptSha256:x.receipt,priorReceiptSha256:x.prior,responseSha256:x.response,session:x.session,answer:role==='diagnosis'?d.finding:review.decision}}))
   r.spans.push({kind:'active',start:utc(x.start),end:utc(x.finish),fact:id+':'+role})
  }
  r.facts.push(fact({id,type:'cycle',at:utc(c.completed),subject:id,label:'Audit '+(i+1)+' finished',detail:{fixture:c.fixture,excessCredits:d.count,logSha256:log.hash},proof:'source file hash matched'}))
  r.spans.push({kind:'scheduled',start:previous??from,end:utc(c.roles.diagnosis.start),fact:previous?'cycle:'+i:'window'});previous=utc(c.completed)
  r.executions.push({id,outcome:ok?'successful':'uncertain',recovered:false,facts:[id+':diagnosis',id+':remediation',id]})
  if(linked)r.handovers.push({at:utc(c.roles.remediation.start),from:'Diagnosis agent',to:'Review agent',status:'Prior receipt matched',facts:[id+':diagnosis',id+':remediation']})
 })
 const drill=json(z.object({at,exit:z.literal(-9),job:z.uuid(),roles:z.object({diagnosis:turn})}),'smoke/before-resume.json').value,after=load('smoke/resumed.log').text
 if(after.includes('diagnosis reused committed receipt '+drill.roles.diagnosis.session)&&after.includes(drill.job)){
  r.recoveries.push({id:'drill',subject:'Recovery drill before the window',outcome:'successful',steps:[
   {at:utc(drill.roles.diagnosis.finish),text:'Diagnosis receipt committed',fact:'window'},{at:utc(drill.at),text:'Process killed with SIGKILL',fact:'window'},{at:utc(drill.at),text:'A new process reused the saved diagnosis and continued with the review',fact:'window'}]})
 }
 const faulty=r.facts.filter(f=>f.type==='cycle'&&f.detail.fixture==='faulty')
 if(faulty.length)r.proposed.push({id:'idempotency',severity:'medium',title:'Review idempotency for repeated event IDs',why:faulty.length+' audits of the deliberately faulty fixture measured repeated credits.',step:'Ignore repeated event IDs in the receiver, then measure it again.',facts:faulty.map(f=>f.id)})
 return r
}
