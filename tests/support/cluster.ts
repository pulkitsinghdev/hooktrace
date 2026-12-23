import EmbeddedPostgres from 'embedded-postgres'
import {mkdtemp,rm} from 'node:fs/promises'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import type {TestProject} from 'vitest/node'

// One disposable PostgreSQL server for the whole test run. Each test file creates its own database in it.
export default async function setup(project:TestProject){
 const dir=await mkdtemp(join(tmpdir(),'hooktrace-pg-')),password=randomBytes(16).toString('hex'),web=randomBytes(32).toString('hex')
 const probe=createServer().listen(0,'127.0.0.1')
 await once(probe,'listening')
 const address=probe.address()
 if(!address||typeof address==='string')throw Error('No port')
 probe.close();await once(probe,'close')
 const server=new EmbeddedPostgres({databaseDir:join(dir,'data'),user:'postgres',password,port:address.port,persistent:false,
  postgresFlags:['-c','listen_addresses=127.0.0.1','-c','unix_socket_directories='+dir,'-c','shared_buffers=32MB','-c','max_connections=60'],onLog:()=>{},onError:()=>{}})
 await server.initialise();await server.start()
 const client=server.getPgClient()
 await client.connect()
 // The owner is deliberately not a superuser, as on managed PostgreSQL.
 await client.query(`create role hooktrace_owner login createdb createrole password '${password}'`)
 await client.end()
 project.provide('cluster',{owner:`postgres://hooktrace_owner:${password}@127.0.0.1:${address.port}/`,web:`postgres://hooktrace_web:${web}@127.0.0.1:${address.port}/`,secret:web})
 return async()=>{await server.stop();await rm(dir,{recursive:true,force:true})}
}
declare module 'vitest'{export interface ProvidedContext{cluster:{owner:string,web:string,secret:string}}}
