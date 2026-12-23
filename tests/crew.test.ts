import {describe,expect,it,onTestFinished,vi} from 'vitest'
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {crew,liveDeps,parseArgs,project,type Deps} from '../src/crew.ts'
import {git} from '../src/worker.ts'

const url='https://github.com/example/hooktrace/pull/9'
function fixture(options:{stale?:boolean,choice?:string,extra?:string,check?:number,decision?:string,pending?:boolean,prGate?:string}={}){
 const state={moved:false}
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
     if(options.extra){
       mkdirSync(dirname(join(cwd,options.extra)),{recursive:true})
       writeFileSync(join(cwd,options.extra),'x\n')
     }
   }else answer=prompt.startsWith('Choose')?{file:options.choice??'src/a.ts',rule:'ts:S1',reason:'scout-only-reason'}:
     {decision:options.decision??'accept',reason:'looks right'}
   return {status:0,stdout:JSON.stringify({session_id:'sess_test',outcome:{status:'completed'},final_text:JSON.stringify(answer),
     usage:{turn:{provider_request_attempts:1}}})}
 })
 // The first pull request is number 9, the next one 10.
 let opened=0
 const publish=vi.fn<Deps['publish']>(()=>url.replace(/9$/,String(9+opened++)))
 const sonar:Deps['sonar']=async path=>{
   if(path.startsWith('project_analyses'))return {analyses:[{key:'A1',revision:options.stale?'0'.repeat(40):base}]}
   if(path.startsWith('qualitygates'))return {projectStatus:options.prGate&&path.endsWith('pullRequest=9')?{status:options.prGate,conditions:[
     {status:'ERROR',metricKey:'new_coverage',actualValue:'0.0',errorThreshold:'80'},{status:'OK',metricKey:'new_violations'}]}:{status:'OK',conditions:[]}}
   if(path.includes('pullRequest=9'))return {paging:{total:1},issues:[{key:'P1',rule:'py:S2',component:project+':src/a.ts',line:7,message:'Tainted path'}]}
   if(path.startsWith('issues'))return {paging:{total:1},issues:[{key:'I1',rule:'ts:S1',severity:'MAJOR',type:'CODE_SMELL',
     component:project+':src/a.ts',line:1,message:'Use const'}]}
   return {pullRequests:publish.mock.calls.map(([request],i)=>({key:String(9+i),
     commit:{sha:options.pending||state.moved?base:git(['rev-parse','refs/heads/'+request.branch],repo)}}))}
 }
 const read=vi.fn(sonar)
 const deps:Deps={repo,model:'test-model',sonar:read,tirion,publish,check:vi.fn(()=>options.check??0),
   sleep:async ms=>{clock+=ms},now:()=>clock,kill:()=>{throw Error('killed')}}
 const dir=join(repo,'runs','crew',id)
 const saved=(step:string)=>JSON.parse(readFileSync(join(dir,step+'.json'),'utf8'))
 const log=():{step:string,event:string,detail:string}[]=>readFileSync(join(dir,'log.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
 return {id,repo,dir,deps,tirion,publish,prompts,saved,log,sonar:read,state}
}
// Finishes one job, and names a second one that can follow it.
async function finished(options:Parameters<typeof fixture>[0]={prGate:'ERROR'}){
 const first=fixture(options)
 await crew(first.id,first.deps)
 return {...first,next:randomUUID()}
}

// A job its reviewer rejected. The fake reviewer accepts from then on.
async function turnedDown(){
 const options={decision:'reject'}
 const first=fixture(options)
 await expect(crew(first.id,first.deps)).rejects.toThrow('no pull request')
 options.decision='accept'
 return {...first,next:randomUUID()}
}
const answer='The archive may be refused outside the working folder'
const of=(repo:string,job:string,name:string)=>JSON.parse(readFileSync(join(repo,'runs','crew',job,name+'.json'),'utf8'))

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
 it('gives the next job the lessons of a rejected one, and it opens its own pull request',async()=>{
   const {id,next,repo,deps,publish,prompts,saved}=await finished()
   expect(saved('lessons')).toEqual({url:null,conditions:[],issues:[]})
   await expect(crew(next,deps,{after:id})).resolves.toMatchObject({publish:{url:url.replace(/9$/,'10')},gate:{status:'OK'}})
   const [scout,fix,review]=prompts.slice(3)
   for(const prompt of [scout,fix,review]){
     expect(prompt).toContain('"conditions":[{"metric":"new_coverage","actual":"0.0","limit":"80"}]')
     expect(prompt).toContain('"issues":[{"rule":"py:S2","file":"src/a.ts","line":7,"message":"Tainted path"}]')
   }
   expect(fix).toContain('An earlier attempt was rejected')
   expect(fix).toContain('+const a=1')
   expect(fix).toContain('tests/native/test_<name>.py')
   expect(publish.mock.calls[0][0].body).not.toContain(url)
   expect(publish.mock.calls[1][0]).toMatchObject({branch:'crew/'+next,cwd:join(repo,'runs','crew',next,'worktree')})
   expect(publish.mock.calls[1][0].body).toContain(url)
 })
 it.each([['OK',{}],['PENDING',{pending:true}]])('does not follow a job whose gate is %s',async(status,options)=>{
   const {id,next,repo,deps,tirion,saved}=await finished(options)
   expect(saved('gate').status).toBe(status)
   await expect(crew(next,deps,{after:id})).rejects.toThrow('no failed quality gate')
   expect(tirion).toHaveBeenCalledTimes(3)
   expect(existsSync(join(repo,'runs','crew',next))).toBe(false)
 })
 it('does not follow an unfinished job, and an answer does not change that',async()=>{
   const {id,deps}=fixture({check:1})
   await expect(crew(id,deps)).rejects.toThrow('Checks failed')
   await expect(crew(randomUUID(),deps,{after:id,answer})).rejects.toThrow('not finished')
 })
 it('passes the reviewer reason and the owner answer to the next job',async()=>{
   const {id,next,repo,deps,publish,prompts,log}=await turnedDown()
   await expect(crew(next,deps,{after:id,answer})).resolves.toMatchObject({gate:{status:'OK'}})
   expect(of(repo,next,'lessons')).toEqual({url:null,conditions:[],issues:[],reason:'looks right'})
   const [scout,fix,review]=prompts.slice(3)
   for(const prompt of [scout,fix,review]){
     expect(prompt).toContain('"reason":"looks right"')
     expect(prompt).toContain('Owner\'s decision')
     expect(prompt).toContain(answer)
   }
   expect(fix).toContain('rejected by the reviewer')
   expect(fix).toContain('+const a=1')
   expect(review).toContain('cannot waive a failed check, a finding, a suppression comment or a weakened test')
   // Without an answer the instructions are the same as before.
   expect(prompts[2].split('\n')[0]).not.toContain('Owner')
   expect(review.startsWith(prompts[2].split('\n')[0])).toBe(true)
   expect(publish.mock.calls[0][0].body).toContain('> '+answer)
   expect(readFileSync(join(repo,'runs','crew',next,'log.jsonl'),'utf8')).toContain(answer)
   expect(log().filter(l=>l.step==='owner')).toEqual([])
 })
 it('keeps the gate lessons when the follow-up itself was rejected by the reviewer',async()=>{
   const options:{prGate:string,decision?:string}={prGate:'ERROR'}
   const {id,next,repo,deps,prompts}=await finished(options), third=randomUUID()
   options.decision='reject'
   await expect(crew(next,deps,{after:id})).rejects.toThrow('no pull request')
   options.decision='accept'
   await crew(third,deps,{after:next})
   expect(of(repo,third,'lessons')).toEqual({...of(repo,next,'lessons'),url:null,reason:'looks right'})
   expect(of(repo,third,'lessons').conditions).toHaveLength(1)
   expect(prompts.at(-1)).not.toContain('Owner')
 })
 it('does not let an answer override failed checks',async()=>{
   const {id,next,repo,deps,publish}=await turnedDown()
   deps.check=()=>1
   await expect(crew(next,deps,{after:id,answer})).rejects.toThrow('Checks failed')
   expect(of(repo,next,'reviewer')).toMatchObject({answer:'accept',decision:'reject'})
   expect(publish).not.toHaveBeenCalled()
 })
 it.each(['src/a.ts','untracked.ts'])('does not follow a rejected job whose %s changed',async name=>{
   const {id,next,repo,dir,deps,tirion}=await turnedDown()
   writeFileSync(join(dir,'worktree',name),'changed\n')
   await expect(crew(next,deps,{after:id})).rejects.toThrow('Earlier worktree changed')
   git(['add','-A'],join(dir,'worktree'))
   await expect(crew(next,deps,{after:id})).rejects.toThrow('Earlier worktree changed')
   expect(tirion).toHaveBeenCalledTimes(3)
   expect(existsSync(join(repo,'runs','crew',next))).toBe(false)
 })
 it('keeps the answer through a restart',async()=>{
   const {id,next,deps,publish,prompts}=await turnedDown()
   await expect(crew(next,deps,{after:id,answer,drill:true})).rejects.toThrow('killed')
   await crew(next,deps)
   expect(prompts.at(-1)).toContain(answer)
   expect(publish.mock.calls[0][0].body).toContain(answer)
 })
 it.each([['without --after',{answer}],['that is empty',{after:randomUUID(),answer:''}],['with a line break',{after:randomUUID(),answer:'yes\nno'}]])(
   'refuses an answer %s before anything is created',async(_case,options)=>{
   const {id,dir,deps,tirion}=fixture()
   await expect(crew(id,deps,options)).rejects.toThrow('answer')
   expect(existsSync(dir)).toBe(false)
   expect(tirion).not.toHaveBeenCalled()
 })
 it('does not learn from an analysis of another commit',async()=>{
   const {id,next,deps,tirion,state}=await finished()
   state.moved=true
   await expect(crew(next,deps,{after:id})).rejects.toThrow('analysed another commit')
   expect(tirion).toHaveBeenCalledTimes(3)
 })
 it('resumes a follow-up job without naming the earlier one again',async()=>{
   const {id,next,deps,tirion,publish,prompts}=await finished()
   await expect(crew(next,deps,{after:id,drill:true})).rejects.toThrow('killed')
   await expect(crew(next,deps)).resolves.toMatchObject({gate:{status:'OK'}})
   expect(tirion.mock.calls.filter(([args])=>args.includes('workspace'))).toHaveLength(2)
   expect(prompts.at(-1)).toContain('new_coverage')
   expect(publish.mock.calls[1][0].body).toContain(url)
 })
 it('runs a changed Python test with the checks',async()=>{
   const {id,deps}=fixture({extra:'tests/native/test_a.py'})
   await crew(id,deps)
   expect(deps.check).toHaveBeenCalledWith('python3',['-IB','tests/native/test_a.py'],expect.anything())
 })
 it('never repeats a fix session that started and saved no result',async()=>{
   const {id,deps,tirion}=fixture()
   const session=tirion.getMockImplementation()!
   tirion.mockImplementation((args,options)=>{
     if(args.includes('workspace'))throw Error('session lost')
     return session(args,options)
   })
   await expect(crew(id,deps)).rejects.toThrow('session lost')
   await expect(crew(id,deps)).rejects.toThrow('Uncertain fix')
   expect(tirion).toHaveBeenCalledTimes(2)
 })
 it('never repeats a publish that started and saved no result',async()=>{
   const {id,deps,publish}=fixture()
   publish.mockImplementation(()=>{throw Error('gh pr failed')})
   await expect(crew(id,deps)).rejects.toThrow('gh pr failed')
   await expect(crew(id,deps)).rejects.toThrow('Uncertain publish')
   expect(publish).toHaveBeenCalledTimes(1)
 })
 it('does not review a worktree that changed after the fix',async()=>{
   const {id,deps,tirion,publish}=fixture()
   deps.check=(_program,_args,{cwd})=>{writeFileSync(join(cwd,'src','a.ts'),'changed\n');return 0}
   await expect(crew(id,deps)).rejects.toThrow('Worktree changed after the fix')
   expect(tirion).toHaveBeenCalledTimes(2)
   expect(publish).not.toHaveBeenCalled()
 })
 it('does not publish a worktree that changed during the review',async()=>{
   const {id,dir,deps,tirion,publish}=fixture()
   const session=tirion.getMockImplementation()!
   tirion.mockImplementation((args,options)=>{
     if(args[1].startsWith('Review'))writeFileSync(join(dir,'worktree','src','a.ts'),'changed\n')
     return session(args,options)
   })
   await expect(crew(id,deps)).rejects.toThrow('Worktree changed after the fix')
   expect(publish).not.toHaveBeenCalled()
 })
 it.each([[1,'completed'],[0,'failed']])('rejects a fix session with exit %i and outcome %s',async(status,outcome)=>{
   const {id,deps,tirion,publish,saved}=fixture()
   const session=tirion.getMockImplementation()!
   tirion.mockImplementation((args,options)=>{
     const run=session(args,options)
     return args.includes('workspace')?{status,stdout:run.stdout.replace('"completed"','"'+outcome+'"')}:run
   })
   await expect(crew(id,deps)).rejects.toThrow('Tirion did not complete')
   expect(saved('fix')).toMatchObject({accepted:false,exit:status,session:'sess_test'})
   expect(deps.check).not.toHaveBeenCalled()
   expect(publish).not.toHaveBeenCalled()
 })
 it('refuses the answer of an agent run that did not complete',async()=>{
   const {id,dir,deps,tirion}=fixture()
   const session=tirion.getMockImplementation()!
   tirion.mockImplementation((args,options)=>({status:0,stdout:session(args,options).stdout.replace('"completed"','"failed"')}))
   await expect(crew(id,deps)).rejects.toThrow('Unverified agent result')
   expect(existsSync(join(dir,'scout.json'))).toBe(false)
 })
 // The only open issue is a code smell, which can move neither condition.
 it.each(['new_coverage','new_reliability_rating'])('refuses a gate failing on %s that no open issue can address',async metricKey=>{
   const {id,deps,tirion,sonar}=fixture()
   const answer=sonar.getMockImplementation()!
   sonar.mockImplementation(async path=>path.startsWith('qualitygates')?
     {projectStatus:{status:'ERROR',conditions:[{status:'ERROR',metricKey}]}}:answer(path))
   await expect(crew(id,deps)).rejects.toThrow('No open issue addresses the failing quality gate conditions')
   expect(tirion).not.toHaveBeenCalled()
 })
})

