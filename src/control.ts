import {z} from 'zod'
import {claim,digest,folder,lease,log,meta,read,stages,verifySeal,type Meta} from './store.ts'
import {authorized,needsTriage,rows,plan} from './triage.ts'
import {confirmed} from './policy.mjs'
import {source,receipt} from './worker.ts'

export function proposal(job:Meta){
 const {id}=job
 if(!read(id,'plan')||!plan.parse(read(id,'plan')).confirmed||!confirmed(rows.parse(read(id,'scenarios'))))return
 if(needsTriage(job)&&(!read(id,'remediation')||!authorized(job)))return
 const change={job:id,revision:job.revision,mode:job.mode,file:'write.ts',
   before:source('fixtures/red.ts').trim(),after:source('sample/write.ts').trim(),
   measurements:digest(read(id,'scenarios')),review:read(id,'remediation')?digest(read(id,'remediation')):null}
 return {...change,digest:digest(change)}
}
export function needsApproval(job:Meta){
 return job.mode==='repair'||job.workspace?.review===true
}
export function approval(job:Meta){
 const q=proposal(job)
 if(!needsApproval(job)||!q)return true
 const prior=read(job.id,'approval')
 if(!prior)return false
 z.strictObject({job:z.literal(job.id),digest:z.literal(q.digest),at:z.iso.datetime()}).parse(prior)
 return true
}
export function approve(job:Meta,expected:string){
 const {id}=job
 const release=lease(folder(id))
 try{
   const q=proposal(job)
   if(!q||!needsApproval(job)||q.digest!==expected||read(id,'worker-started'))throw Error('Proposal changed or already started')
   claim(id,'approval',{job:id,digest:expected,at:new Date().toISOString()})
   log(id,'approved',expected)
 }finally{release()}
}

export function inspect(job:Meta){
 const {id}=job
 const saved=meta.parse(read(id,'meta'))
 if(digest(job)!==digest(saved))throw Error('Job metadata mismatch')
 const raw=read(id,'checkpoint')
 if(!raw){
   if(stages.some(role=>read(id,role+'-started')))throw Error('Lost checkpoint')
   return
 }
 const cp=z.object({phase:z.enum(['after_superstep','finished']),superstep:z.int().nonnegative(),
   completedNodeIds:z.array(z.string()),nextNodeIds:z.array(z.string()),
   state:z.object({input:z.object({id:z.literal(id)}),nodes:z.record(z.string(),z.unknown())})}).parse(raw)
 const order=['input','map','contract','scenarios','plan',...needsTriage(job)?['diagnosis','remediation']:[],'worker','verify','report','final']
 const index=cp.superstep+1
 if(index>order.length||cp.phase==='finished'&&index!==order.length||
   cp.completedNodeIds.join()!==order.slice(0,index).join()||cp.nextNodeIds.join()!==order.slice(index,index+1).join())
   throw Error('Inconsistent checkpoint order')
 for(const role of stages){
   const done=cp.completedNodeIds.includes(role)
   if(!done&&read(id,role)===undefined)continue
   if(!done&&cp.nextNodeIds[0]!==role)throw Error('Unexpected saved operation')
   z.object({operation:z.literal(id+'/'+role)}).parse(read(id,role+'-started'))
   verifySeal(id,role)
   if(done)z.object({ok:z.literal(true),content:z.object({operation:z.literal(id+'/'+role)})}).parse(cp.state.nodes[role])
 }
 if(read(id,'worker'))receipt.parse(read(id,'worker'))
 if(cp.completedNodeIds.includes('remediation'))authorized(job)
 return {phase:cp.phase,next:cp.nextNodeIds,completed:cp.completedNodeIds}
}
