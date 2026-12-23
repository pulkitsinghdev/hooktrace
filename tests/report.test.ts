import {createHash,randomBytes} from 'node:crypto'
import {expect,it} from 'vitest'
import {build,duration,fact,measure,publish,shareText,split,verify} from '../src/report/engine.ts'
import {markdown,page} from '../src/report/export.ts'
import {canonical,sha256} from '../src/report/sha256.ts'
import type {Record_,Span} from '../src/report/types.ts'

const at=(m:number)=>new Date(Date.UTC(2026,0,1,0,m)).toISOString(),span=(kind:Span['kind'],a:number,b:number):Span=>({kind,start:at(a),end:at(b),fact:'attempt:j:1'})
const attempt=(n:number,m:number,result:string|null,code:number|null)=>fact({id:'attempt:j:'+n,type:'attempt',at:at(m),end:result?at(m+1):undefined,subject:'j',label:'Attempt '+n,detail:{result,code},proof:code?'receipt recorded':undefined})
const base=():Record_=>({source:{kind:'cloud-workspace',label:'Hosted workspace'},window:{from:at(0),to:at(60)},noun:{one:'delivery',many:'deliveries'},gaps:[],notes:[],handovers:[],performed:[],proposed:[],recoveries:[],
 facts:[fact({id:'event:e',type:'event',at:at(1),label:'Event accepted',detail:{},proof:'digest matched'}),attempt(1,2,'retry',429),attempt(2,10,'delivered',200)],spans:[span('active',2,3),span('scheduled',3,10),span('active',10,11)],executions:[{id:'j',outcome:'successful',recovered:true,facts:['attempt:j:1','attempt:j:2']}]})

