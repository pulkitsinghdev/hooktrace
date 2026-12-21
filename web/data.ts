import {useEffect,useState} from 'react'
import type {Meta} from '../src/store.ts'
import type {Receipt} from '../src/worker.ts'
export type Row={name:string,effects:number,codes:number[],timeline:string[],pass:boolean,expected:number}
export type Run={meta:Meta,history:{event:string,at:string,detail:string}[],
 map?:{label:string,file:string,line:number}[],
 contract?:{route:string,profile:string,assumptions:string[]},
 scenarios?:Row[],plan?:{confirmed:boolean,brief:string},worker?:Receipt,
 verify?:{after:Row[],passed:boolean,checks:Record<string,boolean>,gate:{status:string,analysis:string,revision:string,reason:string}},
 report?:{decision:string,ended:string,findings:string[],remaining:string[],failedChecks:string[],action:string,limit:string,recoveries:number}}
const snapshot=import.meta.env.VITE_SNAPSHOT==='1'
async function request(path:string){
 const response=await fetch(path,{cache:'no-store'})
 if(!response.ok)throw Error('Cannot read evidence')
 return response.json()
}
export function useEvidence(){
 const [jobs,setJobs]=useState<Meta[]>([])
 const [chosen,choose]=useState('')
 const [run,setRun]=useState<Run>()
 const [state,setState]=useState('Loading evidence…')
 useEffect(()=>{
   let active=true,timer=0
   async function refresh(){
     try{
       const one:Run|undefined=snapshot?await request('/snapshot.json'):undefined
       const list:Meta[]=one?[one.meta]:await request('/api/jobs')
       const id=list.find(j=>j.id===chosen)?.id??list[0]?.id
       const data:Run|undefined=one??(id?await request('/api/jobs/'+id):undefined)
       if(active){setJobs(list);setRun(data);setState(data?'':'No runs yet. Start npm run demo in the project folder.')}
     }catch{
       if(active){setState('Evidence unavailable. Check the local API or snapshot.');setRun(undefined)}
     }finally{if(active&&!snapshot)timer=window.setTimeout(refresh,3500)}
   }
   void refresh()
   return ()=>{active=false;window.clearTimeout(timer)}
 },[chosen])
 return {jobs,run,state,choose,snapshot}
}
export function clock(at?:string){return at?new Date(at).toLocaleTimeString('en-GB',{hour12:false}):'—'}
