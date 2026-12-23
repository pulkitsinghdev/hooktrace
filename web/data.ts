import {useEffect,useState} from 'react'
import type {Meta,Workspace} from '../src/store.ts'
import type {Receipt} from '../src/worker.ts'
export type Row={started?:string,ended?:string,deliveries?:{at:string,id:string,bytes:number,status:number}[],name:string,effects:number,codes:number[],timeline:string[],pass:boolean,expected:number}
export type Run={meta:Meta,native?:{schedule?:{cycle:number,interval:number,scheduled:number,elapsed:number},measurementHash?:string,fixture:string,model:string,ended?:string,issues:string[]},state?:string,owned?:boolean,canResume?:boolean,requiresApproval?:boolean,approval?:{at:string},
 proposal?:{digest:string,file:string,before:string,after:string},checkpoint?:{phase:string,next:string[],completed:string[]},
 incomplete?:string[],reused?:string[],observedAttempts?:number,invocationIntents?:number,accountingComplete?:boolean,
 agents?:{receiptDigest?:string,priorReceiptDigest?:string|null,ended?:string,name:string,state:string,started?:string,completed?:string,target?:string,answer?:{count?:number,decision?:string,finding?:string,reason?:string},usage?:{provider_request_attempts:number}}[],history:{event:string,at:string,detail:string}[],
 map?:{label:string,file:string,line:number}[],
 contract?:{route:string,profile:string,assumptions:string[]},
 scenarios?:Row[],plan?:{confirmed:boolean,brief:string},worker?:Receipt,
 verify?:{after:Row[],passed:boolean,checks:Record<string,boolean>,gate:{project?:string,analyzedAt?:string,status:string,analysis:string,revision:string,reason:string}},
 report?:{decision:string,ended:string,findings:string[],remaining:string[],failedChecks:string[],action:string,limit:string,recoveries:number}}
const snapshot=import.meta.env.VITE_SNAPSHOT==='1'
export type Settings={spaces:Workspace[],integrations:{transport:string,provider:string,auth:string,cloud:string},running?:string}
export async function request(path:string,data?:object){
 const options:RequestInit={cache:'no-store',redirect:'error'}
 if(data)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-HookTrace':'local'},body:JSON.stringify(data)})
 let response:Response
 switch(path){
   case '/api/jobs':response=await fetch('/api/jobs',options);break
   case '/api/spaces':response=await fetch('/api/spaces',options);break
   case '/api/settings':response=await fetch('/api/settings',options);break
   case '/api/evidence':response=await fetch('/api/evidence',options);break
   case '/snapshot.json':response=await fetch('/snapshot.json',options);break
   default:throw Error('Unknown dashboard endpoint')
 }
 if(!response.ok)throw Error((await response.json()).error??'Evidence unavailable')
 return response.json()
}
export async function readWorkspace(space:string,chosen:string,staticView=snapshot){
 const one:Run|undefined=staticView?await request('/snapshot.json'):undefined
 const settings:Settings|undefined=one?undefined:await request('/api/settings')
 const jobs:Meta[]=one?[one.meta]:(await request('/api/jobs')).filter((j:Meta)=>(j.workspace?.id??'sample')===space)
 const id=jobs.find(j=>j.id===chosen)?.id??jobs[0]?.id
 const run:Run|undefined=one??(id?await request('/api/evidence',{id}):undefined)
 if(run&&run.meta.id!==id)throw Error('Unexpected workflow identity')
 return {settings,jobs,run,state:run?'':'Start a sample to compare eight scenarios with signed deliveries and retries. No credentials needed.'}
}
type View={settings?:Settings,jobs:Meta[],run?:Run,state:string,space:string,pending:boolean,error:string}
export class Inspector{
 view:View={jobs:[],space:'sample',pending:false,error:'',state:'Loading evidence…'}
 private chosen=''
 private generation=0
 constructor(private readonly notify:(v:View)=>void){}
 private set(update:Partial<View>){
   this.view={...this.view,...update}
   this.notify(this.view)
 }
 stop(){this.generation++}
 async refresh(){
   const current=++this.generation
   try{
     const result=await readWorkspace(this.view.space,this.chosen)
     if(current===this.generation)this.set(result)
   }catch{
     if(current===this.generation)this.set({state:'Evidence unavailable. Check the local API or snapshot.',run:undefined})
   }
 }
 open=async(space:string)=>{
   this.chosen=''
   this.set({space,jobs:[],run:undefined,state:'Loading evidence…',error:''})
   await this.refresh()
 }
 choose=async(id:string)=>{
   this.chosen=id
   await this.refresh()
 }
 perform=async(path:string,data:object)=>{
   if(this.view.pending)return
   this.set({pending:true,error:''})
   try{
     if(path!=='jobs'&&path!=='spaces')throw Error('Unknown action')
     const result=await request(path==='jobs'?'/api/jobs':'/api/spaces',data)
     if(path==='spaces')await this.open(result.archived?'sample':result.id)
     else await this.choose(result.id)
   }catch(e){this.set({error:e instanceof Error?e.message:'Request failed'})}
   finally{this.set({pending:false})}
 }
}
export function useEvidence(){
 const [view,update]=useState<View>()
 const [inspector]=useState(()=>new Inspector(update))
 useEffect(()=>{
   let active=true,timer=0
   async function load(){
     await inspector.refresh()
     if(active&&!snapshot)timer=window.setTimeout(load,3000)
   }
   void load()
   return ()=>{active=false;inspector.stop();window.clearTimeout(timer)}
 },[inspector])
 return {...view??inspector.view,choose:inspector.choose,open:inspector.open,perform:inspector.perform,snapshot}
}
export function clock(at?:string){return at?new Date(at).toLocaleTimeString('en-GB',{hour12:false}):'—'}
