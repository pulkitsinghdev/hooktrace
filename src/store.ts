import {appendFileSync,readFileSync,existsSync,renameSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {reconcile,redact} from './policy.mjs'

export const stages=['map','contract','scenarios','plan','worker','verify','report'] as const
export type Stage=typeof stages[number]
export const meta=z.object({id:z.string().uuid(),mode:z.enum(['demo','repair','audit','watch']),start:z.string(),revision:z.string()})
export type Meta=z.infer<typeof meta>
export function folder(id:string){return join('runs',z.string().uuid().parse(id))}
export function claim(id:string,name:string,data:unknown){
 writeFileSync(join(folder(id),name+'.json'),JSON.stringify(data),{flush:true,flag:'wx'})
}
export function save(id:string,name:string,data:unknown){
 const path=join(folder(id),name+'.json')
 const temp=path+'.'+randomUUID()+'.tmp'
 writeFileSync(temp,JSON.stringify(data,null,2),{flush:true,flag:'wx'})
 renameSync(temp,path)
}
export function read(id:string,name:string):unknown{
 const path=join(folder(id),name+'.json')
 return existsSync(path)?JSON.parse(readFileSync(path,'utf8')):undefined
}
export function log(id:string,event:string,detail:string){
 const line={at:new Date().toISOString(),id,event,detail:redact(detail)}
 appendFileSync(join(folder(id),'audit.jsonl'),JSON.stringify(line)+'\n',{flush:true})
}
export function history(id:string){
 const file=join(folder(id),'audit.jsonl')
 if(!existsSync(file))return []
 return readFileSync(file,'utf8').split('\n').filter(Boolean).map(line=>{
  try{return z.object({id:z.string(),event:z.string(),at:z.string(),detail:z.string()}).parse(JSON.parse(line))}
  catch{return {id,event:'incomplete record',at:'unknown',detail:'Inspect local audit'}}
 })
}
export function create(mode:Meta['mode'],revision:string,id:string=randomUUID()){
 const record=meta.parse({mode,revision,id,start:new Date().toISOString()})
 mkdirSync('runs',{recursive:true})
 mkdirSync(folder(id))
 save(id,'meta',record)
 log(id,'created',mode)
 return record
}
export function list(){
 return existsSync('runs')?readdirSync('runs').filter(id=>z.string().uuid().safeParse(id).success)
  .map(id=>meta.safeParse(read(id,'meta'))).flatMap(r=>r.success?[r.data]:[])
  .sort((a,b)=>b.start.localeCompare(a.start)):[]
}
export async function onceOnly(id:string,role:Stage,fn:()=>Promise<unknown>){
 const intent=role+'-started'
 const action=reconcile(role,!!read(id,intent),!!read(id,role))
 if(action==='reuse'){log(id,'skipped',role);return}
 if(action==='review'){
   log(id,'human review','Worker interrupted. Inspect disposable directory before starting another repair.')
   throw Error('Uncertain worker outcome')
 }
 if(role==='worker')claim(id,intent,{operation:id+'/'+role})
 else save(id,intent,{operation:id+'/'+role})
 log(id,'started',role)
 const result=await fn()
 save(id,role,result)
 log(id,'completed',role)
}
