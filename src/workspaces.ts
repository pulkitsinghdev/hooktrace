import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {z} from 'zod'
import {lease,sample,workspace,type Workspace} from './store.ts'

const catalog=join('runs','workspaces.json')
export function workspaces(){
 return existsSync(catalog)?z.array(workspace).min(1).parse(JSON.parse(readFileSync(catalog,'utf8'))):[sample]
}
export function findSpace(id:string){
 const current=workspaces().find(space=>space.id===id)
 if(!current||current.archived)throw Error('Workspace unavailable')
 return current
}
export const settings=workspace.omit({id:true,archived:true})
export const change=z.discriminatedUnion('action',[
 settings.extend({action:z.literal('create')}),
 settings.extend({action:z.literal('configure'),id:workspace.shape.id}),
 z.strictObject({action:z.literal('archive'),id:z.string().uuid(),archived:z.boolean()})
])
export function updateSpace(input:unknown){
 const request=change.parse(input)
 mkdirSync('runs',{recursive:true})
 const unlock=lease('runs')
 try{
   const all=workspaces()
   const current:Workspace=request.action==='create'?{...sample,id:randomUUID()}:
     workspace.parse(all.find(w=>w.id===request.id))
   if(request.action==='archive')current.archived=request.archived
   else{
     if(all.some(w=>w.id!==current.id&&w.name.toLowerCase()===request.name.toLowerCase()))throw Error('Name already in use')
     Object.assign(current,settings.strip().parse(request))
   }
   const temp=catalog+'.'+randomUUID()
   writeFileSync(temp,JSON.stringify([...all.filter(w=>w.id!==current.id),current]),{flag:'wx',flush:true})
   renameSync(temp,catalog)
   return current
 }finally{unlock()}
}
