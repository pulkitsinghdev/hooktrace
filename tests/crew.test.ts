import {describe,expect,it,onTestFinished,vi} from 'vitest'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {crew,project,type Deps} from '../src/crew.ts'
import {git} from '../src/worker.ts'

const url='https://github.com/example/hooktrace/pull/9'
function fixture(options:{stale?:boolean,choice?:string,extra?:string,check?:number,decision?:string,pending?:boolean}={}){
 const repo=mkdtempSync(join(tmpdir(),'hooktrace-crew-test-'))
 onTestFinished(()=>rmSync(repo,{recursive:true,force:true}))
 mkdirSync(join(repo,'src'))
 mkdirSync(join(repo,'node_modules'))
 writeFileSync(join(repo,'.gitignore'),'node_modules/\nruns/\n')
 writeFileSync(join(repo,'src','a.ts'),'var a=1\n')
 git(['init','-q'],repo)
 git(['add','-A'],repo)
 git(['-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false','commit','-qm','base'],repo)
 const base=git(['rev-parse','HEAD'],repo)
 const id=randomUUID()
 let clock=0
 const prompts:string[]=[]
 const tirion=vi.fn<Deps['tirion']>((args,{cwd})=>{
   const prompt=args[1]
   prompts.push(prompt)
   let answer:unknown='done'
   if(args.includes('workspace')){
     writeFileSync(join(cwd,'src','a.ts'),'const a=1\n')
     if(options.extra)writeFileSync(join(cwd,options.extra),'x\n')
   }else answer=prompt.startsWith('Choose')?{file:options.choice??'src/a.ts',rule:'ts:S1',reason:'scout-only-reason'}:
     {decision:options.decision??'accept',reason:'looks right'}
   return {status:0,stdout:JSON.stringify({session_id:'sess_test',outcome:{status:'completed'},final_text:JSON.stringify(answer),
     usage:{turn:{provider_request_attempts:1}}})}
 })
 const publish=vi.fn<Deps['publish']>(()=>url)
 const sonar:Deps['sonar']=async path=>{
   if(path.startsWith('project_analyses'))return {analyses:[{key:'A1',revision:options.stale?'0'.repeat(40):base}]}
   if(path.startsWith('qualitygates'))return {projectStatus:{status:'OK',conditions:[]}}
   if(path.startsWith('issues'))return {paging:{total:1},issues:[{key:'I1',rule:'ts:S1',severity:'MAJOR',type:'CODE_SMELL',
     component:project+':src/a.ts',line:1,message:'Use const'}]}
   const commit=publish.mock.calls.length?git(['rev-parse','refs/heads/crew/'+id],repo):''
   return {pullRequests:[{key:'9',commit:{sha:options.pending?base:commit}}]}
 }
 const read=vi.fn(sonar)
 const deps:Deps={repo,model:'test-model',sonar:read,tirion,publish,check:vi.fn(()=>options.check??0),
   sleep:async ms=>{clock+=ms},now:()=>clock,kill:()=>{throw Error('killed')}}
 const dir=join(repo,'runs','crew',id)
 const saved=(step:string)=>JSON.parse(readFileSync(join(dir,step+'.json'),'utf8'))
 const log=():{step:string,event:string,detail:string}[]=>readFileSync(join(dir,'log.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
 return {id,repo,dir,deps,tirion,publish,prompts,saved,log,sonar:read}
}

describe('night crew',()=>{
 it('runs every step and opens one pull request with a clean commit',async()=>{
   const {id,repo,dir,deps,publish,prompts,saved,tirion}=fixture()
   await expect(crew(id,deps)).resolves.toMatchObject({publish:{url},gate:{status:'OK'}})
   expect(publish).toHaveBeenCalledTimes(1)
   expect(tirion).toHaveBeenCalledTimes(3)
   expect(prompts[2]).not.toContain('scout-only-reason')
   expect(saved('fix')).toMatchObject({accepted:true,session:'sess_test',exit:0,changed:['src/a.ts']})
   expect(git(['log','-1','--format=%ae %ce %B','crew/'+id],repo)).toBe(
     '309739395+pulkitsinghdev@users.noreply.github.com 309739395+pulkitsinghdev@users.noreply.github.com Fix SonarQube ts:S1 in src/a.ts')
   for(const [,options] of tirion.mock.calls){
     expect(options.env.TIRION_BUILD_PROVIDER_PROFILE).toBe('claude_code')
     expect(Object.keys(options.env).filter(k=>!['PATH','HOME','LANG','TERM','TIRION_BUILD_PROVIDER_PROFILE'].includes(k))).toEqual([])
   }
   expect(tirion.mock.calls.map(([args])=>args[args.indexOf('--prompt-permission-mode')+1])).toEqual(['fail-on-ask','allow-and-record','fail-on-ask'])
   expect(tirion.mock.calls.every(([args])=>args[args.indexOf('--shell-sandbox')+1]==='required'&&!args.includes('--allow-network'))).toBe(true)
   expect(readFileSync(join(dir,'log.jsonl'),'utf8')).toContain('"step":"gate","event":"completed"')
 })
 it('refuses a stale analysis before any model call',async()=>{
   const {id,deps,tirion}=fixture({stale:true})
   await expect(crew(id,deps)).rejects.toThrow('Stale analysis')
   expect(tirion).not.toHaveBeenCalled()
 })
 it('refuses a choice that is not in the findings and does not ask again',async()=>{
   const {id,deps,tirion}=fixture({choice:'src/other.ts'})
   await expect(crew(id,deps)).rejects.toThrow('not in the findings')
   await expect(crew(id,deps)).rejects.toThrow('Uncertain scout')
   expect(tirion).toHaveBeenCalledTimes(1)
 })
 it('rejects a change outside the allowed paths',async()=>{
   const {id,deps,publish,saved,tirion}=fixture({extra:'package.json'})
   await expect(crew(id,deps)).rejects.toThrow('outside the allowed paths')
   expect(saved('checkpoint')).toMatchObject({phase:'after_superstep',nextNodeIds:['fix']})
   await expect(crew(id,deps)).rejects.toThrow('outside the allowed paths')
   expect(saved('checkpoint').phase).not.toBe('finished')
   expect(saved('fix')).toMatchObject({accepted:false,changed:['package.json','src/a.ts']})
   expect(tirion).toHaveBeenCalledTimes(2)
   expect(publish).not.toHaveBeenCalled()
 })
 it('lets failed checks override an accepting reviewer',async()=>{
   const {id,deps,publish,saved}=fixture({check:1})
   await expect(crew(id,deps)).rejects.toThrow('Checks failed')
   expect(saved('reviewer')).toMatchObject({answer:'accept',decision:'reject'})
   expect(publish).not.toHaveBeenCalled()
 })
 it('opens no pull request after a rejection',async()=>{
   const {id,dir,deps,publish}=fixture({decision:'reject'})
   await expect(crew(id,deps)).rejects.toThrow('no pull request')
   expect(publish).not.toHaveBeenCalled()
   expect(existsSync(join(dir,'publish-started.json'))).toBe(false)
 })
 it('saves a pending gate as pending, not as a pass',async()=>{
   const {id,deps,saved}=fixture({pending:true})
   await expect(crew(id,deps)).resolves.toMatchObject({gate:{status:'PENDING'}})
   expect(saved('gate').status).toBe('PENDING')
   expect(deps.now()).toBe(15*60000)
 })
 it('resumes from the checkpoint and reuses the saved fix after a restart',async()=>{
   const {id,deps,tirion,saved,log,sonar}=fixture()
   const analyses=()=>sonar.mock.calls.filter(([path])=>path.startsWith('project_analyses')).length
   await expect(crew(id,deps,{drill:true})).rejects.toThrow('killed')
   expect(tirion).toHaveBeenCalledTimes(2)
   expect(saved('checkpoint')).toMatchObject({phase:'after_superstep',nextNodeIds:['fix']})
   const before=log().length, read=analyses()
   await expect(crew(id,deps)).resolves.toMatchObject({gate:{status:'OK'}})
   const after=log().slice(before)
   expect(after[0]).toMatchObject({event:'resume',detail:'fix'})
   expect(after).toContainEqual(expect.objectContaining({step:'fix',event:'reused'}))
   expect(after.filter(l=>l.step==='findings'||l.step==='scout')).toEqual([])
   expect(analyses()).toBe(read)
   expect(tirion).toHaveBeenCalledTimes(3)
   expect(tirion.mock.calls.filter(([args])=>args.includes('workspace'))).toHaveLength(1)
   expect(saved('checkpoint').phase).toBe('finished')
 })
 it('removes ignored files from the worktree, and only there, before the checks',async()=>{
   const {id,repo,deps,tirion}=fixture()
   writeFileSync(join(repo,'node_modules','kept.js'),'')
   const session=tirion.getMockImplementation()!
   tirion.mockImplementation((args,options)=>{
     if(args.includes('workspace')){
       mkdirSync(join(options.cwd,'node_modules'))
       writeFileSync(join(options.cwd,'node_modules','planted.js'),'')
     }
     return session(args,options)
   })
   const seen:boolean[]=[]
   deps.check=(_program,_args,{cwd})=>{seen.push(existsSync(join(cwd,'node_modules','planted.js')));return 0}
   await expect(crew(id,deps)).resolves.toMatchObject({gate:{status:'OK'}})
   expect(seen).toEqual([false,false])
   expect(existsSync(join(repo,'node_modules','kept.js'))).toBe(true)
 })
 it('returns the saved results of a finished job without running anything',async()=>{
   const {id,deps,tirion,publish,log,sonar}=fixture()
   const first=await crew(id,deps)
   const before=log().length, calls=()=>[tirion,publish,sonar,vi.mocked(deps.check)].map(f=>f.mock.calls.length), made=calls()
   await expect(crew(id,deps)).resolves.toEqual(first)
   expect(calls()).toEqual(made)
   expect(log().slice(before)).toEqual([expect.objectContaining({step:'workflow',event:'finished'})])
 })
})