describe('live dependencies',()=>{
 // Every program on PATH is a fake that records its arguments, so nothing real can run.
 function live(scripts:Record<string,string>={}){
   const bin=mkdtempSync(join(tmpdir(),'hooktrace-crew-bin-'))
   onTestFinished(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();rmSync(bin,{recursive:true,force:true})})
   for(const [name,body] of Object.entries({tirion:'',git:'',gh:'',...scripts}))
     writeFileSync(join(bin,name),'#!/bin/sh\nprintf "%s\\n" "$@" >> "$0.args"\n'+body+'\n',{mode:0o700})
   vi.stubEnv('PATH',bin)
   vi.stubEnv('HOOKTRACE_TIRION_PATH',join(bin,'tirion'))
   const args=(name:string)=>existsSync(join(bin,name+'.args'))?readFileSync(join(bin,name+'.args'),'utf8').trimEnd().split('\n'):[]
   return {bin,args,deps:liveDeps(bin)}
 }
 const request=(cwd:string)=>({cwd,branch:'crew/job',title:'A title',body:'A body'})

 it('reports a SonarQube error status',async()=>{
   const fetch=vi.fn(async()=>new Response('{}',{status:503}))
   const {deps}=live()
   vi.stubGlobal('fetch',fetch)
   await expect(deps.sonar('issues/search')).rejects.toThrow('SonarQube returned 503')
   expect(fetch).toHaveBeenCalledWith('https://sonarcloud.io/api/issues/search',expect.objectContaining({redirect:'error'}))
 })
 it.each([['git','git push failed',false],['gh','gh pr failed',true]])('names only the program and first argument when %s fails',(name,message,reachesGh)=>{
   const {bin,args,deps}=live({[name]:'echo token-on-stdout; echo token-on-stderr >&2; exit 1'})
   let error:unknown
   try{deps.publish(request(bin))}catch(caught){error=caught}
   expect(error).toEqual(Error(message))
   expect((error as Error).cause).toBeUndefined()
   // A failed push must not go on to open a pull request.
   expect(args('gh').length>0).toBe(reachesGh)
 })
 it('pushes the branch, opens the pull request and returns its URL',()=>{
   const {bin,args,deps}=live({gh:'echo '+url})
   expect(deps.publish(request(bin))).toBe(url)
   expect(args('git')).toEqual(['push','origin','refs/heads/crew/job:refs/heads/crew/job'])
   expect(args('gh')).toEqual(['pr','create','--base','main','--head','crew/job','--title','A title','--body','A body'])
 })
 it('passes Tirion arguments and exit status through without a shell',()=>{
   const {bin,args,deps}=live({tirion:'echo result; exit 3'})
   const sent=['--prompt','two words; $(exit 1) *']
   expect(deps.tirion(sent,{cwd:bin,env:{},timeout:10000})).toMatchObject({status:3,stdout:'result\n'})
   expect(args('tirion')).toEqual(sent)
 })
})