it('hashes like the platform library for every padding length',()=>{
 for(let n=0;n<140;n++){const s='é'.repeat(n%7)+randomBytes(n).toString('hex').slice(0,n);expect(sha256(s)).toBe(createHash('sha256').update(s).digest('hex'))}
 expect(canonical({b:1,a:[{d:undefined,c:null}]})).toBe('{"a":[{"c":null}],"b":1}')
})
it('splits a window into parts that always add up',()=>{
 const w={from:at(0),to:at(60)}
 expect(split(w,[])).toEqual({active:0,scheduled:0,waiting:0,idle:3600000})
 // Overlaps count once, work wins, and anything outside the window is ignored.
 expect(split(w,[span('active',10,20),span('active',15,25),span('scheduled',20,40),span('waiting',30,50),span('active',55,90),span('waiting',-20,5)])).toEqual({active:20*60000,scheduled:15*60000,waiting:15*60000,idle:10*60000})
 const {time:m}=measure(base());expect(m.activeMs+m.scheduledMs+m.waitingMs+m.idleMs).toBe(m.elapsedMs)
})
it('formats durations',()=>{expect([0,999,1000,61000,3600000,21835803].map(duration)).toEqual(['0 ms','999 ms','1 s','1 min 1 s','1 h','6 h 3 min'])})
it('marks only fully proven claims as verified',()=>{
 const trust=(r:Record_)=>Object.fromEntries(build(r).ledger.map(c=>[c.id,c.trust])),r=base()
 expect(trust(r)).toMatchObject({received:'VERIFIED',successful:'VERIFIED',recovered:'VERIFIED','time-active':'DERIVED'})
 r.facts[0]=fact({id:'event:e',type:'event',at:at(1),label:'Event accepted',detail:{}});expect(trust(r).received).toBe('DERIVED')
 r.executions[0]={id:'j',outcome:'uncertain',recovered:false,facts:['attempt:j:1']};expect(trust(r).uncertain).toBe('UNCERTAIN')
 r.facts.push(fact({id:'task:t',type:'task',at:at(20),end:at(21),label:'Diagnosis task',detail:{cause:'receiver-rejected',agrees:true}}));expect(trust(r)['task-task:t']).toBe('UNVERIFIED')
 expect(build(r).briefing.map(b=>b.text).join()).not.toContain('receiver-rejected')
 r.gaps.push('Missing hour');expect(build(r).ledger.find(c=>c.id==='received')?.confidence).toBe('medium')
})
it('links every claim, panel and spoken line to its source',()=>{
 const r=build(base()),facts=new Set(r.record.facts.map(f=>f.id)),claims=new Set(r.ledger.map(c=>c.id))
 for(const c of r.ledger)for(const f of c.facts)expect(facts.has(f)).toBe(true)
 for(const p of r.comic){expect(claims.has(p.claim)).toBe(true);for(const f of p.facts)expect(facts.has(f)).toBe(true)}
 for(const b of [...r.briefing.flatMap(b=>b.claims),...r.summary.sentences.map(s=>s.claim)])expect(claims.has(b)).toBe(true)
 expect(r.comic.map(p=>p.scene)).toEqual(['arrivals','retry','delivery','recovery','shift-end'])
})
it('builds the same report from the same records in any order',()=>{
 const a=base(),b=base();b.facts.reverse();b.spans.reverse()
 expect(build(a).comic).toEqual(build(b).comic);expect(build(a).metrics).toEqual(build(b).metrics);expect(canonical(build(a))).toBe(canonical(build(base())))
})
it('detects an edited number, record, panel or manifest',()=>{
 const fresh=()=>JSON.parse(JSON.stringify(build(base())))
 expect(verify(fresh())).toMatchObject({ok:true,facts:3})
 const edits:((r:ReturnType<typeof fresh>)=>void)[]=[r=>{r.metrics.counts.successful=9},r=>{r.record.facts[1].detail.code=200},r=>{r.comic[0].caption='x'},r=>{r.manifest.sections.ledger='0'},r=>{r.manifest.report='0'},r=>{delete r.record}]
 for(const edit of edits){const r=fresh();edit(r);expect(verify(r).ok).toBe(false)}
})
it('draws a quiet night without inventing events',()=>{
 const r=build({...base(),facts:[],spans:[],executions:[]});expect(r.comic.map(p=>p.scene)).toEqual(['quiet','shift-end']);expect(r.summary.headline).toBe('Nothing ran in this window.')
})
it('escapes hostile text in exports and keeps private values out of the public package',()=>{
 const r=base(),evil='<img src=x onerror=alert(1)>[a](javascript:x)'
 r.notes.push(evil);r.gaps.push('private-gap');r.source.label='Private Customer';r.proposed.push({id:'i',severity:'high',title:'private-title '+evil,why:'private-why',step:'private-step',facts:[]});r.performed.push({at:at(5),by:'private-person',title:'x',facts:[]})
 r.recoveries.push({id:'recovery:private',subject:'private-job',outcome:'successful',steps:[{at:at(1),text:'private-step',fact:'attempt:j:1'}]})
 const full=build(r),html=page(full)
 expect(html).not.toContain('<img');expect(html).not.toContain('<script');expect(html).toContain("default-src 'none'");expect(markdown(full)).not.toContain('[a](')
 const shared=publish(full),text=JSON.stringify(shared)+shareText(shared)
 for(const secret of ['rivate','event:e','attempt:j','2026-01-01',full.manifest.report,...r.facts.map(f=>f.digest)])expect(text).not.toContain(secret)
 const {digest,...body}=shared;expect(digest).toBe(createHash('sha256').update(canonical(body)).digest('hex'));expect(shared.completeness).toBe('has gaps')
})
it('says that something waited for a person even when other work overlapped the wait',()=>{
 const r=base();r.spans=[span('scheduled',10,40),span('waiting',20,30)]
 const b=build(r),claim=b.ledger.find(c=>c.id==='time-waiting')!
 expect(b.metrics.time).toMatchObject({waitingMs:0,unresolvedMs:600000});expect(claim.statement).toBe('Something waited for a person for 10 min, 10 min of it alongside other activity.')
 r.spans=[span('waiting',20,30)];expect(build(r).ledger.find(c=>c.id==='time-waiting')!.statement).toBe('Something waited for a person for 10 min.')
 r.spans=[];expect(build(r).ledger.find(c=>c.id==='time-waiting')!.statement).toBe('Nothing waited for a person.')
})
