import {execFileSync,spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {afterAll,expect,it} from 'vitest'
import {project} from './support/child.ts'

// The script runs from a copy, so its runs/ folder is a temporary one.
const dir=mkdtempSync(join(tmpdir(),'hooktrace-night-log-')),archive=join(dir,'runs/local-evidence/night')
const script=join(dir,'scripts/night-log.py'),sha=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex')
afterAll(()=>rmSync(dir,{recursive:true,force:true}))
const sums:string[]=[]
const put=(name:string,text:string)=>{const path=join(archive,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text);sums.push(sha(text)+'  '+name)}
const at='2026-12-23T01:00:00Z',turn=(session:string,prior:string|null)=>({start:at,finish:at,receipt:session.repeat(64),prior,session})
const jobs=Array.from({length:13},()=>randomUUID()),job=randomUUID()
put('night/start.json',JSON.stringify({started:at,revision:'a'.repeat(40)}))
put('night/window.json',JSON.stringify({utc:at}))
put('night/finished.json',JSON.stringify({revision:'a'.repeat(40),completed:at,jobs,elapsed_seconds:60,submission_eligibility_verified:false}))
jobs.forEach((id,i)=>{
 const name='night/cycle-'+String(i).padStart(2,'0'),log=JSON.stringify({verdict:{diagnosis:{finding:'f',count:0},review:{decision:'d'}}},null,1)+'\n'
 put(name+'.log',log);put(name+'.json',JSON.stringify({job:id,completed:at,fixture:'healthy',log_sha256:sha(log),roles:{diagnosis:turn('b',null),remediation:turn('c','b'.repeat(64))}}))
})
put('smoke/before-resume.json',JSON.stringify({job,at,exit:-9,roles:{diagnosis:turn('d',null)}}))
put('smoke/smoke-proof.json',JSON.stringify({recovered:job,completed:at}))
put('smoke/resumed.log','diagnosis reused committed receipt d\n')
writeFileSync(join(archive,'SHA256SUMS'),sums.join('\n')+'\n')
mkdirSync(join(dir,'scripts'));copyFileSync(join(project,'scripts/night-log.py'),script)
const run=(from:string,out:string)=>spawnSync('python3',[script,from,out],{cwd:dir,encoding:'utf8'})

it.skipIf(process.platform==='win32')('builds the run log only from and into the runs folder',()=>{
 execFileSync('python3',[script,'runs/local-evidence/night','runs/night-shift.log'],{cwd:dir})
 const log=readFileSync(join(dir,'runs/night-shift.log'))
 expect(JSON.parse(readFileSync(join(dir,'runs/night-shift.manifest.json'),'utf8'))).toMatchObject({sha256:sha(log),cycles:13,agentSessions:26})
 symlinkSync(dir,join(dir,'runs/out'))
 for(const [from,out] of [['.','runs/x.log'],['runs/../scripts','runs/x.log'],['runs/local-evidence/night','x.log'],['runs/local-evidence/night','runs/out/x.log']])
  expect(run(from!,out!).stderr).toContain('Path must be inside')
 writeFileSync(join(dir,'secret'),'x');writeFileSync(join(archive,'SHA256SUMS'),sha('x')+'  ../../../secret\n')
 expect(run(archive,'runs/x.log').stderr).toContain('Path must be inside')
 expect(existsSync(join(dir,'x.log'))||existsSync(join(dir,'runs/x.log'))).toBe(false)
})
