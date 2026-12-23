import {execFile} from 'node:child_process'
import {createHash,createHmac,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {chmodSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {delimiter,join} from 'node:path'
import {afterAll,expect,it} from 'vitest'
import {executable} from '../src/executable.ts'
import {childEnv,loader,project} from './support/child.ts'

// The real commands in a temporary folder. None of these calls can reach a model or the public internet.
const dir=mkdtempSync(join(tmpdir(),'hooktrace-commands-'))
for(const name of ['src','sample','fixtures','scripts','web','tsconfig.json'])symlinkSync(join(project,name),join(dir,name))
// Only tsx is linked, because the checks of a finished job would start this test suite again.
mkdirSync(join(dir,'node_modules'));symlinkSync(join(project,'node_modules/tsx'),join(dir,'node_modules/tsx'))
writeFileSync(join(dir,'package.json'),readFileSync(join(project,'package.json')))
afterAll(()=>rmSync(dir,{recursive:true,force:true}))
const run=(file:string,args:string[]=[],input='',extra:Record<string,string>={})=>new Promise<{code:number|null,signal:string|null,out:string}>(done=>{
 const p=execFile(process.execPath,[...loader,join(project,file),...args],{cwd:dir,env:childEnv(dir,extra),timeout:60000},(e,out,err)=>done({code:p.exitCode,signal:p.signalCode,out:out+err}));p.stdin!.end(input)
})
it('sends one signed event and reports the answer',async()=>{
 const secret='ab'.repeat(32),source=randomUUID(),seen:{url?:string,valid:boolean}[]=[];let status=202
 const server=createServer((req,res)=>{let body='';req.on('data',d=>{body+=d}).on('end',()=>{
  const wanted=createHmac('sha256',secret).update(req.headers['ht-time']+'.'+req.headers['ht-id']+'.'+body).digest('hex');seen.push({url:req.url,valid:req.headers['ht-signature']===wanted&&JSON.parse(body).id==='evt_1'});res.writeHead(status).end()})}).listen(0,'127.0.0.1')
 await once(server,'listening');const target='http://127.0.0.1:'+(server.address() as {port:number}).port+'/hooks/'+source
 try{
  expect(await run('scripts/send-event.mjs',[target,'evt_1'],secret+'\n')).toMatchObject({code:0,out:'202\n'});expect(seen).toEqual([{url:'/hooks/'+source,valid:true}])
  status=401;expect((await run('scripts/send-event.mjs',[target,'evt_1'],secret)).code).toBe(1)
  const refused=await Promise.all([[],[target,'not allowed!'],['http://example.com/hooks/'+source,'evt_1'],['https://example.com/other','evt_1']].map(args=>run('scripts/send-event.mjs',args,secret)));for(const r of refused)expect(r.out).toContain('Expected a source UUID')
  const wrong=await run('scripts/send-event.mjs',[source,'evt_1'],'short');expect(wrong.code).toBe(1);expect(wrong.out).toContain('standard input');expect(seen.length).toBe(2)
 }finally{server.close()}
},60000)
it('stops an unapproved or altered diagnosis before any model can start',async()=>{
 const sha=(s:string)=>createHash('sha256').update(s).digest('hex'),task={version:1,id:randomUUID(),state:'approved',prompt:'Explain the failure',digest:sha('Explain the failure')}
 const attempt=async(value:object)=>{writeFileSync(join(dir,'task.json'),JSON.stringify(value));return run('src/platform/agent.ts',['task.json','receipt.json'])}
 expect((await run('src/platform/agent.ts')).out).toContain('Usage: npm run agent')
 expect(await attempt({...task,state:'proposed'})).toMatchObject({code:1,out:expect.stringContaining('Invalid or unapproved task file')})
 expect(await attempt({...task,prompt:'Do something else'})).toMatchObject({code:1,out:expect.stringContaining('does not match its digest')})
},60000)
it('refuses incomplete local audit and model store commands without starting a model',async()=>{
 const [invalid,...extra]=await Promise.all([[],['preflight','healthy'],['audit','healthy',randomUUID()]].map(args=>run('src/local-audit.ts',args)))
 expect(invalid).toMatchObject({code:1,out:expect.stringContaining('Invalid local audit configuration')});for(const r of extra)expect(r).toMatchObject({code:1,out:expect.stringContaining('Usage: preflight')})
 const [usage,empty]=await Promise.all([run('src/local-store-check.ts'),run('src/local-store-check.ts',[dir])]);expect(usage.out).toContain('Usage: npm run local:verify-store');expect(empty.code).toBe(1);expect(empty.out).not.toContain('"inference"')
},60000)
it('records a hard stop, and never opens the locked live path',async()=>{
 // The recovery command, a separate step of the checks, resumes such a job and repeats the measurements.
 const id=randomUUID(),stopped=await run('src/job.ts',['drill',id]);expect(stopped.signal).toBe('SIGKILL')
 const events=readFileSync(join(dir,'runs',id,'audit.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l) as {event:string,detail:string});expect(events.some(e=>e.event==='interrupt')).toBe(true)
 expect(events.filter(e=>e.event==='completed').map(e=>e.detail)).toEqual(['map','contract']);expect(events.some(e=>e.event==='completed'&&e.detail==='scenarios')).toBe(false)
 const [audit,repair,review,unknown]=await Promise.all([['audit'],['repair'],['review',id],['resume',randomUUID()]].map(args=>run('src/job.ts',args)))
 for(const r of [audit,repair])expect(r).toMatchObject({code:1,out:expect.stringContaining('Live dispatch locked')})
 expect(review.code).toBe(1);expect(review.out).toContain('Stopped. Inspect');expect(unknown.code).toBe(1);expect((await run('src/night.ts')).out).toContain('Start from a clean checkout')
},60000)
it('checks the computer before a build, and reads only archives in the evidence folder',async()=>{
 const ready=await run('scripts/preflight.mjs');expect(ready.code,ready.out).toBe(0);expect(ready.out).toContain('git version')
 for(const r of await Promise.all([[],['../outside'],[dir]].map(args=>run('scripts/showcase.mjs',args))))expect(r.out).toContain('Pass the name of an archive in runs/local-evidence')
})
it.skipIf(process.platform==='win32')('uses programs only from absolute folders that other users cannot change',()=>{
 const safe=join(dir,'safe'),shared=join(dir,'shared');for(const d of [safe,shared]){mkdirSync(d);writeFileSync(join(d,'tool'),'',{mode:0o755})}
 chmodSync(shared,0o777)
 expect(executable('tool',['relative','',shared,safe].join(delimiter))).toBe(join(safe,'tool'))
 for(const path of [shared,'relative',dir,''])expect(()=>executable('tool',path)).toThrow('Install tool')
 writeFileSync(join(dir,'plain'),'',{mode:0o644});expect(()=>executable('plain',dir)).toThrow('Install plain');expect(()=>executable('../tool',safe)).toThrow('Unexpected program name')
 expect(()=>executable('tool',safe,'win32')).toThrow('Install tool');writeFileSync(join(safe,'tool.exe'),'',{mode:0o755});expect(executable('tool',safe,'win32')).toBe(join(safe,'tool.exe'))
})
