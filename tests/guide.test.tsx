// @vitest-environment node
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {receiver,sender,topics} from '../web/guide.tsx'
import {service,type Service} from './support/service.ts'

const run=promisify(execFile)
let s:Service
beforeAll(async()=>{s=await service('pglite')},60000)
afterAll(()=>s?.close())
it('publishes a sender example that a real source accepts, once',async()=>{
 const owner=await s.account('owner'),w=await s.workspace(owner),source=(await s.call(w+'/source',owner,{name:'Guide'})).data
 const send=async(secret:string)=>(await run(process.execPath,['--input-type=module','-e',sender],{env:{...process.env,HOOKTRACE_ENDPOINT:s.root+'/hooks/'+source.id,HOOKTRACE_SECRET:secret}})).stdout
 expect(await send(source.secret)).toMatch(/^202 /);expect(await send(source.secret)).toMatch(/^200 /);expect(await send('wrong')).toMatch(/^401 /)
})
it('publishes a receiver example that is valid and compares signatures safely',async()=>{
 expect(receiver).toContain('timingSafeEqual');await run(process.execPath,['--input-type=module','--check','-e',receiver]).catch(async()=>{const {writeFile,mkdtemp}=await import('node:fs/promises'),d=await mkdtemp('/tmp/ht-guide-');await writeFile(d+'/r.mjs',receiver);await run(process.execPath,['--check',d+'/r.mjs'])})
 expect(topics.length).toBeGreaterThan(10)
})
