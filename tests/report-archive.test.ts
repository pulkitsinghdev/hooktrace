import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll,expect,it} from 'vitest'
import {archive} from '../src/report/archive.ts'
import {build,publish,verify} from '../src/report/engine.ts'

// A synthetic archive in the recorded format. The private archive is never read by tests.
const dir=mkdtempSync(join(tmpdir(),'hooktrace-archive-')),sha=(s:string)=>createHash('sha256').update(s).digest('hex'),at=(m:number)=>new Date(Date.UTC(2026,0,1,0,m)).toISOString().replace('Z','+00:00'),sums:string[]=[]
const put=(name:string,body:string)=>{writeFileSync(join(dir,name),body);sums.push(sha(body)+'  '+name)}
const turn=(a:number,b:number,receipt:string,prior:string|null)=>({start:at(a),finish:at(b),prior,receipt:sha(receipt),request:sha('q'),response:sha('r'),session:'sess_'+receipt}),jobs=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002']
mkdirSync(join(dir,'night'));mkdirSync(join(dir,'smoke'))
put('night/window.json',JSON.stringify({utc:at(0),interval_seconds:1800,minimum_seconds:3600}));put('night/finished.json',JSON.stringify({completed:at(40),elapsed_seconds:2400,jobs,repair_attempted:false}))
jobs.forEach((job,i)=>{
 const faulty=i===1,log='noise\n'+JSON.stringify({jobId:job,verdict:{diagnosis:{count:faulty?9:0,finding:faulty?'duplicate-credit':'no-fault-observed'},review:{count:faulty?9:0,decision:faulty?'recommend-idempotency':'no-change'}},repairAttempted:false},null,1)+'\n',b=i*30
 put(`night/cycle-0${i}.log`,log);put(`night/cycle-0${i}.json`,JSON.stringify({completed:at(b+6),fixture:faulty?'faulty':'healthy',job,log_sha256:sha(log),roles:{diagnosis:turn(b+1,b+3,'d'+i,null),remediation:turn(b+3,b+5,'m'+i,sha('d'+i))}}))
})
put('smoke/before-resume.json',JSON.stringify({at:at(-3),exit:-9,job:jobs[0],roles:{diagnosis:turn(-5,-4,'drill',null)}}));put('smoke/resumed.log','Local audit job '+jobs[0]+'\ndiagnosis reused committed receipt sess_drill\n')
writeFileSync(join(dir,'SHA256SUMS'),sums.join('\n')+'\n')
afterAll(()=>rmSync(dir,{recursive:true,force:true}))

it('reports an archived run from verified files with exact time accounting',()=>{
 const r=build(archive(dir))
 expect(r.metrics).toMatchObject({time:{elapsedMs:2400000,activeMs:480000,scheduledMs:1560000,waitingMs:0,idleMs:360000},counts:{executions:2,successful:2,attempts:4,recovered:0}})
 expect(r.record.source.kind).toBe('local-archive');expect(r.record.handovers).toHaveLength(2);expect(r.attention.proposed).toHaveLength(1);expect(r.attention.performed).toEqual([]);expect(verify(r).ok).toBe(true)
 const shared=JSON.stringify(publish(r));for(const x of ['sess_',jobs[0],sha('d0'),'2026-01'])expect(shared).not.toContain(x)
})
it('refuses an archive whose file was changed',()=>{
 writeFileSync(join(dir,'night/cycle-01.log'),'edited');expect(()=>archive(dir)).toThrow('does not match its manifest')
})
