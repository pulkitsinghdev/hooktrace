import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {meta,read,save,create,log} from './store.ts'
import {git,revision} from './worker.ts'
import {verify,report} from './roles.ts'
import {workflow} from './workflow.ts'

const mode=z.enum(['demo','audit','repair','resume','drill','review']).parse(process.argv[2])
const id=mode==='drill'||mode==='resume'||mode==='review'?z.string().uuid().parse(process.argv[3]):randomUUID()
if(mode==='repair'&&(revision()==='unversioned'||git(['status','--porcelain'])))throw Error('Commit reviewed local files first')
const job=mode==='resume'||mode==='review'?meta.parse(read(id,'meta')):create(mode==='drill'?'demo':mode,revision(),id)
if(job.id!==id)throw Error('Run identity mismatch')
console.log('Run',id)
try{
 if(mode==='review'){
   if(!read(id,'report')||job.mode!=='repair')throw Error('Expected a completed repair')
   if(git(['status','--porcelain'])||git(['branch','--show-current'])!=='main')throw Error('Clean main required')
   const result=await verify(job)
   save(id,'verify',result)
   save(id,'report',report(job))
   log(id,'gate review',result.gate.status+' '+result.gate.revision+' '+result.gate.analysis)
 }else await workflow(job,mode==='drill')
 const summary=z.object({decision:z.string()}).passthrough().parse(read(id,'report'))
 console.log(summary)
 if(summary.decision==='rejected')process.exitCode=1
}catch{
 log(id,'failed','Inspect last checkpoint and saved role results')
 console.error('Stopped. Inspect runs/'+id+'/audit.jsonl')
 process.exitCode=1
}
