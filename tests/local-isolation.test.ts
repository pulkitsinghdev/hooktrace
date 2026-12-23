import {createServer,type Server} from 'node:http'
import {once} from 'node:events'
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest'
import {assertLocalIsolation,verifyLocalOllama} from '../src/local-isolation.ts'
import {defaultLocalModel,localModels} from '../src/local-model.ts'

// A synthetic Linux machine. Each test changes one fact, and the check must refuse it. Nothing here reads the
// real /proc, and the "daemon" is a small local server.
type Machine={files:Record<string,string>,dirs:Record<string,string[]>,links:Record<string,string>,ids:Record<string,string>,modes:Record<string,{mode?:number,uid?:number,directory?:boolean,device?:boolean}>,addresses:{address:string,internal:boolean}[],probe:{status:number|null,error?:Error}}
const state=vi.hoisted(()=>({m:undefined as unknown as Machine,port:0}))
vi.mock('node:fs',async original=>{
 const real=await original<typeof import('node:fs')>(),missing=(p:string)=>Object.assign(Error('ENOENT '+p),{code:'ENOENT'})
 const stat=(p:string)=>{const s=state.m.modes[p]??{};return {dev:1n,ino:state.m.ids[p]??p,mode:s.mode??0o755,uid:s.uid??0,isDirectory:()=>s.directory??p in state.m.dirs,isCharacterDevice:()=>s.device??p.startsWith('/dev/')}}
 const find=<T,>(from:Record<string,T>,p:string)=>{if(!(p in from))throw missing(p);return from[p]}
 return {...real,existsSync:(p:string)=>p in state.m.files||p in state.m.dirs,readFileSync:(p:string)=>find(state.m.files,p),readdirSync:(p:string)=>find(state.m.dirs,p),readlinkSync:(p:string)=>find(state.m.links,p),realpathSync:(p:string)=>state.m.links['real '+p]??p,statSync:stat,lstatSync:stat}
})
vi.mock('node:os',async original=>({...await original<typeof import('node:os')>(),networkInterfaces:()=>({lo:state.m.addresses,none:undefined})}))
vi.mock('node:child_process',async original=>({...await original<typeof import('node:child_process')>(),spawnSync:()=>state.m.probe}))
vi.mock('node:http',async original=>{const real=await original<typeof import('node:http')>();return {...real,request:(o:object,f:never)=>real.request({...o,port:state.port},f)}})
vi.mock('../src/local-model.ts',async original=>({...await original<typeof import('../src/local-model.ts')>(),verifyGemmaRuntimeLayout:()=>undefined,verifyModelStore:async(_:string,model:string)=>({model,digest:'stored'})}))

const zero='0000000000000000',uid=String(process.getuid?.()??1000)
const status=(user=uid)=>'Uid:\t'+[user,user,user,user].join('\t')+'\n'+['Inh','Prm','Eff','Bnd','Amb'].map(k=>'Cap'+k+':\t'+zero).join('\n')+'\nNoNewPrivs:\t1\nSeccomp:\t2\n'
const mount=(at:string,fs:string,opts='rw')=>'1 1 0:1 / '+at+' '+opts+' shared:1 - '+fs+' none rw'
const mounts=[mount('/','tmpfs'),mount('/proc','proc'),mount('/usr','ext4','ro'),mount('/audit/models','ext4','ro'),mount('/tmp','tmpfs'),mount('/dev/null','devtmpfs'),mount('/dev/console','devpts'),mount('/proc/sys','proc'),mount('/run/netns/hooktrace-audit','nsfs'),mount('/run/netns/hooktrace-supervisor-pid','nsfs')]
const sockets='head\n 0: 0100007F:2CAA 00000000:0000 0A 0 0 0 '+uid+' 0 777\n 1: 0100007F:1234 0100007F:2CAA 01 0 0 0 '+uid+' 0 778\n'
const setup={HOME:'/audit/home/ollama',PATH:'/usr/bin',OLLAMA_HOST:'127.0.0.1:11434',OLLAMA_NO_CLOUD:'1',OLLAMA_MODELS:'/audit/models',OLLAMA_NUM_PARALLEL:'1',OLLAMA_MAX_LOADED_MODELS:'1',OLLAMA_NOPRUNE:'1',OLLAMA_CONTEXT_LENGTH:'16384'}
const environ=(more:object={})=>Object.entries({...setup,...more}).map(e=>e.join('=')).join('\0')
const machine=():Machine=>({
 files:{'/proc/self/status':status(),'/proc/self/net/dev':'a\nb\n lo: 0 0\n','/proc/self/net/route':'Iface\tDestination\tGateway\nlo\t0000007F\t00000000\n','/proc/self/mountinfo':mounts.join('\n'),'/proc/self/net/tcp':sockets,'/proc/self/net/ipv6_route':'0 0 0 0 '+'0'.repeat(32)+' 0 0 0 0 lo\n',
  '/proc/42/net/tcp':sockets,'/proc/42/status':status(),'/proc/42/environ':environ()},
 dirs:{'/proc/self/fd':['0','3','9'],'/proc':['self','7','42'],'/proc/42/fd':['1','5']},
 links:{'/proc/self/fd/0':'/dev/null','/proc/self/fd/3':'socket:[778]','/proc/42/exe':'/usr/bin/ollama','/proc/42/fd/1':'/dev/null','/proc/42/fd/5':'socket:[777]'},
 ids:{'/proc/self/ns/net':'n','/run/netns/hooktrace-audit':'n','/proc/42/ns/net':'n','/proc/self/ns/pid':'p','/run/netns/hooktrace-supervisor-pid':'s','/proc/self/ns/mnt':'m','/proc/42/ns/mnt':'m','/proc/42/exe':'o','/usr/bin/ollama':'o'},
 modes:{},addresses:[{address:'127.0.0.1',internal:true},{address:'::1',internal:true}],probe:{status:0}})
