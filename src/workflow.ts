import {AgentWorkflowRunner,OmegaRuntime,ProviderRegistry,ToolRegistry,defineWorkflow,inputStep,toolStep,outputStep} from '@future-agi/omega-core'
import {tool} from '@future-agi/omega-sdk'
import {approval,inspect} from './control.ts'
import {assertTransport} from './worker.ts'
import {needsTriage} from './triage.ts'
import {folder,lease,stages,onceOnly,save,log,read,type Meta} from './store.ts'
import {triage} from './triage.ts'
import {runStage} from './roles.ts'

export async function workflow(job:Meta,drill=false){
 const release=lease(folder(job.id))
 try{
   if(inspect(job)?.phase==='finished')return
   if(needsTriage(job))assertTransport()
   await execute(job,drill)
 }finally{release()}
}

async function execute(job:Meta,drill:boolean){
 const {id}=job
 const tools=new ToolRegistry()
 for(const role of stages){
   tools.register(tool({name:role,description:'HookTrace '+role,inputSchema:{type:'object',properties:{},additionalProperties:false},
     execute:async()=>{
       if(role==='worker'&&!approval(job)){
         log(id,'review requested','Review the measured proposal before continuing')
         throw Error('Approval required')
       }
       await onceOnly(id,role,async()=>{
         if(drill&&role==='scenarios'){
           log(id,'interrupt','Hard stop during scenarios')
           process.kill(process.pid,'SIGKILL')
           await new Promise<never>(()=>{})
         }
         return runStage(job,role)
       })
       return {operation:id+'/'+role}
     }}))
 }
 const {agents,steps,provider}=triage(job)
 const providers=new ProviderRegistry()
 if(agents.length)providers.register(provider)
 const definition=defineWorkflow({id:'hooktrace',name:'HookTrace',steps:[
   inputStep(),...stages.flatMap(role=>[
     ...role==='worker'?steps:[],
     toolStep(role,role,{arguments:{},retry:{maxAttempts:1,backoffMs:100}})
   ]),
   outputStep('final',{inputFrom:'nodes.report.content'})
 ]}).workflow
 const runner=new AgentWorkflowRunner({runtime:new OmegaRuntime({tools,providers}),agents,
   onEvent:async event=>{
     if(event.kind!=='workflow.checkpointed')return
     const cp=event.checkpoint
     if(!cp)return
     if(cp.phase==='after_superstep'||cp.phase==='finished'){
       save(id,'checkpoint',cp)
       log(id,'checkpoint',cp.phase+' '+cp.superstep+' next '+cp.nextNodeIds.join(','))
     }
   }})
 type Checkpoint=NonNullable<Parameters<typeof runner.resume>[2]>['checkpoint']
 const checkpoint=read(id,'checkpoint') as Checkpoint|undefined
 if(checkpoint?.phase==='finished')return
 if(checkpoint){
   log(id,'resume',checkpoint.nextNodeIds.join(','))
   for(const role of stages)if(read(id,role))log(id,'retained',role)
   await runner.resume(definition,{input:checkpoint.state.input},{checkpoint})
 }else await runner.run(definition,{input:{id}})
 const last=read(id,'checkpoint') as Checkpoint|undefined
 if(!read(id,'report')||last?.phase!=='finished')throw Error('Incomplete workflow')
 inspect(job)
 log(id,'finished','Report saved')
}
