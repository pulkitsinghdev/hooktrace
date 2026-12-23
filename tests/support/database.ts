import {inject} from 'vitest'
import {randomBytes} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import pg from 'pg'
import {all,pglite,postgres,type Database} from '../../src/platform/db.ts'
import {ensureLogin,migrate} from '../../src/platform/migrations.ts'

export type Store=Database&{sql(text:string,...values:unknown[]):Promise<Record<string,any>[]>} // eslint-disable-line @typescript-eslint/no-explicit-any
const extend=(db:Database):Store=>Object.assign(db,{sql:(text:string,...values:unknown[])=>db.owner(t=>all(t,text,...values))})
export async function emptyDatabase(){
 const {owner}=inject('cluster'),name='t_'+randomBytes(6).toString('hex')
 const client=new pg.Client(owner+'postgres')
 await client.connect()
 await client.query('create database '+name)
 await client.end()
 return name
}
export async function open(kind:'pglite'|'postgres',prepare=true):Promise<Store>{
 if(kind==='pglite'){
  const db=extend(pglite(new PGlite()))
  if(prepare)await migrate(db)
  return db
 }
 const {owner,web,secret}=inject('cluster'),name=await emptyDatabase()
 const db=extend(postgres({owner:owner+name,app:web+name,max:5}))
 if(!prepare)return db
 // Roles are shared by the whole server, so parallel files take turns.
 const lock=new pg.Client(owner+'postgres')
 await lock.connect()
 try{await lock.query('select pg_advisory_lock(1)');await migrate(db);await ensureLogin(db,secret)}finally{await lock.end()}
 return db
}
