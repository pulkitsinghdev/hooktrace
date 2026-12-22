import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync, mkdtempSync, readFileSync, existsSync, readdirSync, appendFileSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

const root=mkdtempSync(join(tmpdir(),'hooktrace-drill-'))
mkdirSync('runs/local-evidence',{recursive:true})
const log='runs/local-evidence/process-drill-'+randomUUID()+'.jsonl'
console.log(log)
function record(event,detail={}){
 const line=JSON.stringify({at:new Date().toISOString(),event,...detail})
 appendFileSync(log,line+'\n',{flush:true})
 console.log(line)
}
function launch(args){
 const child=spawn(process.execPath,['--import','tsx','src/job.ts',...args],{windowsHide:true,
   stdio:['ignore','pipe','inherit'],env:{...process.env,TEMP:root,TMP:root,TMPDIR:root}})
 const ended=once(child,'exit')
 return {child,ended}
}
const first=launch(['demo'])
let output=''
first.child.stdout.on('data',part=>{output+=part})
const until=Date.now()+150000
let id
let seen=false
while(Date.now()<until&&first.child.exitCode===null){
 id=output.match(/Run ([a-f0-9-]{36})/)?.[1]
 if(id&&readdirSync(root).some(dir=>{
   const db=join(root,dir,'ledger.sqlite')
   return dir.startsWith('hooktrace-')&&existsSync(db)&&statSync(db,{throwIfNoEntry:false})?.size>0
 })){
   seen=true
   break
 }
 await wait(25)
}
if(!seen){record('no active ledger observed');throw Error('No active ledger to interrupt')}
const path=name=>join('runs',id,name+'.json')
const read=name=>JSON.parse(readFileSync(path(name),'utf8'))
const hash=name=>createHash('sha256').update(readFileSync(path(name))).digest('hex')
const retained=['map','contract']
const before=retained.map(hash)
assert(existsSync(path('scenarios-started'))&&!existsSync(path('scenarios')))
assert.deepEqual(read('checkpoint').nextNodeIds,['scenarios'])
record('active SQLite ledger and pending scenarios observed',{id,pid:first.child.pid,previous:before,mode:read('meta').mode})
assert(first.child.kill('SIGKILL'))
const [code,signal]=await first.ended
record('first process exited',{id,code,signal})
assert(signal==='SIGKILL'||process.platform==='win32'&&code!==0)
assert(!existsSync(path('scenarios'))&&!existsSync(path('worker-started')))
const second=launch(['resume',id])
second.child.stdout.resume()
record('new process started from checkpoint',{id,pid:second.child.pid,next:read('checkpoint').nextNodeIds})
const [exit]=await second.ended
record('resumed process exited',{id,exit})
assert.equal(exit,0)
const events=readFileSync(join('runs',id,'audit.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
const starts=Object.fromEntries(['map','contract','scenarios','plan','worker','verify','report'].map(role=>[role,events.filter(e=>e.event==='started'&&e.detail===role).length]))
assert.deepEqual(starts,{map:1,contract:1,scenarios:2,plan:1,worker:1,verify:1,report:1})
assert.deepEqual(retained.map(hash),before)
assert.equal(read('checkpoint').phase,'finished')
assert.equal(read('report').decision,'reference only')
assert.equal(read('report').recoveries,1)
assert(read('verify').after.every(row=>row.pass))
record('recovery assertions passed',{id,starts,retained:retained.map(hash),decision:read('report').decision})
