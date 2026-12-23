import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {createServer,type Server} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll,afterEach,beforeAll,beforeEach,expect,it,vi} from 'vitest'
import {defaultLocalModel} from '../src/local-model.ts'
import {launchLocalTurn,preflightLocalTirion} from '../src/local-tirion.ts'

// One complete local turn. The program and the model server are stand-ins, and the gateway between them is real.
const dir=mkdtempSync(join(tmpdir(),'hooktrace-turn-test-')),binary=join(dir,'tirion'),bin='/usr/bin/tirion',model=defaultLocalModel,sha=(s:string)=>createHash('sha256').update(s).digest('hex')
writeFileSync(binary,'pinned program',{mode:0o755})
const state=vi.hoisted(()=>({port:0,mode:'',binary:'',cli:'',facts:{} as {uid?:number,mode?:number,real?:string}}))
state.binary=binary;state.cli=fileURLToPath(new URL('support/fake-cli.mjs',import.meta.url))
vi.mock('../src/local-isolation.ts',async original=>({...await original<typeof import('../src/local-isolation.ts')>(),assertLocalIsolation:()=>undefined,verifyLocalOllama:async()=>({digest:'d'.repeat(64),ollamaVersion:'0.40.25'})}))
vi.mock('node:child_process',async original=>{const real=await original<typeof import('node:child_process')>();return {...real,spawn:(_:string,args:string[],o:object)=>real.spawn(process.execPath,[state.cli,state.mode,...args.slice(5)],o)}})
vi.mock('node:http',async original=>{const real=await original<typeof import('node:http')>();return {...real,request:(o:object,f:never)=>real.request({...o,port:state.port},f)}})
vi.mock('node:fs/promises',async original=>{
 const real=await original<typeof import('node:fs/promises')>(),system=(p:string)=>p==='/'||p==='/usr'||p.startsWith('/usr/')
 return {...real,realpath:async(p:string)=>state.facts.real??p,access:async()=>undefined,open:(p:string,flags:number)=>real.open(p==='/usr/bin/tirion'?state.binary:p,flags),
  lstat:async(p:string)=>system(p)?{isFile:()=>p==='/usr/bin/tirion',isDirectory:()=>p!=='/usr/bin/tirion',uid:state.facts.uid??0,mode:state.facts.mode??0o755}:real.lstat(p)}
})
let server:Server,reply:string,code:number
const seen:{url?:string,body:string}[]=[],line=(content:string,done:boolean,more:object={})=>JSON.stringify({model,done,message:{role:'assistant',content},...done?{done_reason:'stop',prompt_eval_count:12,eval_count:5}:{},...more})
beforeAll(async()=>{
 server=createServer((req,res)=>{let body='';req.on('data',d=>{body+=d}).on('end',()=>{seen.push({url:req.url,body});res.writeHead(req.url==='/api/chat'?code:200,{'content-type':'application/json'}).end(req.url==='/api/chat'?reply:'{}')})}).listen(0,'127.0.0.1')
 await once(server,'listening');state.port=(server.address() as {port:number}).port
})
afterAll(()=>{server?.close();rmSync(dir,{recursive:true,force:true})})
beforeEach(()=>{
 state.mode='normal';state.facts={};seen.length=0;code=200;reply=line('{"cause":',false)+'\n'+line('"receiver-rejected"}',true)+'\n';vi.spyOn(console,'error').mockImplementation(()=>{})
 for(const [k,v] of [['BIN',bin],['VERSION','tirion test'],['SHA256',sha('pinned program')]])vi.stubEnv('HOOKTRACE_TIRION_'+k,v)
})
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks()})
const prompt='Explain the recorded failure.',turn=(mode='normal')=>{state.mode=mode;return launchLocalTurn({role:'incident',prompt,model})}
const linux=it.runIf(process.platform==='linux'&&process.arch==='x64')

linux('checks the program without any model request, then removes its private folder',async()=>{
 const folders=()=>readdirSync(tmpdir()).filter(n=>n.startsWith('hooktrace-local-turn-')).length,before=folders()
 expect(await preflightLocalTirion(model)).toEqual({model,digest:'d'.repeat(64),cliVersion:'tirion test',cliSha256:sha('pinned program'),ollamaVersion:'0.40.25'});expect(seen).toEqual([]);expect(folders()).toBe(before)
})
linux('forwards exactly one bounded request and binds the receipt to it',async()=>{
 const receipt=await turn(),chat=seen.filter(s=>s.url==='/api/chat');expect(chat.length).toBe(1)
 expect(receipt).toMatchObject({session:'sess_test1234',model,finalText:'{"cause":"receiver-rejected"}',attempts:1,promptSha256:sha(prompt),nativeRequestSha256:sha(chat[0].body),nativeResponseSha256:sha(reply)})
 expect(JSON.parse(chat[0].body)).toMatchObject({think:false,options:{num_ctx:16384,num_predict:128,temperature:0}});expect(JSON.parse(chat[0].body).messages.length).toBe(1);expect(seen.find(s=>s.url==='/api/show')?.body).toBe(JSON.stringify({model,verbose:false}))
},20000)
linux.each(['open network','other version','missing option','doctor warning','early chat'])('does not send a prompt when the program check finds: %s',async mode=>{
 await expect(turn(mode)).rejects.toThrow();expect(seen.filter(s=>s.url==='/api/chat')).toEqual([])
},20000)
linux.each(['changed prompt','crash','flood','wrong model','unknown route','credentials','second request','other answer'])('returns no receipt after: %s',async mode=>{
 await expect(turn(mode)).rejects.toThrow();expect(seen.filter(s=>s.url==='/api/chat').length).toBeLessThanOrEqual(1);expect(seen.some(s=>s.url==='/api/pull')).toBe(false)
},20000)
linux.each([['a refusal',500,line('x',true)],['an early stop',200,line('x',true,{done_reason:'length'})],['another model',200,line('x',true,{model:'other'})],['a tool message',200,line('x',true,{message:{role:'tool',content:'x'}})],['an invalid reply',200,'[]']])('returns no receipt when the model server sends %s',async(_,status,body)=>{
 code=status;reply=body;await expect(turn()).rejects.toThrow();expect(seen.filter(s=>s.url==='/api/chat').length).toBe(1)
},20000)
linux('accepts only the pinned program in a protected system folder',async()=>{
 const refused=async(reason:string)=>expect(preflightLocalTirion(model)).rejects.toThrow(reason)
 vi.stubEnv('HOOKTRACE_TIRION_SHA256','a'.repeat(64));await refused('does not match the trusted release digest');vi.stubEnv('HOOKTRACE_TIRION_SHA256','short');await refused('independently trusted');vi.stubEnv('HOOKTRACE_TIRION_SHA256',sha('pinned program'))
 state.facts={uid:1000};await refused('Unsafe Tirion installation');state.facts={mode:0o777};await refused('Unsafe Tirion installation');state.facts={real:'/home/user/tirion'};await refused('trusted installed binary');state.facts={}
 vi.stubEnv('HOOKTRACE_TIRION_BIN','tirion');await refused('Set an absolute');expect(seen).toEqual([])
})
it('refuses unsafe prompts before it looks at the computer',async()=>{
 for(const bad of ['','!ls','-x','a\rb','x'.repeat(8193)])await expect(launchLocalTurn({role:'incident',prompt:bad,model})).rejects.toThrow('Unsafe local turn input')
 await expect(launchLocalTurn({role:'other' as never,prompt,model})).rejects.toThrow('Unsafe local turn input')
})
