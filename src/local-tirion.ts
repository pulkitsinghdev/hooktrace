// Audit-only transport. The hosted worker's authorization rules are never imported.
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {access,lstat,mkdir,mkdtemp,open,realpath,rm,writeFile} from 'node:fs/promises'
import {createServer,request,type IncomingMessage,type ServerResponse} from 'node:http'

import {isAbsolute,join,resolve,dirname} from 'node:path'
import {z} from 'zod'
import {assertLocalIsolation,localChildEnv,verifyLocalOllama} from './local-isolation.ts'

import {defaultLocalModel,localModels,localModelSchema,localContext as contextLimit,localOutput as outputLimit,type LocalModel} from './local-model.ts'

export {localModelSchema,type LocalModel}
export type LocalRole='diagnosis'|'remediation'
const sha=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex')
const hex=z.string().regex(/^[a-f0-9]{64}$/)
const receiptBase=z.strictObject({session:z.string().regex(/^sess_[A-Za-z0-9_-]{4,100}$/),
  provider:z.literal('ollama'),model:localModelSchema,finalText:z.string().trim().min(1).max(512),
  inputTokens:z.int().positive(),outputTokens:z.int().positive(),attempts:z.literal(1),promptSha256:hex,resultSha256:hex})
export const localTurnReceiptSchema=receiptBase.extend({startedAt:z.iso.datetime(),endedAt:z.iso.datetime(),
  cliVersion:z.string().trim().min(1).max(160),cliSha256:hex,ollamaVersion:z.string().min(1).max(80),modelDigest:hex,nativeRequestSha256:hex,nativeResponseSha256:hex})
  .refine(r=>r.startedAt<=r.endedAt,'Invalid launcher timestamps')
export type LocalTurnReceipt=z.infer<typeof localTurnReceiptSchema>
const rawResult=z.object({session_id:receiptBase.shape.session,exit_code:z.literal(0),
  provider:z.literal('ollama'),effective_model:localModelSchema,final_text:receiptBase.shape.finalText,
  outcome:z.object({status:z.literal('completed')}),approval_bypass:z.literal(false),sandbox_degraded:z.literal(false),
  usage:z.object({turn:z.object({input_tokens:z.int().positive(),output_tokens:z.int().positive(),provider_request_attempts:z.literal(1)})})})

// Audit any reported route/model evidence as well as the mandatory top-level route.
// Unknown incompatible pricing classifications block the run; no subscription is accepted.
function validateExtra(v:unknown,model:LocalModel,depth=0){
  if(depth>32)throw Error('Deep native result')
  if(!v||typeof v!=='object')return
  for(const [k,val] of Object.entries(v)){
    if(['provider','provider_profile','served_provider','requested_provider'].includes(k)&&val!=='ollama')throw Error('Nonlocal native provider')
    if(['effective_model','served_model','requested_model','base_model','model'].includes(k)&&val!==model)throw Error('Unexpected native model')
    if(k==='billing'&&val!=='local')throw Error('Nonlocal or unknown native billing')
    if(k==='provider_requests'&&(!Array.isArray(val)||val.length!==1||!val.every(row=>row&&row.sequence===1&&row.attempt===1&&row.response_accepted===true&&row.settlement==='settled')))throw Error('Unverified native attempts')
    if(k==='provider_request_attempts'&&val!==1)throw Error('Unexpected native attempt count')
    validateExtra(val,model,depth+1)
  }
}
export function parseLocalResult(stdout:string,model:LocalModel,prompt:string){
  if(Buffer.byteLength(stdout)>256*1024)throw Error('Oversized Tirion output')
  localModelSchema.parse(model)
  const raw:unknown=JSON.parse(stdout)
  const parsed=rawResult.safeParse(raw)
  if(!parsed.success)throw Error('Incomplete Tirion evidence: '+parsed.error.issues.map(e=>e.path.join('.')).join(','))
  const r=parsed.data
  validateExtra(raw,model)
  if(r.effective_model!==model)throw Error('Tirion effective model mismatch')
  return receiptBase.parse({session:r.session_id,provider:r.provider,model:r.effective_model,
    finalText:r.final_text,inputTokens:r.usage.turn.input_tokens,outputTokens:r.usage.turn.output_tokens,
    attempts:r.usage.turn.provider_request_attempts,promptSha256:sha(prompt),resultSha256:sha(stdout)})
}
// The pinned CLI needs an explicit provider profile even in offline mode.
export function isolatedProfile(url:string){
  const port=new URL(url).port
  if(!port||port==='11434'||url!=='http://127.0.0.1:'+port)throw Error('Invalid witness endpoint')
  return `[provider_profiles.ollama]
service = "ollama"
base_url = "${url}/api"
ollama_api = "native"
num_ctx = ${contextLimit}
keep_alive = "0"
request_max_retries = 0
stream_reconnect_max_retries_without_progress = 0
stream_connect_failure_retry_window_ms = 0
capacity_retry_window_ms = 0
max_retry_delay_ms = 0
`
}
export const auditInstructions='You are a webhook audit classifier. Follow the measurement task. Output only the requested JSON object. No tools or explanation.'

