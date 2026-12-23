import {PGlite} from '@electric-sql/pglite'
import pg from 'pg'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row=Record<string,any>
export interface DB{query(sql:string,values?:unknown[]):Promise<{rows:Row[]}>}
// Every transaction declares its tenant. Row policies compare these values with each row.
export type Scope={space?:string,actor?:string}
export interface Database{
 kind:'pglite'|'postgres'
 // Runs as the restricted application role with row policies in force.
 tx<T>(scope:Scope,run:(t:DB)=>Promise<T>):Promise<T>
 // Runs as the schema owner. Only migrations, key rotation and tests use this.
 owner<T>(run:(t:DB&{script(sql:string):Promise<void>})=>Promise<T>):Promise<T>
 close():Promise<void>
}
export const all=async(db:DB,sql:string,...values:unknown[])=>(await db.query(sql,values)).rows
export const one=async(db:DB,sql:string,...values:unknown[]):Promise<Row|undefined>=>(await all(db,sql,...values))[0]
const enter=async(t:DB,scope:Scope)=>{
 await t.query("select set_config('role','hooktrace_app',true),set_config('app.space',$1,true),set_config('app.actor',$2,true)",[scope.space??'',scope.actor??''])
}
// Local development and tests. One process and one connection. This is not a PostgreSQL server.
export function pglite(source:PGlite|string):Database{
 const lite=typeof source==='string'?new PGlite(source):source
 return {kind:'pglite',
  tx:(scope,run)=>lite.transaction(async t=>{await enter(t as DB,scope);return run(t as DB)}),
  owner:run=>lite.transaction(t=>run({query:(sql,values)=>t.query(sql,values as unknown[]) as Promise<{rows:Row[]}>,script:async sql=>{await t.exec(sql)}})),
  close:()=>lite.close()}
}
const local=(host:string)=>['127.0.0.1','localhost','::1'].includes(host)
function connection(raw:string,max:number){
 const url=new URL(raw)
 // TLS policy is fixed here so a connection string cannot weaken certificate checks.
 for(const name of ['sslmode','channel_binding','sslrootcert','sslcert','sslkey'])url.searchParams.delete(name)
 const pool=new pg.Pool({connectionString:url.href,max,ssl:local(url.hostname)?false:{rejectUnauthorized:true},
  idleTimeoutMillis:20000,connectionTimeoutMillis:15000,statement_timeout:15000,idle_in_transaction_session_timeout:20000,allowExitOnIdle:true})
 // Idle connections drop when a hosted database suspends. The next query reconnects.
 pool.on('error',()=>console.error(JSON.stringify({event:'database_idle_disconnect'})))
 return pool
}
async function transact<T>(pool:pg.Pool,run:(c:pg.PoolClient)=>Promise<T>){
 const client=await pool.connect()
 let broken:Error|undefined
 // The pool listens only to idle connections. Without this, losing one in use would stop the whole process.
 const lost=(e:Error)=>{broken=e}
 client.on('error',lost)
 try{
  await client.query('begin')
  const result=await run(client)
  await client.query('commit')
  return result
 }catch(e){
  await client.query('rollback').catch(x=>{broken=x})
  throw e
 }finally{client.off('error',lost);client.release(broken)}
}
export function postgres(options:{app:string,owner?:string,max?:number}):Database{
 const pool=connection(options.app,options.max??5)
 const admin=options.owner?connection(options.owner,1):undefined
 return {kind:'postgres',
  tx:(scope,run)=>transact(pool,async c=>{await enter(c,scope);return run(c)}),
  owner:run=>{
   if(!admin)throw Error('Owner connection not configured')
   return transact(admin,c=>run({query:(sql,values)=>c.query(sql,values),script:async sql=>{await c.query(sql)}}))
  },
  close:async()=>{await Promise.all([pool.end(),admin?.end()])}}
}
