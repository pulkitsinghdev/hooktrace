import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {z} from 'zod'
import {launchLocalTurn,localTurnReceiptSchema,preflightLocalTirion} from '../local-tirion.ts'
import {journalRole} from '../local-journal.ts'
import {defaultLocalModel} from '../local-model.ts'
import {revision} from '../worker.ts'

// Runs one approved diagnosis with Tirion inside the existing offline sandbox. See docs/AGENT-OPERATIONS.md.
const hex=z.string().regex(/^[a-f0-9]{64}$/)
const task=z.object({version:z.literal(1),id:z.uuid(),state:z.literal('approved'),prompt:z.string().max(8192),digest:hex})
async function main(){
 const [input,output]=process.argv.slice(2)
 if(!input||!output)throw Error('Usage: npm run agent -- <approved-task.json> <receipt.json>')
 const t=task.parse(JSON.parse(readFileSync(input,'utf8'))),sha=(s:string)=>createHash('sha256').update(s).digest('hex')
 if(sha(t.prompt)!==t.digest)throw Error('Task prompt does not match its digest')
 const model=defaultLocalModel,host=await preflightLocalTirion(model)
 // The journal records the intent before the model starts, so an interrupted task is never dispatched twice.
 const done=await journalRole({directory:join(process.cwd(),'runs','local-audit'),jobId:t.id,revision:revision(),role:'diagnosis',prompt:t.prompt,model,measurementDigest:t.digest,
  transport:'tirion-local-ollama:'+host.digest+':'+host.cliSha256+':'+host.ollamaVersion},()=>launchLocalTurn({role:'incident',prompt:t.prompt,model}),value=>{
  const receipt=localTurnReceiptSchema.parse(value)
  if(receipt.promptSha256!==t.digest||receipt.model!==model||receipt.modelDigest!==host.digest||receipt.cliSha256!==host.cliSha256)throw Error('Receipt does not match the approved task')
  return {sessionId:receipt.session,result:receipt}
 })
 writeFileSync(output,JSON.stringify(done.result),{flag:'wx',mode:0o600})
 console.log(done.reused?'Reused the committed receipt.':'One local request completed.','Upload the receipt in the incident view.')
}
main().catch(e=>{console.error(e instanceof z.ZodError?'Invalid or unapproved task file':e instanceof Error?e.message:'Diagnosis stopped');process.exitCode=1})