// Tirion 0.5.0.983 supplies two context fragments and five runtime messages.
// Match the entire layout before accepting a task outside the final position.
function tirionLayout(messages:Record<string,unknown>[],prompt:string){
  const prefixes=[auditInstructions,'<context_fragment id="memory','<context_fragment id="session',prompt,
    'Tirion runtime access rules revision','Tirion runtime directive revision','Tirion runtime mode directive revision',
    'Active user instructions for this task','Runtime snapshot']
  return messages.length===prefixes.length&&messages[3].content===prompt&&messages.every((m,i)=>
    m.role===(i===0?'system':'user')&&typeof m.content==='string'&&m.content.startsWith(prefixes[i]))
}

// Grammar limits the output shape only. All outcomes, including a hold, remain available.
function auditFormat(role:LocalRole){
  const diagnosis=role==='diagnosis'
  const field=diagnosis?'finding':'decision'
  const choices=diagnosis?['duplicate-credit','no-fault-observed','uncertain']:['recommend-idempotency','no-change','block']
  return {type:'object',properties:{count:{type:'integer'},[field]:{type:'string',enum:choices}},required:['count',field],additionalProperties:false}
}
export function localArgs(model:LocalModel):string[]{
  return ['--instructions-file','audit.md','--prompt','-','--mode','build','--format','result-json','--build-provider-profile','ollama',
    '--build-base-model',localModelSchema.parse(model),'--max-model-requests','1','--max-output-tokens','128',
    '--access','manual','--deny-tool','*','--no-subagents','--no-memory-auto-save','--allow-network=deny',
    '--prompt-permission-mode','fail-on-ask','--shell-sandbox','required','--timeout','180']
}

