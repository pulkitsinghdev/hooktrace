import {createHash} from 'node:crypto'
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {PGlite} from '@electric-sql/pglite'
import {all,one,pglite,type Database} from './db.ts'
import {requireThat} from './store.ts'
import {byText} from '../order.ts'

export async function counts(db:Database){
 return db.owner(async t=>{
  const result:Record<string,number>={}
  for(const {name} of await all(t,"select relname as name from pg_class where relkind='r' and relname like 'ht_%' order by 1"))
   result[name]=Number((await one(t,'select count(*) as n from '+name))!.n)
  return result
 })
}
const files=(dir:string):string[]=>readdirSync(dir).flatMap(n=>{const p=join(dir,n);return statSync(p).isDirectory()?files(p):[p]})
// Copies a closed local store, then opens the copy and compares every table before reporting success.
export async function backup(source:string,parent:string){
 requireThat(existsSync(join(source,'PG_VERSION')),404,'No local store to back up')
 const expected=await using(source,counts),target=join(parent,new Date().toISOString().replace(/[:.]/g,'-'))
 mkdirSync(parent,{recursive:true,mode:0o700});mkdirSync(target,{mode:0o700})
 cpSync(source,join(target,'db'),{recursive:true,errorOnExist:true,force:false})
 const manifest=files(join(target,'db')).sort(byText).map(p=>createHash('sha256').update(readFileSync(p)).digest('hex')+'  '+relative(target,p)).join('\n')+'\n'
 writeFileSync(join(target,'SHA256SUMS'),manifest,{flag:'wx',mode:0o600})
 // The check runs on a second copy so the backup itself is never opened or changed.
 const trial=join(target,'verify')
 cpSync(join(target,'db'),trial,{recursive:true})
 requireThat(JSON.stringify(await using(trial,counts))===JSON.stringify(expected),500,'Backup verification failed')
 rmSync(trial,{recursive:true})
 return {target,counts:expected}
}
async function using<T>(dir:string,run:(db:Database)=>Promise<T>){
 const db=pglite(new PGlite(dir))
 try{return await run(db)}finally{await db.close()}
}