describe('command line',()=>{
 const job=randomUUID()
 it.each([
   [[],{drill:false}],[['--drill'],{drill:true}],[['--resume',job],{resume:job,drill:false}],
   [['--after',job],{drill:false,after:job}],[['--drill','--after',job],{drill:true,after:job}],[['--after',job,'--drill'],{drill:true,after:job}],
   [['--after',job,'--answer','yes, refuse it'],{drill:false,after:job,answer:'yes, refuse it'}],
   [['--answer','x'.repeat(500),'--after',job],{drill:false,after:job,answer:'x'.repeat(500)}]
 ])('reads %j',(args,parsed)=>expect(parseArgs(args)).toEqual(parsed))
 it.each([
   ['--bogus'],['--drill','now'],['--drill','--resume',job],['--resume'],['--resume',job,'--drill'],
   ['--after'],['--after',job,'--after',job],['--answer','yes'],['--after',job,'--answer'],['--after',job,'--answer','a','--answer','b']
 ])('refuses %j with the usage',(...args)=>expect(()=>parseArgs(args)).toThrow('Usage: npm run crew'))
 it.each([['--resume','../escape'],['--after','../escape']])('refuses the job ID in %j',(...args)=>
   expect(()=>parseArgs(args)).toThrow('Invalid UUID'))
 it.each(['',' ','x'.repeat(501),'yes\nno','yes\rno','yes\u2028no'])('refuses the answer %j',text=>
   expect(()=>parseArgs(['--after',job,'--answer',text])).toThrow('one line'))
 // One real process, to prove the script itself refuses. Loading it can take 20 seconds.
 it('refuses an unknown job before anything starts',()=>{
   const cwd=mkdtempSync(join(tmpdir(),'hooktrace-crew-cli-'))
   onTestFinished(()=>rmSync(cwd,{recursive:true,force:true}))
   const tsx=pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href
   const run=spawnSync(process.execPath,['--import',tsx,resolve('src/crew.ts'),'--resume',randomUUID()],
     {cwd,env:{PATH:process.env.PATH},encoding:'utf8',timeout:25000})
   expect(run.status).toBe(1)
   expect(run.stderr).toContain('Error: Unknown job')
   // The job ID is printed only once a job is about to start.
   expect(run.stdout).toBe('')
   expect(readdirSync(cwd)).toEqual([])
 })
})