const maxBytes=512*1024
async function readBounded(stream:AsyncIterable<Uint8Array>,limit=maxBytes):Promise<Buffer>{
  let n=0
  const parts:Buffer[]=[]
  for await(const b of stream){n+=b.length;if(n>limit)throw Error('Local envelope too large');parts.push(Buffer.from(b))}
  return Buffer.concat(parts,n)
}
function decode(b:Buffer){return new TextDecoder('utf-8',{fatal:true}).decode(b)}
function object(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid local envelope')
  return v as Record<string,unknown>
}
export function checkWireReply(body:Buffer,model:LocalModel){
  const chunks=decode(body).trim().split(/\r?\n/).map(l=>object(JSON.parse(l)))
  let finalText=''
  for(const [i,c] of chunks.entries()){
    if(c.model!==model||c.done!==(i===chunks.length-1)||c.error)throw Error('Incomplete or unexpected Ollama response')
    const message=object(c.message)
    if(message.role!=='assistant'||typeof message.content!=='string'||message.tool_calls!==undefined||
      (model===defaultLocalModel&&message.thinking!==undefined&&message.thinking!==''))throw Error('Unexpected Ollama message')
    finalText+=message.content
  }
  const last=chunks.at(-1)!
  if(last.done_reason!==undefined&&last.done_reason!=='stop')throw Error('Ollama response stopped early')
  return {finalText:receiptBase.shape.finalText.parse(finalText),inputTokens:z.int().positive().max(contextLimit-outputLimit-256).parse(last.prompt_eval_count),
    outputTokens:z.int().positive().max(outputLimit).parse(last.eval_count)}
}
// No network or synthetic receipts here: this is the single-forward latch and
// comparison used by the live gateway. The consumer cannot retry within a turn.
export function createLocalWitness(){
  let calls=0,observed:ReturnType<typeof checkWireReply>|undefined
  return {
    reserve(){if(++calls!==1)throw Error('Native request limit reached')},
    accept(body:Buffer,model:LocalModel){
      if(calls!==1||observed)throw Error('Unexpected Ollama receipt')
      observed=checkWireReply(body,model)
    },
    confirm(r:{finalText:string;inputTokens:number;outputTokens:number}){
      if(calls!==1||!observed||observed.finalText!==r.finalText||observed.inputTokens!==r.inputTokens||
        observed.outputTokens!==r.outputTokens)throw Error('Native Ollama evidence disagrees with Tirion')
    }
  }
}
export function prepareNativeChat(body:Record<string,unknown>,model:LocalModel,prompt:string,role?:LocalRole){
  const pin=localModels[localModelSchema.parse(model)]
  if(body.model!==model||body.name!==undefined||body.runner!==undefined)throw Error('Wrong model')
  if(!Array.isArray(body.messages)||!body.messages.length)throw Error('Missing native messages')
  const messages=body.messages.map(object)
  const last=messages.at(-1)
  const wrapped=model===defaultLocalModel&&tirionLayout(messages,prompt)
  const plain=(!role||model!==defaultLocalModel)&&last?.role==='user'&&last.content===prompt
  if(messages.filter(m=>m.content===prompt).length!==1||(!wrapped&&!plain))throw Error('Prompt binding mismatch')
  if(messages.some(m=>m.images!==undefined))throw Error('Unexpected image payload')
  const opts=object(body.options??{})
  if(model===defaultLocalModel){
    if(body.tools!==undefined&&(!Array.isArray(body.tools)||body.tools.length!==0))throw Error('Gemma smoke requires a tool-free Tirion request')
    if(body.think!==undefined&&body.think!==false)throw Error('Gemma smoke requires thinking disabled')
    if(['template','raw','system','context','format'].some(k=>body[k]!==undefined)||
      messages.some(m=>!['user','system','assistant'].includes(String(m.role))||
        typeof m.content!=='string'||m.tool_calls!==undefined||m.tool_name!==undefined||m.thinking!==undefined))
      throw Error('Unexpected Gemma template override or non-text message')
    // The CLI may use the catalog maximum. The witness always applies the
    // smaller documented cap; it never picks a new model or changes the text.
    if(opts.num_ctx!==undefined&&opts.num_ctx!==contextLimit&&opts.num_ctx!==32768)throw Error('Unexpected Gemma context setting')
  }else if(opts.num_ctx!==undefined&&opts.num_ctx!==contextLimit)throw Error('Unexpected context setting')
  const schema=role&&model===defaultLocalModel?auditFormat(role):undefined
  // Keep every Tirion instruction and the exact signed-off task once. Put the
  // measurement question after the CLI's context so it is the last user turn.
  // The pinned Gemma template renders both system and user as user turns.
  // Join the nine consecutive fragments without deleting any instruction.
  const ordered=wrapped?[{role:'user',content:[...messages.slice(0,3),...messages.slice(4),messages[3]]
    .map(m=>m.content).join('\n\n')}]:messages
  return JSON.stringify({...body,model,messages:ordered,format:schema,options:{...opts,num_ctx:contextLimit,num_predict:outputLimit,...(schema?{temperature:0}:{})},
    ...(pin.family==='gemma3'?{think:false}:{})})
}
function forward(path:string,method:string,payload:string|undefined,signal:AbortSignal):Promise<IncomingMessage>{
  // Use the numeric destination directly: never use HTTP(S)_PROXY or global
  // fetch dispatchers even if the parent process is launched with proxy flags.
  return new Promise((ok,no)=>{
    const r=request({hostname:'127.0.0.1',port:11434,path,method,agent:false,signal,
      headers:{'Content-Type':'application/json','Accept-Encoding':'identity'}},ok)
    r.on('error',no);r.end(payload)
  })
}
// A capability endpoint for one native request. Discovery is read-only. No
// upstream request inherits authentication, proxy, redirect or caller headers.
async function openGate(model:LocalModel,prompt:string|null,role?:LocalRole){
  const abort=new AbortController()
  let lifetime=setTimeout(()=>abort.abort(),35_000)
  let requests=0,invalid=false,armed=false,nativeRequestSha256='',nativeResponseSha256=''
  const witness=createLocalWitness()
  async function handle(req:IncomingMessage,res:ServerResponse){
    if(++requests>64||req.socket.remoteAddress!=='127.0.0.1'||req.headers.authorization||req.headers.cookie)throw Error('Invalid local peer')
    const path=req.url
    const isChat=req.method==='POST'&&path==='/api/chat'
    const isShow=req.method==='POST'&&path==='/api/show'
    const isRead=req.method==='GET'&&['/','/api/version','/api/tags','/api/ps'].includes(path??'')
    if(!isChat&&!isShow&&!isRead)throw Error('Unrecognized local route')
    let payload:string|undefined
    if(isChat||isShow){
      const body=object(JSON.parse(decode(await readBounded(req))))
      if(isChat){
        if(prompt===null||!armed)throw Error('Native gate is not armed')
        witness.reserve()
        payload=prepareNativeChat(body,model,prompt,role)
      }else{
        if((body.model??body.name)!==model||(body.model!==undefined&&body.model!==model)||
          (body.name!==undefined&&body.name!==model))throw Error('Wrong model')
        // Read the exact pinned model, not a runner/system/template override.
        payload=JSON.stringify({model,verbose:false})
      }
    }
    if(isChat)nativeRequestSha256=sha(payload!)
    const response=await forward(path!,req.method!,payload,abort.signal)
    try{
      if(response.statusCode!==200)throw Error('Ollama refused local request')
      const body=await readBounded(response)
      if(isChat){witness.accept(body,model);nativeResponseSha256=sha(body)}
      res.writeHead(200,{'Content-Type':response.headers['content-type']??'application/json'});res.end(body)
    }finally{response.destroy()}
  }
  const server=createServer({maxHeaderSize:8192,requestTimeout:12_000,headersTimeout:10_000},(req,res)=>{
    handle(req,res).catch((e:unknown)=>{
      const safe=e instanceof Error&&['Prompt binding mismatch','Ollama refused local request','Native request limit reached',
        'Unexpected Ollama message','Incomplete or unexpected Ollama response','Ollama response stopped early'].includes(e.message)
        ?e.message:'invalid envelope'
      console.error('Local gateway stopped:',safe)
      invalid=true;res.writeHead(403,{'Connection':'close'});res.end()})
  })
  server.maxConnections=4
  try{
    await new Promise<void>((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',()=>{server.off('error',no);ok()})})
    const addr=server.address()
    if(!addr||typeof addr==='string')throw Error('Missing local gateway')
    const url='http://127.0.0.1:'+addr.port
    return {url,arm(){if(armed||invalid||prompt===null)throw Error('Unsafe preflight');armed=true;clearTimeout(lifetime);lifetime=setTimeout(()=>abort.abort(),185_000)},
      verifyReadOnly(){if(armed||invalid)throw Error('Unrecognized preflight traffic')},
      confirm(r:ReturnType<typeof parseLocalResult>){
        if(invalid)throw Error('Unrecognized local traffic')
        witness.confirm(r)
        return {nativeRequestSha256,nativeResponseSha256}
    },close(){abort.abort();clearTimeout(lifetime);server.close();server.closeAllConnections()}}
  }catch(e){abort.abort();clearTimeout(lifetime);server.close();throw e}
}

async function trustedExecutable(){
  const bin=process.env.HOOKTRACE_TIRION_BIN,expected=process.env.HOOKTRACE_TIRION_VERSION
  if(!bin||!isAbsolute(bin)||!expected||expected.length>160||/[\r\n\0]/.test(expected))throw Error('Set an absolute HOOKTRACE_TIRION_BIN and exact HOOKTRACE_TIRION_VERSION')
  const pinned=process.env.HOOKTRACE_TIRION_SHA256
  if(!pinned||!hex.safeParse(pinned).success)throw Error('Set HOOKTRACE_TIRION_SHA256 to the independently trusted release binary digest')
  const absolute=await realpath(bin)
  if(absolute!==resolve(bin)||!['/usr/bin/tirion','/usr/local/bin/tirion'].includes(absolute))throw Error('Use a trusted installed binary outside the checkout (no links)')
  if(process.getuid?.()===undefined)throw Error('Linux disposable host required')
  for(let p=absolute;;p=dirname(p)){
    const st=await lstat(p)
    if((p===absolute?!st.isFile():!st.isDirectory())||st.uid!==0||(st.mode&0o022)!==0)throw Error('Unsafe Tirion installation permissions')
    if(dirname(p)===p)break
  }
  await access(absolute,constants.X_OK)
  const hash=createHash('sha256')
  const handle=await open(absolute,constants.O_RDONLY|constants.O_NOFOLLOW)
  try{for await(const chunk of handle.createReadStream({autoClose:false}))hash.update(chunk)}finally{await handle.close()}
  const cliSha256=hash.digest('hex')
  if(cliSha256!==pinned)throw Error('Installed Tirion binary does not match the trusted release digest')
  return {bin:absolute,expected,cliSha256}
}
// Linux x86-64 Landlock ABI >=4: the native executable and its children
// can only CONNECT to the witness TCP port and cannot listen on TCP.
// Netns and supervisor controls independently restrict addresses/socket families.
export const localTcpPortGuard=String.raw`
import ctypes as c, os, sys
class Ruleset(c.Structure):
    _fields_ = [('fs', c.c_uint64), ('net', c.c_uint64)]
class Port(c.Structure):
    _fields_ = [('access', c.c_uint64), ('port', c.c_uint64)]
lib = c.CDLL(None, use_errno=True)
lib.syscall.restype = c.c_long
bind, connect = 1, 2
port = int(sys.argv[1])
def check(result):
    if result < 0:
        raise OSError(c.get_errno(), 'Landlock required; no unconfined fallback')
    return result
if port < 1 or port > 65535 or port == 11434 or check(lib.syscall(444, 0, 0, 1)) < 4:
    raise RuntimeError('Linux Landlock TCP policy (ABI 4+) is required')
ruleset = Ruleset(0, bind | connect)
fd = check(lib.syscall(444, c.byref(ruleset), c.sizeof(ruleset), 0))
try:
    rule = Port(connect, port)
    check(lib.syscall(445, fd, 2, c.byref(rule), 0))
    check(lib.syscall(446, fd, 0))
finally:
    os.close(fd)
os.execve(sys.argv[2], sys.argv[2:], os.environ)
`
function run(bin:string,args:string[],env:NodeJS.ProcessEnv,cwd:string,timeout:number,input=''):Promise<string>{
  // Dedicated Unix process group. Kill surviving helpers as well as the launcher;
  // external kill and output limits still apply if the CLI ignores --timeout.
  return new Promise((ok,no)=>{
    const port=new URL(env.OLLAMA_HOST??'').port
    if(process.platform!=='linux'||process.arch!=='x64'||!port){
      no(Error('Local audit requires Linux x86-64 Landlock'));return
    }
    const p=spawn('/usr/bin/python3',['-I','-S','-c',localTcpPortGuard,port,bin,...args],
      {cwd,env,detached:true,shell:false,stdio:['pipe','pipe','pipe']})
    function kill(){if(p.pid)try{process.kill(-p.pid,'SIGKILL')}catch{/* group no longer running */}}
    const timer=setTimeout(()=>{kill();no(Error('Tirion timed out'))},timeout)
    const chunks:Buffer[]=[]
    let n=0,failed=false
    function append(b:Buffer,keep:boolean){
      n+=b.length
      if(n>256*1024){failed=true;kill();return}
      if(keep)chunks.push(b)
    }
    p.stdout.on('data',(b:Buffer)=>append(b,true));p.stderr.on('data',(b:Buffer)=>append(b,false))
    p.stdin.on('error',()=>{/* close or result validation determines success */})
    p.on('error',()=>{clearTimeout(timer);kill();no(Error('Could not launch isolated Tirion'))})
    p.on('exit',kill)
    p.on('close',(code,signal)=>{clearTimeout(timer);kill()
      if(code!==0||failed){no(Error('Tirion stopped (exit='+code+', signal='+signal+', outputLimit='+failed+')'));return}
      try{ok(decode(Buffer.concat(chunks)))}catch{no(Error('Invalid Tirion output'))}
    })
    p.stdin.end(input)
  })
}
async function withLocal<T>(model:LocalModel,prompt:string|null,role:LocalRole|undefined,act:(ctx:{
  cliVersion:string;cliSha256:string;ollamaVersion:string;digest:string;dispatch:()=>Promise<ReturnType<typeof parseLocalResult>&{nativeRequestSha256:string;nativeResponseSha256:string}>
})=>Promise<T>){
  localModelSchema.parse(model)
  assertLocalIsolation()
  const {bin,expected,cliSha256}=await trustedExecutable()
  const {digest,ollamaVersion}=await verifyLocalOllama(model)
  const root=await mkdtemp('/tmp/hooktrace-local-turn-')
  try{
    const home=join(root,'home'),cwd=join(root,'work')
    await mkdir(cwd,{mode:0o700});await mkdir(home,{mode:0o700})
    for(const sub of ['tmp','config','cache','data'])await mkdir(join(home,sub),{mode:0o700})
    const gate=await openGate(model,prompt,role)
    try{
      const config=join(home,'.tirion','config')
      await mkdir(config,{recursive:true,mode:0o700})
      await writeFile(join(config,'user-settings.toml'),isolatedProfile(gate.url),{flag:'wx',mode:0o600})
      await writeFile(join(cwd,'audit.md'),auditInstructions,{flag:'wx',mode:0o600})
      const env={...localChildEnv(home,model),OLLAMA_HOST:gate.url,OLLAMA_BASE_URL:gate.url+'/api',OLLAMA_NUM_CTX:String(contextLimit),OLLAMA_KEEP_ALIVE:'0',NO_COLOR:'1'}
      // TCP handshakes only; no request is sent to Ollama or the witness.
      const kernelProbe=String.raw`
import errno, socket, sys
with socket.create_connection(('127.0.0.1', int(sys.argv[1])), timeout=1):
    pass
try:
    with socket.create_connection(('127.0.0.1', 11434), timeout=1):
        pass
except OSError as e:
    if e.errno not in (errno.EACCES, errno.EPERM):
        raise
else:
    raise RuntimeError('Ollama reachable outside witness')
print('witness-only')
`
      let proof:string
      try{proof=(await run('/usr/bin/python3',['-I','-S','-c',kernelProbe,new URL(gate.url).port],env,cwd,5000)).trim()}catch{throw Error('Landlock ABI 4+ and verified witness-only TCP access are required')}
      if(proof!=='witness-only')throw Error('Local TCP isolation probe failed')
      const cliVersion=(await run(bin,['--version'],env,cwd,5000)).trim()
      if(cliVersion!==expected)throw Error('Unexpected Tirion version')
      const args=localArgs(model)
      const help=await run(bin,['--help'],env,cwd,8000)
      const flags=new Set(help.match(/--[a-z0-9-]+/g))
      for(const arg of args.filter(a=>a.startsWith('--')))if(!flags.has(arg.split('=')[0]))throw Error('Installed Tirion missing '+arg)
      const doc=await run(bin,['doctor','--only','network'],env,cwd,12000)
      // A substring like "not offline" or two unrelated anywhere-in-report
      // matches do not establish the required status.
      const line=doc.split(/\r?\n/).find(l=>/\bnetwork\b/i.test(l)&&/\boffline\b/i.test(l)&&/\bloopback only\b/i.test(l)&&/\bok\b/i.test(l))
      if(!line||/\b(not|fail(?:ed)?|warn(?:ing)?|false)\b/i.test(line))throw Error('Tirion doctor did not verify offline/loopback-only operation')
      gate.verifyReadOnly()
      return await act({cliVersion,cliSha256,ollamaVersion,digest,dispatch:async()=>{
        if(prompt===null)throw Error('Preflight cannot dispatch')
        assertLocalIsolation()
        gate.arm()
        const receipt=parseLocalResult(await run(bin,args,env,cwd,183000,prompt),model,prompt)
        return {...receipt,...gate.confirm(receipt)}
      }})
    }finally{gate.close()}
  }finally{await rm(root,{force:true,recursive:true})}
}
// No model generation in this path; the gateway rejects every chat request.
export async function preflightLocalTirion(model:LocalModel){
  return withLocal(model,null,undefined,async({cliVersion,digest,cliSha256,ollamaVersion})=>({model,digest,cliVersion,cliSha256,ollamaVersion}))
}
export async function launchLocalTurn(input:{role:LocalRole,prompt:string,model:LocalModel}):Promise<LocalTurnReceipt>{
  const {role,prompt,model}=input
  if(!['diagnosis','remediation'].includes(role)||typeof prompt!=='string'||!prompt.trim()||
    Buffer.byteLength(prompt)>8192||(prompt.includes(String.fromCharCode(0))||prompt.includes('\r'))||/^[!/@-]/.test(prompt.trimStart()))throw Error('Unsafe local turn input')
  return withLocal(model,prompt,role,async({cliVersion,cliSha256,ollamaVersion,digest,dispatch})=>{
    const startedAt=new Date().toISOString()
    const native=await dispatch()
    return localTurnReceiptSchema.parse({...native,cliVersion,cliSha256,ollamaVersion,modelDigest:digest,startedAt,endedAt:new Date().toISOString()})
  })
}
