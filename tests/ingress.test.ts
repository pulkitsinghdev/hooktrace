import {afterEach,beforeEach,expect,it} from 'vitest'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {PGlite} from '@electric-sql/pglite'
import {platform} from '../src/platform/server.ts'
import {all,mac,migrate} from '../src/platform/store.ts'

let db:PGlite,server:Server,root:string,cookie:string,workspace:string,source:{id:string,secret:string}
const call=async(path:string,body:object)=>fetch(root+path,{method:'POST',body:JSON.stringify(body),
 headers:{cookie,origin:root,'X-HookTrace':'workspace','content-type':'application/json'}})
const push=async(id:string,secret=source.secret,age=0)=>{
 const time=String(Math.floor(Date.now()/1000)-age)
 return (await fetch(root+'/hooks/'+source.id,{method:'POST',body:'x',headers:{'ht-time':time,'ht-id':id,'ht-signature':mac(secret,time,id,Buffer.from('x'))}})).status
}
const forge=async(count:number)=>{
 const seen=new Set<number>()
 for(let i=0;i<count;i+=25)for(const s of await Promise.all(Array.from({length:Math.min(25,count-i)},(_,k)=>push('f'+(i+k),'wrong'))))seen.add(s)
 return [...seen]
}
const rejections=async()=>Number((await all(db,"select count(*) as n from ht_log where kind='signature rejected'"))[0].n)
beforeEach(async()=>{
 db=new PGlite();await migrate(db)
 server=createServer().listen(0,'127.0.0.1');await once(server,'listening')
 const address=server.address()
 if(!address||typeof address==='string')throw Error('No port')
 root='http://127.0.0.1:'+address.port;cookie=''
 server.on('request',platform(db,randomBytes(32),root,[]))
 const registered=await call('/account/register',{login:'own-er',password:randomBytes(12).toString('hex')})
 cookie=registered.headers.get('set-cookie')!.split(';')[0]
 workspace='/workspace/'+(await (await call('/workspace',{name:'One'})).json()).id
 source=await (await call(workspace+'/source',{name:'Inbound'})).json()
},120000)
afterEach(async()=>{server.close();await db.close()})

it('accepts signed events and owner actions while forged requests flood a source',async()=>{
 expect(await forge(625)).toEqual([401])
 expect(await push('real')).toBe(202)
 expect((await call(workspace+'/revoke',{id:source.id})).status).toBe(200)
},120000)
it('bounds rejection records for one source to one per hour',async()=>{
 await forge(50);await push('stale',source.secret,900)
 expect(await rejections()).toBe(1)
 await db.query("update ht_log set at=at-interval '61 minutes' where kind='signature rejected'")
 await forge(50)
 expect(await rejections()).toBe(2)
},120000)
it('caps retained rejection records without removing other history',async()=>{
 const space=workspace.split('/')[2]
 await db.query("insert into ht_log(space,kind,ref,at) select $1,'signature rejected','old',now()-interval '2 days' from generate_series(1,700)",[space])
 await forge(1)
 expect(await rejections()).toBe(500)
 expect((await all(db,"select ref from ht_log where kind='signature rejected' order by seq desc limit 1"))[0].ref).toBe(source.id)
 expect(await all(db,"select seq from ht_log where kind='workspace created'")).toHaveLength(1)
})
it('keeps the signed event quota separate from owner actions',async()=>{
 const seen:number[]=[]
 for(let i=0;i<91;i++)seen.push(await push('e'+i))
 expect(seen.filter(s=>s===202)).toHaveLength(90)
 expect(seen.at(-1)).toBe(429)
 expect((await call(workspace+'/revoke',{id:source.id})).status).toBe(200)
},120000)
