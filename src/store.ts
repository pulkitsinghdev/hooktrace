import {appendFileSync,readFileSync,existsSync,renameSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {reconcile,redact} from './policy.mjs'

export const stages=['map','contract','scenarios','plan','worker','verify','report'] as const
export type Stage=typeof stages[number]
export const workspace=z.strictObject({id:z.union([z.literal('sample'),z.string().uuid()]),name:z.string().trim().min(1).max(48).regex(/^[\p{L}\p{N} ._-]+$/u),retryDelayMs:z.int().min(0).max(3000),review:z.boolean(),archived:z.boolean()})
export type Workspace=z.infer<typeof workspace>
export const sample:Workspace={id:'sample',name:'Credit ledger',retryDelayMs:0,review:false,archived:false}
export const meta=z.object({id:z.string().uuid(),mode:z.enum(['demo','repair','audit','watch']),start:z.string(),revision:z.string(),workspace:workspace.optional(),format:z.literal(2).optional()})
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
export function create(mode:Meta['mode'],revision:string,id:string=randomUUID(),settings:Workspace=sample){
 const record=meta.parse({mode,revision,id,format:2,workspace:settings,start:new Date().toISOString()})
 mkdirSync('runs',{recursive:true})
 mkdirSync(folder(id))
 save(id,'meta',record)
 log(id,'created',mode)
 return record
}
export function list(){
 return existsSync('runs')?readdirSync('runs').filter(id=>z.string().uuid().safeParse(id).success)
  .flatMap(id=>{
    try{const job=meta.parse(read(id,'meta'));return job.id===id?[job]:[]}catch{return []}
  })
  .sort((a,b)=>b.start.localeCompare(a.start)):[]
}
export async function onceOnly(id:string,role:Stage,fn:()=>Promise<unknown>){
 const intent=role+'-started'
 const action=reconcile(role,!!read(id,intent),!!read(id,role))
 if(action==='reuse'){verifySeal(id,role);log(id,'skipped',role);return}
 if(action==='review'){
   log(id,'human review','Worker interrupted. Inspect disposable directory before starting another repair.')
   throw Error('Uncertain worker outcome')
 }
 if(role==='worker')claim(id,intent,{operation:id+'/'+role})
 else save(id,intent,{operation:id+'/'+role})
 log(id,'started',role)
 const result=await fn()
 seal(id,role,result)
 log(id,'completed',role)
}

// Write checksum first. A crash between files cannot promote an unverified result.
export function digest(data:unknown){
 return createHash('sha256').update(JSON.stringify(data)).digest('hex')
}
export function seal(id:string,role:string,result:unknown){
 const sum=digest({id,role,result})
 save(id,role+'-seal',{sum})
 save(id,role,result)
}
export function verifySeal(id:string,role:string){
 const result=read(id,role)
 if(result===undefined)throw Error('Missing '+role)
 const stamp=read(id,role+'-seal')
 if((stamp||meta.parse(read(id,'meta')).format===2)&&
   !z.object({sum:z.literal(digest({id,role,result}))}).safeParse(stamp).success)throw Error('Invalid '+role+' checksum')
}
// A SQLite write lease is released by the OS even if the runner is killed.
export function lease(dir:string){
 const db=new DatabaseSync(join(dir,'owner.sqlite'))
 try{db.exec('BEGIN IMMEDIATE')}catch{db.close();throw Error('Job already running')}
 return ()=>db.close()
}
export function busy(id:string){
 if(!existsSync(join(folder(id),'owner.sqlite')))return false
 try{lease(folder(id))();return false}catch{return true}
}
