import {useEffect,useState} from 'react'
import type {Meta,Workspace} from '../src/store.ts'
import type {Receipt} from '../src/worker.ts'
export type Row={started?:string,ended?:string,deliveries?:{at:string,id:string,bytes:number,status:number}[],name:string,effects:number,codes:number[],timeline:string[],pass:boolean,expected:number}
export type Run={meta:Meta,state?:string,owned?:boolean,canResume?:boolean,requiresApproval?:boolean,approval?:{at:string},
 proposal?:{digest:string,file:string,before:string,after:string},checkpoint?:{phase:string,next:string[],completed:string[]},
 incomplete?:string[],reused?:string[],observedAttempts?:number,invocationIntents?:number,accountingComplete?:boolean,
 agents?:{name:string,state:string,started?:string,completed?:string,target?:string,answer?:{decision?:string,finding?:string,reason?:string},usage?:{provider_request_attempts:number}}[],history:{event:string,at:string,detail:string}[],
 map?:{label:string,file:string,line:number}[],
 contract?:{route:string,profile:string,assumptions:string[]},
 scenarios?:Row[],plan?:{confirmed:boolean,brief:string},worker?:Receipt,
 verify?:{after:Row[],passed:boolean,checks:Record<string,boolean>,gate:{project?:string,analyzedAt?:string,status:string,analysis:string,revision:string,reason:string}},
 report?:{decision:string,ended:string,findings:string[],remaining:string[],failedChecks:string[],action:string,limit:string,recoveries:number}}
const snapshot=import.meta.env.VITE_SNAPSHOT==='1'
type Settings={spaces:Workspace[],integrations:{transport:string,provider:string,auth:string,cloud:string},running?:string}
async function request(path:string,data?:object){
 const response=await fetch(path,{cache:'no-store',...data?{method:'POST',headers:{'Content-Type':'application/json','X-HookTrace':'local'},body:JSON.stringify(data)}:{}})
 if(!response.ok)throw Error((await response.json()).error??'Evidence unavailable')
 return response.json()
}
export function useEvidence(){
 const [jobs,setJobs]=useState<Meta[]>([])
 const [space,setSpace]=useState('sample')
 const [chosen,choose]=useState('')
 const [settings,configure]=useState<Settings>()
 const [run,setRun]=useState<Run>()
 const [state,setState]=useState('Loading evidence…')
 const [error,show]=useState('')
 const [pending,lock]=useState(false)
 const [generation,refresh]=useState(0)
 function open(id:string){setSpace(id);choose('');setRun(undefined);show('')}
 async function perform(path:string,data:object){
   if(pending)return
   lock(true);show('')
   try{
     const result=await request('/api/'+path,data)
     if(path==='spaces')open(result.archived?'sample':result.id)
     else choose(result.id)
     refresh(n=>n+1)
   }catch(e){show(e instanceof Error?e.message:'Request failed')}
   finally{lock(false)}
 }
 useEffect(()=>{
   let active=true,timer=0
   async function load(){
     try{
       const one:Run|undefined=snapshot?await request('/snapshot.json'):undefined
       const config:Settings|undefined=one?undefined:await request('/api/settings')
       const list:Meta[]=one?[one.meta]:(await request('/api/jobs')).filter((j:Meta)=>(j.workspace?.id??'sample')===space)
       const id=list.find(j=>j.id===chosen)?.id??list[0]?.id
       const data:Run|undefined=one??(id?await request('/api/jobs/'+id):undefined)
       if(active){configure(config);setJobs(list);setRun(data);setState(data?'':'Start a sample to compare eight scenarios with signed deliveries and retries. No credentials needed.')}
     }catch{
       if(active){setState('Evidence unavailable. Check the local API or snapshot.');setRun(undefined)}
     }finally{if(active&&!snapshot)timer=window.setTimeout(load,3000)}
   }
   void load()
   return ()=>{active=false;window.clearTimeout(timer)}
 },[chosen,space,generation])
 return {jobs,run,state,choose,snapshot,space,settings,open,perform,error,pending}
}
export function clock(at?:string){return at?new Date(at).toLocaleTimeString('en-GB',{hour12:false}):'—'}
