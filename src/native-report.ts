import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {z} from 'zod'
import {inspectJournal,journalIndex,journalDigest} from './local-journal.ts'
import {localTurnReceiptSchema} from './local-tirion.ts'
import {rows} from './triage.ts'
import {sample,type Meta} from './store.ts'
import {confirmed,grade,names} from './policy.mjs'
import type {Run} from '../web/data.ts'

const localDirectory='runs/local-audit'
export function nativeJobs(directory=localDirectory):Meta[]{
 return journalIndex(directory).map(m=>({...m,workspace:sample,mode:'audit'}))
}
const seed=z.object({fixture:z.enum(['healthy','faulty']),rows,model:z.string(),modelDigest:z.string(),cliSha256:z.string(),ollamaVersion:z.string()})
const checkpoint=z.object({phase:z.enum(['finished','after_superstep']),createdAt:z.iso.datetime(),completedNodeIds:z.array(z.string()),
 nextNodeIds:z.array(z.string()),state:z.object({nodes:z.record(z.string(),z.unknown())})})
const diagnosis=z.object({finding:z.enum(['duplicate-credit','uncertain','no-fault-observed']),count:z.int().optional()})
const remediation=z.object({decision:z.enum(['recommend-idempotency','no-change','block']),count:z.int().optional()})

function recovery(job:Meta,digest?:string){
 // The drill records its kill separately. Only credit reuse when the same
 // receipt is bound to this job before and after the recorded restart.
 if(!digest)return []
 const file=resolve('runs/local-native',job.revision+'-smoke','before-resume.json')
 try{
  if(realpathSync(file)!==file||!lstatSync(file).isFile()||lstatSync(file).size>16384)return []
  const event=z.object({job:z.literal(job.id),exit:z.literal(-9),at:z.iso.datetime({offset:true}),
    roles:z.object({diagnosis:z.object({receipt:z.literal(digest)})})}).parse(JSON.parse(readFileSync(file,'utf8')))
  return [{event:'interrupt',at:event.at,detail:'SIGKILL after diagnosis'}]
 }catch{return []}
}

function schedule(meta:Meta){
 const root=resolve('runs/local-native',meta.revision+'-night')
 function load(file:string){
  const p=resolve(root,file+'.json')
  if(realpathSync(p)!==p||!lstatSync(p).isFile()||lstatSync(p).size>32768)throw Error('Invalid record')
  return JSON.parse(readFileSync(p,'utf8'))
 }
 try{
  const end=z.object({revision:z.literal(meta.revision),jobs:z.array(z.uuid()).max(100),elapsed_seconds:z.number().positive()}).parse(load('finished'))
  const i=end.jobs.indexOf(meta.id)
  if(i<0)return
  const w=z.object({interval_seconds:z.int().positive(),minimum_seconds:z.int().positive()}).parse(load('window'))
  return {cycle:i+1,interval:w.interval_seconds,scheduled:w.minimum_seconds,elapsed:end.elapsed_seconds}
 }catch{return}
}

