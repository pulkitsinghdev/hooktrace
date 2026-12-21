import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {history,read} from './store.ts'
const id=randomUUID()
function run(mode:string){
 return spawnSync(process.execPath,['--import','tsx','src/job.ts',mode,id],{stdio:'inherit',timeout:240000})
}
const first=run('drill')
assert(!first.error&&(first.signal==='SIGKILL'||process.platform==='win32'&&first.status!==0))
assert(read(id,'checkpoint')&&read(id,'contract')&&!read(id,'scenarios'))
assert(history(id).some(x=>x.event==='interrupt'))
assert.equal(run('resume').status,0)
const events=history(id)
for(const role of ['map','contract','worker','verify','report']){
 assert.equal(events.filter(x=>x.event==='started'&&x.detail===role).length,1)
}
assert(events.some(x=>x.event==='resume'&&x.detail.includes('scenarios')))
assert(read(id,'report'))
console.log('Recovered',id,'without repeating completed work')
