import {afterAll,beforeAll,describe,expect,it} from 'vitest'
import {step} from '../src/platform/delivery.ts'
import {rollbackEmpty} from '../src/platform/migrations.ts'
import {service,type Json,type Service} from './support/service.ts'

const url='https://hooks.customer-site.com/path'
describe.each(['pglite','postgres'] as const)('workspace service on %s',kind=>{
let s:Service,owner:string,operator:string,viewer:string,stranger:string,w:string,source:Json,dest:Json
const respond=(code:number)=>step(s.db,s.box,{},async m=>{expect(m.body.toString()).toBe('private-data');return code})
const due=()=>s.db.sql("update ht_job set due=now() where state in ('queued','retry')")
const job=async(id:string)=>(await s.call(w+'/jobs/'+id,owner)).data
const send=async(id:string)=>{const r=await s.push(source,id);expect(r.status).toBe(202);return (await s.call(w+'/events/'+r.data.id,owner)).data.jobs[0].id as string}
beforeAll(async()=>{
 s=await service(kind)
 owner=await s.account('owner');operator=await s.account('operator');viewer=await s.account('viewer');stranger=await s.account('stranger')
 w=await s.workspace(owner)
 await s.call(w+'/member',owner,{login:'operator',role:'operator'});await s.call(w+'/member',owner,{login:'viewer',role:'viewer'})
 source=(await s.call(w+'/source',owner,{name:'Inbound'})).data
 dest=(await s.call(w+'/destination',owner,{source:source.id,url,tries:2})).data
 // Ownership checks have their own tests. This suite marks the destination as verified directly.
 await s.db.sql('update ht_dest set verified=true')
},90000)
afterAll(()=>s?.close())

it('separates workspaces and roles',async()=>{
 await s.call(w,'',undefined,401);await s.call(w,stranger,undefined,403);await s.call(w+'/events',stranger,undefined,403)
 await s.call(w+'/source',stranger,{name:'forged'},403);await s.call(w+'/source',operator,{name:'x'},403);await s.call(w+'/replay',viewer,{id:source.id},403)
 const mine=await s.workspace(stranger,'Other')
 // A record ID from another workspace is not found, even for an owner.
 await s.call(mine+'/rotate',stranger,{id:source.id},404);await s.call(mine+'/destination-delete',stranger,{id:dest.id},404)
 await s.call(mine+'/destination',stranger,{source:source.id,url},404)
 await s.call(w+'/constructor',owner,{},400)
})
it('rejects cross-site and wrong-host requests',async()=>{
 await s.call('/workspace',owner,{name:'x'},403,{origin:'https://evil.example'})
 await s.call('/workspace',owner,{name:'x'},403,{'X-HookTrace':''})
 await s.call('/workspace',owner,{name:'x'},403,{'content-type':'text/plain'})
})
it('never returns stored secrets and never stores them in clear text',async()=>{
 const text=JSON.stringify((await s.call(w,owner)).data)
 expect(text).not.toContain(source.secret);expect(text).not.toContain(dest.secret)
 const stored=JSON.stringify([await s.db.sql('select * from ht_source'),await s.db.sql('select * from ht_dest'),await s.db.sql('select * from ht_session'),await s.db.sql('select * from ht_account')])
 for(const v of [source.secret,dest.secret,'a long test passphrase',owner.split('=')[1]])expect(stored).not.toContain(v)
})
it('accepts one of many concurrent duplicates and reports conflicts',async()=>{
 const burst=await Promise.all(Array.from({length:10},()=>s.push(source,'batch')))
 expect(burst.filter(r=>r.status===202)).toHaveLength(1);expect(burst.filter(r=>r.status===200)).toHaveLength(9)
 expect((await s.push(source,'batch','different')).status).toBe(409)
 expect(JSON.stringify(await s.db.sql('select * from ht_event'))).not.toContain('private-data')
 await respond(200)
})
it('retries, dead-letters and lets the owner replay alone',async()=>{
 const id=await send('solo')
 await respond(429);expect((await job(id)).state).toBe('retry')
 expect(await respond(200)).toBe(false)
 await due();await respond(429);expect((await job(id)).state).toBe('dead')
 const open=(await s.call(w+'/incidents?state=open',owner)).data.items
 expect(open).toEqual([expect.objectContaining({job:id,kind:'dead'})])
 expect((await s.call(w+'/replay',owner,{id})).data.state).toBe('queued')
 await respond(204)
 const done=await job(id)
 expect(done.state).toBe('delivered');expect(done.requested).toBe(done.approved);expect(done.requested).not.toBeNull()
 expect(done.attempts.map((a:Json)=>a.code)).toEqual([429,429,204])
 const story=(await s.call(w+'/incidents/'+open[0].id,owner)).data
 expect(story.state).toBe('resolved')
 expect(story.timeline.map((e:Json)=>e.kind)).toEqual(expect.arrayContaining(['event received','incident opened','replay','attempt 3 delivered','incident resolved']))
})
it('sends operator replays to an owner and records both people',async()=>{
 const id=await send('asked')
 await respond(404);expect((await job(id)).state).toBe('dead')
 expect((await s.call(w+'/replay',operator,{id})).data.state).toBe('approval')
 expect(await respond(200)).toBe(false)
 await s.call(w+'/approve',operator,{id},403);await s.call(w+'/approve',owner,{id});await respond(200)
 const done=await job(id)
 expect(done.state).toBe('delivered');expect(done.requested).not.toBe(done.approved)
})
it('asks for confirmation before repeating an uncertain delivery',async()=>{
 const id=await send('loss')
 await s.db.sql("update ht_job set state='sending',attempt=1,due=now()-interval '2 minutes' where id=$1",id)
 expect(await respond(204)).toBe(false);expect((await job(id)).state).toBe('uncertain')
 expect((await s.call(w+'/replay',owner,{id},409)).data.code).toBe('may_repeat')
 await s.call(w+'/replay',owner,{id,acknowledge:true});await respond(200);expect((await job(id)).state).toBe('delivered')
})
it('cancels a waiting delivery and ends one that outlives its retry lifetime',async()=>{
 const cancelled=await send('cancel')
 await s.call(w+'/cancel',operator,{id:cancelled});expect(await respond(200)).toBe(false);expect((await job(cancelled)).state).toBe('cancelled')
 await s.call(w+'/cancel',operator,{id:cancelled},409)
 const old=await send('old')
 await s.db.sql("update ht_job set deadline=now()-interval '1 second' where id=$1",old)
 expect(await respond(200)).toBe(false);expect((await job(old)).state).toBe('dead')
})
it('erases a payload but keeps its delivery record',async()=>{
 const id=await send('erase'),event=(await job(id)).event
 await s.call(w+'/erase',owner,{id:event},409);await respond(200)
 expect((await s.call(w+'/events/'+event,owner)).data.payload).toEqual({encoding:'utf8',data:'private-data'})
 expect((await s.call(w+'/events/'+event,viewer)).data.payload).toBeNull()
 await s.call(w+'/erase',owner,{id:event})
 expect((await s.call(w+'/events/'+event,owner)).data).toMatchObject({retained:false,payload:null})
 await s.call(w+'/replay',owner,{id,acknowledge:true},409)
})
it('pages through every event once',async()=>{
 const seen:string[]=[]
 let next:string|null=''
 do{
  const r:Json=(await s.call(w+'/events?limit=3'+(next?'&before='+next:''),viewer)).data
  seen.push(...r.items.map((e:Json)=>e.id));next=r.next
 }while(next)
 expect(new Set(seen).size).toBe(seen.length);expect(seen).toHaveLength(Number((await s.db.sql('select count(*) as n from ht_event'))[0].n))
 await s.call(w+'/events?before=nonsense',viewer,undefined,400)
})
it('reports usage and metrics that match the records',async()=>{
 const metrics=(await s.call(w+'/metrics',viewer)).data,usage=(await s.call(w+'/usage',viewer)).data
 const [n]=await s.db.sql("select (select count(*) from ht_event)::int as events,(select count(*) from ht_attempt)::int as attempts,(select count(*) from ht_attempt where result='delivered')::int as delivered")
 expect(metrics).toMatchObject({events:n.events,attempts:n.attempts,delivered:n.delivered})
 expect(usage.today.events).toBe(n.events);expect(usage.today.bytes).toBe(n.events*12)
})
it('rotates with an optional overlap, suspends and revokes',async()=>{
 const own=(await s.call(w+'/source',owner,{name:'Rotating'})).data
 const kept=(await s.call(w+'/rotate',owner,{id:own.id,grace:true})).data
 expect((await s.push(own,'r1')).status).toBe(202);expect((await s.push(kept,'r2')).status).toBe(202)
 const last=(await s.call(w+'/rotate',owner,{id:own.id})).data
 expect((await s.push(kept,'r3')).status).toBe(401);expect((await s.push(last,'r4')).status).toBe(202)
 await s.call(w+'/source-edit',owner,{id:own.id,suspended:true});expect((await s.push(last,'r5')).status).toBe(401)
 await s.call(w+'/source-edit',owner,{id:own.id,suspended:false});expect((await s.push(last,'r5')).status).toBe(202)
 await s.call(w+'/revoke',owner,{id:own.id});expect((await s.push(last,'r6')).status).toBe(401)
 await s.call(w+'/source-delete',owner,{id:own.id})
 expect((await s.call(w,owner)).data.sources.map((x:Json)=>x.id)).toEqual([source.id])
})
it('enforces the daily workspace quota inside the transaction',async()=>{
 await s.db.sql('update ht_usage set events=1000')
 const before=await s.db.sql('select count(*)::int as n from ht_event')
 const r=await s.push(source,'over')
 expect([r.status,r.data.code]).toEqual([429,'workspace_quota']);expect(await s.db.sql('select count(*)::int as n from ht_event')).toEqual(before)
 await s.db.sql('update ht_usage set events=1')
})
it('deletes a workspace completely after its name is typed',async()=>{
 const space=w.split('/')[2]
 await s.call(w+'/delete',operator,{name:'One'},403);await s.call(w+'/delete',owner,{name:'one'},422)
 await expect(rollbackEmpty(s.db)).rejects.toThrow()
 await s.call(w+'/delete',owner,{name:'One'});await s.call(w,owner,undefined,403)
 const tables=await s.db.sql("select c.relname as name from pg_class c join pg_attribute t on t.attrelid=c.oid and t.attname='space' where c.relkind='r' and c.relname like 'ht_%'")
 for(const {name} of tables)expect(await s.db.sql(`select 1 from ${name} where space=$1`,space),name).toEqual([])
 expect((await s.push(source,'gone')).status).toBe(401)
})
it('ends the session at sign-out',async()=>{await s.call('/workspace/logout',stranger,{});await s.call('/workspace',stranger,undefined,401)})
})