export function nativeEvidence(meta:Meta,directory=localDirectory):Run{
 const {snapshots,turns}=inspectJournal(directory,meta.id,meta.revision)
 const data=seed.parse(snapshots.get('measurements'))
 const scenarios=data.rows
 for(const [i,r] of scenarios.entries()){
  const scored=grade(r.name,r.effects,r.codes)
  if(r.name!==names[i]||r.pass!==scored.pass||r.expected!==scored.expected)throw Error('Inconsistent measurements')
 }
 const excess=scenarios.reduce((n,r)=>n+Math.max(0,r.effects-r.expected),0)
 const expected=confirmed(scenarios)?'duplicate-credit':scenarios.every(r=>r.pass)?'no-fault-observed':'uncertain'
 const history:Run['history']=[{at:meta.start,event:'measurements started',detail:data.fixture+' fixture'}]
 const agents:NonNullable<Run['agents']>=[]
 const issues:string[]=[]
 const answers:unknown[]=[]
 for(const {intent,receipt,receiptDigest} of turns){
  if(intent.measurementDigest!==journalDigest(scenarios)||intent.model!==data.model)throw Error('Mismatched measurements')
  const name=intent.role
  const link={name,target:name==='diagnosis'?'remediation':'final',started:intent.startedAt}
  history.push({event:'intent',at:intent.startedAt,detail:name})
  if(!receipt){agents.push({...link,state:'No completed receipt'});continue}
  const r=localTurnReceiptSchema.parse(receipt.result)
  if(r.session!==receipt.sessionId||r.promptSha256!==intent.promptDigest||r.model!==data.model||
     r.modelDigest!==data.modelDigest||r.cliSha256!==data.cliSha256||r.ollamaVersion!==data.ollamaVersion)throw Error('Unverified receipt')
  const schema=name==='diagnosis'?diagnosis:remediation
  let answer
  try{answer=schema.strict().parse(JSON.parse(r.finalText))}catch{issues.push(name+' returned an invalid decision.')}
  if(answer?.count!==undefined&&answer.count!==excess)issues.push(name+' reported an incorrect excess credit count.')
  if(answer&&'finding' in answer&&answer.finding!==expected)issues.push('Diagnosis disagrees with the measurements.')
  if(answer&&'decision' in answer&&answer.decision!==(expected==='duplicate-credit'?'recommend-idempotency':expected==='no-fault-observed'?'no-change':'block'))
   issues.push('Review disagrees with the measured finding.')
  answers.push(answer)
  agents.push({...link,receiptDigest,priorReceiptDigest:intent.priorReceiptDigest,started:r.startedAt,ended:r.endedAt,state:'Recorded',answer,completed:receipt.completedAt,usage:{provider_request_attempts:r.attempts}})
  history.push({event:'receipt',at:receipt.completedAt,detail:name})
 }
 const order=['input','diagnosis','remediation','final']
 let frontier:Run['checkpoint'],ended:string|undefined
 for(const key of ['omega-1','omega-2','omega-3','omega-4','omega-finished']){
  if(!snapshots.has(key))continue
  const {checkpoint:cp}=z.object({checkpoint}).parse(snapshots.get(key))
  const n=key==='omega-finished'?4:Number(key.slice(-1))
  if((cp.phase==='finished')!==(key==='omega-finished')||cp.completedNodeIds.join()!==order.slice(0,n).join()||
     cp.nextNodeIds.join()!==order.slice(n,n+1).join())throw Error('Invalid checkpoint frontier')
  frontier={phase:cp.phase,next:cp.nextNodeIds,completed:cp.completedNodeIds}
  history.push({event:'checkpoint',at:cp.createdAt,detail:cp.phase+' · '+cp.completedNodeIds.at(-1)})
  if(cp.phase==='finished'){
   const content=(name:string)=>JSON.parse(z.object({content:z.string()}).parse(cp.state.nodes[name]).content)
   if(!answers[0]||!answers[1]||journalDigest(content('diagnosis').diagnosis)!==journalDigest(answers[0])||
      journalDigest(content('remediation'))!==journalDigest(answers[1]))throw Error('Checkpoint disagrees with receipts')
   ended=cp.createdAt
  }
 }
 const killed=recovery(meta,turns[0]?.receiptDigest)
 history.push(...killed)
 const reused:string[]=[]
 if(killed.length&&turns[1]&&Date.parse(killed[0].at)<=Date.parse(turns[1].intent.startedAt)&&turns[1].intent.priorReceiptDigest===turns[0].receiptDigest){
  history.push({event:'resume',detail:'Diagnosis receipt reused for review',at:turns[1].intent.startedAt})
  reused.push('diagnosis')
 }
 history.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
 const uncertain=turns.some(t=>!t.receipt)
 const hold=agents.some(a=>a.answer?.finding==='uncertain'||a.answer?.decision==='block')
 const state=uncertain?'Uncertain · review required':issues.length?'Failed':hold?'Human review':ended?'Completed':killed.length?'Interrupted':'Unfinished'
 return {meta,state,history,agents,scenarios,checkpoint:frontier,reused,canResume:false,
  native:{schedule:schedule(meta),measurementHash:journalDigest(scenarios),fixture:data.fixture,model:data.model,ended,issues},incomplete:order.filter(x=>!frontier?.completed.includes(x)),
  invocationIntents:turns.length,observedAttempts:agents.reduce((s,a)=>s+(a.usage?.provider_request_attempts??0),0),accountingComplete:!uncertain}
}
