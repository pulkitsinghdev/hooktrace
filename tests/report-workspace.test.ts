import {afterAll,beforeAll,describe,expect,it} from 'vitest'
import {step} from '../src/platform/delivery.ts'
import {verify} from '../src/report/engine.ts'
import {collect} from '../src/report/workspace.ts'
import {service,type Json,type Service} from './support/service.ts'

describe.each(['pglite','postgres'] as const)('workspace report on %s',kind=>{
let s:Service,owner:string,w:string,source:Json,r:Json,until:string
const send=(code:number)=>step(s.db,s.box,{},async()=>code),due=()=>s.db.sql("update ht_job set due=now() where state='retry'")
beforeAll(async()=>{
 s=await service(kind);owner=await s.account('owner-name');w=await s.workspace(owner,'Secret project');source=(await s.call(w+'/source',owner,{name:'Secret source'})).data
 await s.call(w+'/destination',owner,{source:source.id,url:'https://hooks.customer-site.com/private-path',tries:2});await s.db.sql('update ht_dest set verified=true')
 await s.push(source,'external-one','secret-payload');await send(200)
 await s.push(source,'external-one','secret-payload');await s.push(source,'bad','x',{secret:'wrong'})
 await s.push(source,'external-two','payload-two');await send(429);await due();await send(200)
 await s.push(source,'external-three','payload-three');await send(503)
 await s.push(source,'external-four','payload-four');await send(404)
 const dead=(await s.call(w+'/jobs?state=dead',owner)).data.items[0].id;await s.call(w+'/replay',owner,{id:dead});await send(200)
 r=(await s.call(w+'/report',owner)).data;until='?from='+r.record.window.from+'&to='+r.record.window.to
},60000)
afterAll(()=>s?.close())
it('reports what the records show',()=>{
 expect(r.metrics.counts).toMatchObject({executions:4,successful:3,failed:0,uncertain:1,recovered:2,received:4,duplicates:1,refused:1,attempts:6})
 const m=r.metrics.time;expect(m.activeMs+m.scheduledMs+m.waitingMs+m.idleMs).toBe(m.elapsedMs)
 expect(r.record.source).toEqual({kind:'local-workspace',label:'Local workspace'});expect(r.ledger.find((c:Json)=>c.id==='received').trust).toBe('VERIFIED')
 expect(r.attention.proposed).toEqual([expect.objectContaining({severity:'high'})]);expect(r.attention.performed.map((p:Json)=>p.title)).toContain('Requested a replay')
 expect(r.record.recoveries).toHaveLength(2);expect(verify(r)).toMatchObject({ok:true,problems:[]})
})
it('reads payloads only up to the recheck limit',async()=>{
 const space=w.split('/')[2],now=new Date(),from=new Date(now.getTime()-3600000)
 let bodies=0
 const report=await s.db.tx({space},t=>collect({query:async(sql,values)=>{const x=await t.query(sql,values);bodies+=x.rows.filter(row=>row.body).length;return x}},s.box,space,{from,to:now},'local-workspace',20))
 // Payloads here are 11 to 14 bytes, so only the first fits into 20.
 expect(bodies).toBe(1);expect(report.facts.filter(f=>f.type==='event'&&f.proof)).toHaveLength(1)
 expect(report.gaps.join(' ')).toContain('3 payload digests were not rechecked')
})
it('gives the same report for the same window later',async()=>{
 await s.push(source,'after','later');await send(200)
 expect((await s.call(w+'/report'+until,owner)).data.manifest.report).toBe(r.manifest.report)
})
it('serves each part with its source label and window',async()=>{
 for(const part of ['summary','metrics','timeline','handovers','evidence','ledger','comic','replay','attention','briefing','verification','manifest','public']){
  const x=(await s.call(w+'/report/'+part+until,owner)).data;expect(x).toMatchObject({version:1,source:r.record.source,window:r.record.window});expect(x[part],part).toBeDefined()
 }
 await s.call(w+'/report/unknown',owner,undefined,400);await s.call(w+'/report?from=2020-01-01T00:00:00Z',owner,undefined,422);await s.call(w+'/report',await s.account('stranger'),undefined,403)
})
it('keeps names, addresses, payloads and secrets out of every export, and IDs out of the public one',async()=>{
 const text=async(f:string)=>(await fetch(s.root+w+'/export/'+f+until,{headers:{cookie:owner}})).text()
 for(const f of ['json','markdown','html','public']){
  const body=await text(f);expect(body.length).toBeGreaterThan(200)
  for(const secret of ['secret-payload','payload-two','private-path','customer-site','Secret source','Secret project','owner-name','external-one',source.secret])expect(body,f).not.toContain(secret)
 }
 const shared=await text('public');for(const f of r.record.facts){expect(shared.includes(f.digest)).toBe(false);if(f.subject)expect(shared.includes(f.subject)).toBe(false)}
 expect(JSON.parse(shared).shareText).toContain('3 successes of 4')
},30000)
it('notices a payload changed after receipt',async()=>{
 const [e]=await s.db.sql("select space,id from ht_event where external='external-one'")
 await s.db.sql('update ht_event set body=$2 where id=$1',e.id,s.box.seal(e.space+':event:'+e.id,Buffer.from('tampered')))
 const x=(await s.call(w+'/report'+until,owner)).data;expect(x.record.gaps[0]).toContain('no longer match');expect(x.ledger.find((c:Json)=>c.id==='received').trust).toBe('DERIVED')
})
})
