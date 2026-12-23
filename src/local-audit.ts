import {randomUUID,createHash} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {freemem,totalmem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {z} from 'zod'
import {exercise} from './scenarios.ts'
import {rows} from './triage.ts'
import {git,revision} from './worker.ts'
import {write as faulty} from '../fixtures/red.ts'
import {write as healthy} from '../sample/write.ts'
import {launchLocalTurn,preflightLocalTirion,localModelSchema,localTurnReceiptSchema} from './local-tirion.ts'
import {journalRole,journalSnapshot,journalDigest,journalHasJob,readJournalSnapshot} from './local-journal.ts'
import {defaultLocalModel} from './local-model.ts'
import {runLocalOmega,type LocalAsk,type LocalOmegaCheckpoint} from './local-omega.ts'

const modeSchema=z.enum(['preflight','audit','resume','drill'])
const fixtures=z.enum(['healthy','faulty'])
const hash=(str:string)=>createHash('sha256').update(str).digest('hex')
const checkpointSlots=['omega-1','omega-2','omega-3','omega-4','omega-finished']
function checkpointLabel(value:LocalOmegaCheckpoint){
  return value.checkpoint.phase==='finished'?'omega-finished':'omega-'+value.checkpoint.completedNodeIds.length
}
// The Omega adapter independently checks the native workflow frontier and
// rebinds completed nodes to durable receipts before letting the runner resume.
function inspectCheckpoint(value:unknown,label:string):LocalOmegaCheckpoint{
  const data=z.object({version:z.literal(1),measurementDigest:z.string().regex(/^[0-9a-f]{64}$/),
    checkpoint:z.object({phase:z.enum(['after_superstep','finished']),
      completedNodeIds:z.array(z.string()).min(1).max(4),nextNodeIds:z.array(z.string()),state:z.object({input:z.unknown()})}),
  }).parse(value)
  if((data.checkpoint.phase==='finished'?'omega-finished':'omega-'+data.checkpoint.completedNodeIds.length)!==label)throw Error('Local checkpoint stored in wrong slot')
  return value as LocalOmegaCheckpoint
}
function directory(){
  const path=join(process.cwd(),'runs','local-audit')
  if(!existsSync(path))mkdirSync(path,{recursive:true,mode:0o700})
  const stat=lstatSync(path)
  if(realpathSync(path)!==path||!stat.isDirectory()||stat.uid!==process.getuid?.()||(stat.mode&0o077)!==0)
    throw Error('Local audit journal must be a private owned directory')
  return path
}
async function main(){
  const [input,fixtureArg,idArg,...extra]=process.argv.slice(2)
  const mode=modeSchema.parse(input)
  if(extra.length||(mode==='preflight'&&fixtureArg)||((mode==='audit'||mode==='drill')&&idArg))
    throw Error('Usage: preflight | audit <healthy|faulty> | drill <healthy|faulty> | resume <healthy|faulty> <job-uuid>')
  const model=localModelSchema.parse(process.env.HOOKTRACE_LOCAL_MODEL??defaultLocalModel)
  const host=await preflightLocalTirion(model)
  if(mode==='preflight'){
    console.log(JSON.stringify({mode,model,modelDigest:host.digest,cliVersion:host.cliVersion,cliSha256:host.cliSha256,ollamaVersion:host.ollamaVersion,inference:false}))
    return
  }
  const fixture=fixtures.parse(fixtureArg)
  const jobId=mode==='resume'?z.uuid().parse(idArg):randomUUID()
  const base=revision()
  if(base==='unversioned'||git(['status','--porcelain']))throw Error('Commit the reviewed branch before local audit')
  const dir=directory()
  if(mode==='resume'&&!journalHasJob(dir,jobId,base))throw Error('Unknown local audit job')
  console.log('Local audit job',jobId)
  const wall=performance.now()
  const cpu=process.cpuUsage()
  let available=freemem()
  const monitor=setInterval(()=>{available=Math.min(available,freemem())},250).unref()
  try{
    const seed=z.strictObject({fixture:z.literal(fixture),model:z.literal(model),modelDigest:z.literal(host.digest),cliVersion:z.literal(host.cliVersion),cliSha256:z.literal(host.cliSha256),ollamaVersion:z.literal(host.ollamaVersion),rows})
    const capture=mode==='resume'
      ? readJournalSnapshot(dir,jobId,base,'measurements',value=>seed.parse(value))
      : await journalSnapshot(dir,jobId,base,'measurements',async()=>seed.parse({
        fixture,model,modelDigest:host.digest,cliVersion:host.cliVersion,cliSha256:host.cliSha256,ollamaVersion:host.ollamaVersion,rows:await exercise(fixture==='healthy'?healthy:faulty),
      }),value=>seed.parse(value))
    if(!capture)throw Error('Original measurement snapshot is missing; refusing to recapture on resume')
    const measurementDigest=journalDigest(capture.rows)
    let first:{session:string;digest:string;endedAt:string}|undefined
    const exchange=(live:boolean):LocalAsk=>async(role,prompt)=>{
      if(role==='remediation'&&!first)throw Error('Missing validated diagnosis receipt')
      const result=await journalRole({directory:dir,jobId,revision:base,role,prompt,model,
        transport:'tirion-local-ollama:'+host.digest+':'+host.cliSha256+':'+host.ollamaVersion,measurementDigest,
        priorReceiptDigest:role==='remediation'?first?.digest:undefined},
      async()=>{
        if(!live)throw Error('Checkpoint lacks an existing native receipt; refusing to redispatch')
        return launchLocalTurn({role,prompt,model})
      },value=>{
        const receipt=localTurnReceiptSchema.parse(value)
        if(receipt.model!==model||receipt.modelDigest!==host.digest||receipt.cliVersion!==host.cliVersion||receipt.ollamaVersion!==host.ollamaVersion||receipt.cliSha256!==host.cliSha256||
           receipt.promptSha256!==hash(prompt)||receipt.endedAt<receipt.startedAt||
           (role==='remediation'&&first&&(first.session===receipt.session||first.endedAt>receipt.startedAt)))
          throw Error('Local receipt does not match its role, model, or time window')
        return {sessionId:receipt.session,result:receipt}
      },{readOnly:!live})
      if(role==='diagnosis')first={session:result.result.session,digest:result.receiptDigest,endedAt:result.result.endedAt}
      console.log(role,result.reused?'reused committed receipt':'committed native local receipt',result.result.session)
      return result.result.finalText
    }
    const checkpoint=[...checkpointSlots].reverse().map(label=>
      readJournalSnapshot(dir,jobId,base,label,value=>inspectCheckpoint(value,label))).find(Boolean)
    const verdict=await runLocalOmega(capture.rows,exchange(true),{checkpoint,replay:exchange(false),
      saveCheckpoint:async value=>{
        const label=checkpointLabel(value)
        if(!checkpointSlots.includes(label))throw Error('Unexpected local checkpoint frontier')
        await journalSnapshot(dir,jobId,base,label,async()=>value,item=>inspectCheckpoint(item,label))
        if(mode==='drill'&&label==='omega-2'){
          console.log('Recovery drill: hard stop after committed diagnosis',jobId)
          process.kill(process.pid,'SIGKILL')
        }
      },
    })
    console.log(JSON.stringify({jobId,base,fixture,verdict,hardware:{
      invocationElapsedMs:Math.round(performance.now()-wall),parentCpuMicroseconds:process.cpuUsage(cpu),
      guestRamBytes:totalmem(),minGuestFreeBytes:Math.min(available,freemem()),
    },repairAttempted:false,nightShiftQualified:false},null,2))
    if(verdict.review.decision==='block')process.exitCode=1
  }finally{clearInterval(monitor)}
}
main().catch((error:unknown)=>{
  console.error(error instanceof z.ZodError?'Invalid local audit configuration or evidence':error instanceof Error?error.message:'Local audit stopped')
  process.exitCode=1
})
