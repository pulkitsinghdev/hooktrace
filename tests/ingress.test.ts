import {afterAll,beforeAll,beforeEach,expect,it} from 'vitest'
import {randomUUID} from 'node:crypto'
import {service,type Json,type Service} from './support/service.ts'

let s:Service,cookie:string,w:string,source:Json,n=0
const forge=async(count:number,ip='10.0.0.'+n)=>{
 const seen=new Set<number>()
 for(let i=0;i<count;i+=25)for(const r of await Promise.all(Array.from({length:Math.min(25,count-i)},(_,k)=>s.push(source,'f'+(i+k),'x',{secret:'wrong',headers:{'x-test-ip':ip}}))))seen.add(r.status)
 return [...seen]
}
const rejections=async()=>Number((await s.db.sql("select count(*) as n from ht_log where kind='signature rejected' and space=$1",w.split('/')[2]))[0].n)
beforeAll(async()=>{s=await service('pglite')},60000)
// Each test gets its own workspace and client address on the shared server.
beforeEach(async()=>{
 cookie=await s.account('own-er-'+n++);w=await s.workspace(cookie);source=(await s.call(w+'/source',cookie,{name:'Inbound'})).data
})
afterAll(()=>s?.close())

it('accepts signed events and owner actions while forged requests flood a source',async()=>{
 expect(await forge(625)).toEqual([401])
 expect((await s.push(source,'real')).status).toBe(202)
 await s.call(w+'/revoke',cookie,{id:source.id})
},60000)
it('stops one flooding address without affecting others',async()=>{
 expect(await forge(1050)).toContain(429)
 expect((await s.push(source,'real',undefined,{headers:{'x-test-ip':'10.9.0.2'}})).status).toBe(202)
},60000)
it('bounds rejection records for one source to one per hour',async()=>{
 await forge(50);await s.push(source,'stale','x',{time:String(Math.floor(Date.now()/1000)-900)})
 expect(await rejections()).toBe(1)
 await s.db.sql("update ht_log set at=at-interval '61 minutes' where kind='signature rejected'")
 await forge(50);expect(await rejections()).toBe(2)
},60000)
it('caps retained rejection records without removing other history',async()=>{
 await s.db.sql("insert into ht_log(space,kind,ref,at) select $1,'signature rejected','old',now()-interval '2 days' from generate_series(1,700)",w.split('/')[2])
 await forge(1);expect(await rejections()).toBe(500)
 expect((await s.db.sql("select ref from ht_log where kind='signature rejected' and space=$1 order by seq desc limit 1",w.split('/')[2]))[0].ref).toBe(source.id)
 expect(await s.db.sql("select seq from ht_log where kind='workspace created' and space=$1",w.split('/')[2])).toHaveLength(1)
})
it('keeps the signed event quota separate from owner actions',async()=>{
 const seen:number[]=[]
 for(let i=0;i<91;i++)seen.push((await s.push(source,'e'+i)).status)
 expect(seen.filter(x=>x===202)).toHaveLength(90);expect(seen.at(-1)).toBe(429)
 await s.call(w+'/revoke',cookie,{id:source.id})
},60000)
it('validates size, type, envelope and age before storing anything',async()=>{
 const status=async(...a:Parameters<Service['push']>)=>(await s.push(...a)).status
 expect(await status(source,'large','a'.repeat(65537))).toBe(413)
 expect(await status(source,'type','x',{headers:{'content-type':'multipart/form-data; boundary=x'}})).toBe(415)
 expect(await status(source,'bad id!','x')).toBe(400);expect(await status(source,'t','x',{time:'soon'})).toBe(400);expect(await status(source,'empty','')).toBe(400)
 for(const age of [-900,900])expect(await status(source,'old','x',{time:String(Math.floor(Date.now()/1000)+age)})).toBe(401)
 expect(await status({id:randomUUID(),secret:'x'},'unknown')).toBe(401)
 expect(await s.db.sql('select 1 from ht_event where space=$1',w.split('/')[2])).toEqual([])
})
it('answers liveness without the database and names no internals in errors',async()=>{
 expect((await fetch(s.root+'/health')).status).toBe(200)
 const r=await fetch(s.root+'/nothing-here')
 expect(r.status).toBe(404);expect(await r.json()).toEqual({error:'Not found',code:'not_found'})
 expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
})
