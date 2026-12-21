import {performance} from 'node:perf_hooks'
import {setTimeout as sleep} from 'node:timers/promises'
import {appendFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {workflow} from './workflow.ts'
import {revision,git} from './worker.ts'
import {create,read} from './store.ts'
import {z} from 'zod'
const base=revision()
if(base==='unversioned'||git(['status','--porcelain']))throw Error('Start from a clean checkout')
const start=performance.now(),file='runs/night-'+randomUUID()+'.jsonl'
console.log(file)
let count=0,failures=0,last=Date.now()
const record=(event:string,data:object)=>appendFileSync(file,JSON.stringify({at:new Date().toISOString(),event,base,elapsedMs:Math.floor(performance.now()-start),...data})+'\n',{flush:true})
const first=create('watch',base)
record('start',{mode:'reference regression watch'})
for(;;){
 if(Date.now()-last>600000){record('gap',{milliseconds:Date.now()-last});failures++}
 last=Date.now()
 const job=count===0?first:create('watch',base)
 if(revision()!==base||git(['status','--porcelain'])){record('stopped',{reason:'checkout changed'});throw Error('Checkout changed')}
 try{
   await workflow(job)
   const summary=z.object({decision:z.string(),findings:z.array(z.string()),remaining:z.array(z.string())}).parse(read(job.id,'report'))
   if(summary.decision!=='reference only')failures++
   record('cycle',{id:job.id,...summary})
 }catch{failures++;record('error',{id:job.id})}
 count++
 if(performance.now()-start>=21600000)break
 await sleep(300000)
}
record('end',{count,failures})
if(failures)process.exitCode=1
