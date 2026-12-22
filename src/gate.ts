import {z} from 'zod'
import {git,hash,revision,source,type Receipt} from './worker.ts'
export const gate=z.object({status:z.enum(['OK','ERROR','pending']),project:z.string().optional(),analyzedAt:z.string().optional(),revision:z.string(),analysis:z.string(),reason:z.string()})
export async function lookup(worker:Receipt){
 const sha=revision()
 function pending(reason:string){return gate.parse({status:'pending',revision:sha,reason,analysis:''})}
 const key=process.env.SONAR_PROJECT_KEY
 const token=process.env.SONAR_TOKEN
 if(!key||!token||worker.kind!=='tirion'||!worker.ok)return pending('Requires a Tirion patch and configured Cloud access')
 if(!/^[\w.:-]+$/.test(key))return pending('Invalid project key')
 try{
   if(git(['branch','--show-current'])!=='main'||git(['status','--porcelain'])||
     hash(source('sample/write.ts'))!==worker.digest||
     hash(git(['show','HEAD:sample/write.ts'])+'\n')!==worker.digest)return pending('Need clean main with exact candidate')
   async function request(api:string){
     const res=await fetch('https://sonarcloud.io/api/'+api,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(12000)})
     if(!res.ok)throw Error('Cloud unavailable')
     return res.json()
   }
   const latest=z.object({analyses:z.array(z.object({key:z.string(),revision:z.string(),date:z.string()}))})
    .parse(await request('project_analyses/search?project='+encodeURIComponent(key)+'&branch=main&ps=1')).analyses[0]
   if(!latest?.key||latest.revision!==sha||!(Date.parse(latest.date)>=Date.parse(worker.at)))return pending('Awaiting matching post-repair main analysis')
   const response=await request('qualitygates/project_status?analysisId='+encodeURIComponent(latest.key))
   const {projectStatus}=z.object({projectStatus:z.object({status:z.enum(['OK','ERROR']),ignoredConditions:z.literal(false).optional()})}).parse(response)
   if(revision()!==sha||git(['status','--porcelain'])||git(['branch','--show-current'])!=='main')return pending('Checkout changed during analysis')
   return gate.parse({project:key,analyzedAt:latest.date,status:projectStatus.status,revision:sha,analysis:latest.key,reason:'Cloud analysis for clean main'})
 }catch{return pending('Cloud lookup failed or revision data missing')}
}