const details={format:'gguf',family:'gemma3',families:['gemma3'],parameter_size:'999.89M',quantization_level:'Q4_K_M'}
const answers=()=>({'/api/version':{version:'0.40.25'},'/api/tags':{models:[{name:defaultLocalModel,model:defaultLocalModel,digest:localModels[defaultLocalModel].digest,details}]},
 '/api/show':{details,capabilities:['completion'],template:'<start_of_turn>model\n<end_of_turn>',model_info:{'general.architecture':'gemma3','gemma3.context_length':32768}}}) as Record<string,unknown>
let server:Server,replies:Record<string,unknown>,code:number,onVersion:()=>void
beforeAll(async()=>{
 server=createServer((req,res)=>{if(req.url==='/api/version')onVersion();const r=replies[req.url!];res.writeHead(code).end(typeof r==='string'?r:JSON.stringify(r))}).listen(0,'127.0.0.1');await once(server,'listening');state.port=(server.address() as {port:number}).port
})
afterAll(()=>server?.close())
beforeEach(()=>{state.m=machine();replies=answers();code=200;onVersion=()=>{}})
const refused=(change:(m:Machine)=>void,reason:string)=>{state.m=machine();change(state.m);expect(assertLocalIsolation,reason).toThrow(reason)}

it.runIf(process.platform==='linux')('accepts the complete sandbox and refuses each missing process protection',()=>{
 expect(assertLocalIsolation).not.toThrow()
 const edit=(from:string,to:string)=>(m:Machine)=>{m.files['/proc/self/status']=status().replace(from,to)}
 refused(edit('Seccomp:\t2','Seccomp:\t0'),'seccomp filter');refused(edit('NoNewPrivs:\t1','NoNewPrivs:\t0'),'no_new_privs')
 refused(m=>{m.files['/proc/self/net/route']='nothing'},'unreadable IPv4 routing table');refused(m=>{m.files['/proc/self/net/dev']+=' eth0: 0\n'},'exactly the loopback interface')
 refused(m=>{m.files['/proc/self/net/ipv6_route']='0 0 0 0 '+'1'.repeat(32)+' 0 0 0 0 lo'},'IPv6 route');refused(m=>{delete m.files['/proc/self/status']},'isolation evidence is inaccessible')
 for(const probe of [{status:1},{status:null,error:Error('blocked')}])refused(m=>{m.probe=probe},'socket-family')
 for(const addresses of [[],[{address:'127.0.0.1',internal:true},{address:'10.0.0.5',internal:false}],[{address:'127.0.0.1',internal:true},{address:'10.0.0.5',internal:true}]])refused(m=>{m.addresses=addresses},'loopback address')
})
it.runIf(process.platform==='linux')('refuses host folders, other namespaces and unexpected mounts',()=>{
 const table=(list:string[])=>(m:Machine)=>{m.files['/proc/self/mountinfo']=list.join('\n')}
 refused(table(['broken line']),'unreadable mount table');refused(table([...mounts,mount('/home/user','ext4')]),'unexpected mount in audit sandbox: /home/user');refused(table([...mounts,mount('/proc/kcore','ext4')]),'/proc/kcore')
 refused(table(mounts.filter(l=>!l.includes('hooktrace-audit'))),'fresh mount root');refused(table(mounts.map(l=>l.includes('/audit/models')?mount('/audit/models','ext4'):l)),'mounted read-only')
 refused(m=>{m.ids['/run/netns/hooktrace-audit']='other'},'fresh mount root');refused(m=>{m.ids['/run/netns/hooktrace-supervisor-pid']='p'},'fresh mount root')
 refused(m=>{m.modes['/dev/null']={device:false}},'/dev/null');refused(m=>{m.modes['/dev/console']={device:false}},'/dev/console')
 refused(m=>{m.dirs['/usr/lib/wsl/drivers']=['driver']},'WSL driver path');state.m=machine();state.m.dirs['/usr/lib/wsl/drivers']=[];expect(assertLocalIsolation).not.toThrow()
 for(const path of ['/init','/mnt/c','/run/docker.sock','/var/run/docker.sock','/proc/sys/fs/binfmt_misc/WSLInterop'])refused(m=>{m.files[path]=''},'unexpected host integration')
})
it.runIf(process.platform==='linux')('refuses inherited sockets and supervisor handles',()=>{
 for(const [target,reason] of [['socket:[999]','socket descriptor'],['anon_inode:[io_uring]','supervisor handle'],['net:[4026]','supervisor handle'],['/run/secret','supervisor handle']])refused(m=>{m.links['/proc/self/fd/0']=target},reason)
})
it.runIf(process.platform==='linux')('accepts one clean local daemon and its exact model',async()=>{
 expect(await verifyLocalOllama(defaultLocalModel)).toEqual({model:defaultLocalModel,digest:'stored',ollamaVersion:'0.40.25'})
 const qwen='qwen2.5-coder:1.5b' as const;replies['/api/tags']={models:[{name:qwen,model:qwen,digest:localModels[qwen].digest,details:{...details,family:'qwen2',families:['qwen2']}}]};delete replies['/api/show'];expect(await verifyLocalOllama(qwen)).toMatchObject({model:qwen})
 await expect(verifyLocalOllama('other' as never)).rejects.toThrow('unsupported local model')
})
it.runIf(process.platform==='linux')('refuses a daemon it cannot prove is local, clean and private',async()=>{
 const other='listener and its isolation',cases:((m:Machine)=>void)[]=[m=>{m.files['/proc/self/net/tcp']=sockets.replace(' 0A ',' 01 ')},m=>{m.links['/proc/42/exe']='/usr/bin/other'},m=>{m.dirs['/proc/42/fd']=['1']},m=>{delete m.dirs['/proc/42/fd']},m=>{m.ids['/proc/42/ns/net']='host'},m=>{m.ids['/proc/42/ns/mnt']='host'},
  m=>{m.files['/proc/42/status']=status('0')},m=>{m.files['/proc/42/status']=status().replace('Seccomp:\t2','Seccomp:\t0')},m=>{m.ids['/proc/42/exe']='replaced'},m=>{m.links['real /usr/bin/ollama']='/tmp/ollama'},m=>{m.modes['/usr/bin/ollama']={uid:1000}},m=>{m.modes['/usr/bin/ollama']={mode:0o777}},
  m=>{m.files['/proc/42/environ']=environ({HTTPS_PROXY:'x'})},m=>{m.files['/proc/42/environ']=environ({OLLAMA_HOST:'0.0.0.0:11434'})},m=>{m.files['/proc/42/environ']=environ({OLLAMA_NO_CLOUD:'0'})},m=>{m.files['/proc/42/environ']=environ({OLLAMA_CONTEXT_LENGTH:'1'})},m=>{m.files['/proc/42/environ']=environ({HOME:'/root'})}]
 for(const change of cases){state.m=machine();change(state.m);await expect(verifyLocalOllama(defaultLocalModel),String(change)).rejects.toThrow(other)}
 state.m=machine();onVersion=()=>{state.m.dirs['/proc'].push('43');for(const k of ['files','dirs','links','ids'] as const)for(const p of Object.keys(state.m[k]))if(p.startsWith('/proc/42')){(state.m[k] as Record<string,unknown>)[p.replace('/42','/43')]=state.m[k][p];delete state.m[k][p]}}
 await expect(verifyLocalOllama(defaultLocalModel)).rejects.toThrow('daemon changed during verification')
})
it.runIf(process.platform==='linux')('refuses incomplete, oversized or failed metadata',async()=>{
 replies['/api/version']='not json';await expect(verifyLocalOllama(defaultLocalModel)).rejects.toThrow('not JSON')
 replies['/api/version']='x'.repeat(1024*1024+1);await expect(verifyLocalOllama(defaultLocalModel)).rejects.toThrow('too large')
 code=500;await expect(verifyLocalOllama(defaultLocalModel)).rejects.toThrow('non-200: /api/version')
})
