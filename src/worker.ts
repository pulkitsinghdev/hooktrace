import {execFileSync,spawnSync} from 'node:child_process'
import {writeFileSync,readFileSync,readdirSync,lstatSync,mkdtempSync,rmSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {claim,read,save} from './store.ts'
import {executable} from './executable.ts'

export function git(args:string[],cwd=process.cwd()){
 return execFileSync(executable('git'),args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000}).trim()
}
export function revision(){
 try{return git(['rev-parse','HEAD'])}catch{return 'unversioned'}
}
export function source(path:string){return readFileSync(path,'utf8').replaceAll('\r\n','\n')}
export function hash(value:string){return createHash('sha256').update(value).digest('hex')}
export const brief='Edit only write.ts. The credits table has id TEXT PRIMARY KEY and units INTEGER. A retry currently credits the same ID twice. Keep the declaration, SQL prefix through ON CONFLICT(id), quotes and formatting unchanged. Replace the update action with the SQLite conflict action that leaves an existing row untouched. No other changes, no commands, no commits. Two distinct IDs must still yield two credits.'
const profile='chatgpt'
// The hosted path is locked. Its model comes from private configuration, and without one every hosted result is refused.
export function hostedModel(){
 const model=process.env.HOOKTRACE_HOSTED_MODEL
 if(!model)throw Error('Set HOOKTRACE_HOSTED_MODEL to the approved hosted model')
 return model
}
const model=z.string().refine(m=>!!m&&m===process.env.HOOKTRACE_HOSTED_MODEL)
const provider=z.literal('openai_codex')
export const sessionId=z.string().regex(/^sess_[a-zA-Z0-9_-]{4,100}$/)
const price=z.object({billing:z.literal('subscription'),provider_profile:z.literal(profile),provider,model})
const evidence=z.object({
 outcome:z.object({status:z.literal('completed')}),exit_code:z.literal(0),provider,effective_model:model,
 sandbox_degraded:z.literal(false),approval_bypass:z.literal(false),usage:z.object({pricing_status:z.array(price).min(1)})
})
const nativeResult=evidence.extend({session_id:sessionId.optional()})
export function parseResult(stdout:string){
 try{
   const {session_id,...validated}=nativeResult.parse(JSON.parse(stdout))
   return {session:session_id??null,evidence:validated}
 }catch{return null}
}
export const receipt=z.object({kind:z.enum(['reference','tirion','none']),ok:z.boolean(),exit:z.number().nullable(),session:sessionId.nullable(),evidence:evidence.optional(),base:z.string(),files:z.array(z.string()),diff:z.string(),digest:z.string(),reason:z.string(),at:z.string()})
 .refine(r=>r.kind!=='tirion'||!r.ok||(r.exit===0&&!!r.evidence))
export type Receipt=z.infer<typeof receipt>
export function empty(kind:Receipt['kind'],reason:string){
 return receipt.parse({kind,reason,ok:false,exit:null,session:null,base:'',files:[],diff:'',digest:'',at:new Date().toISOString()})
}
export function checkCandidate(cwd:string,green:string){
 const entries=readdirSync(cwd)
 if(!entries.includes('.git')||!entries.includes('write.ts'))return {reason:'Unexpected file set'}
 for(const name of entries){
   if(name==='write.ts')continue
   if(name!=='.git'&&name!=='.agents'&&name!=='.tirion')return {reason:'Unexpected file set'}
   const dir=join(cwd,name)
   if(!lstatSync(dir).isDirectory()||(name!=='.git'&&readdirSync(dir).length!==0))return {reason:'Unexpected file set'}
 }
 const file=join(cwd,'write.ts')
 const stat=lstatSync(file)
 if(!stat.isFile()||stat.nlink!==1||stat.size>512)return {reason:'Unsafe file type or size'}
 const text=source(file)
 if(text!==green)return {reason:'Source outside approved change'}
 return {text}
}
function filteredEnv(){
 return Object.fromEntries(Object.entries(process.env).filter(([k])=>
   /^(path|home|userprofile|appdata|localappdata|systemroot|temp|tmp|pathext|comspec|lang|windir|homedrive|homepath)$/i.test(k)))
}
export const limits={diagnosis:1,remediation:1,worker:3} as const
type Role=keyof typeof limits
export function reserve(id:string,role:Role){
 const order=Object.keys(limits) as Role[]
 let total=0
 for(const step of order){
   total+=limits[step]
   if(total>5)throw Error('Model budget exceeded')
   const intent={job:id,role:step,limit:limits[step],total}
   if(step===role){
     claim(id,'reserve-'+step,{...intent,at:new Date().toISOString()})
     return
   }
   z.object({job:z.literal(id),role:z.literal(step),limit:z.literal(limits[step]),total:z.literal(total)}).parse(read(id,'reserve-'+step))
   if(!read(id,step))throw Error('No completed prior decision')
 }
 throw Error('Unknown role')
}
const request=z.object({sequence:z.int(),attempt:z.literal(1),response_accepted:z.literal(true),
 settlement:z.literal('settled'),requested_provider:provider,provider_profile:z.literal(profile),served_model:model,
 requested_service_tier:z.literal('standard'),reasoning_effort:z.literal('medium')})
export function attempts(stdout:string,role:Role){
 const {usage:{turn}}=z.object({turn_ids:z.array(z.string()).length(1),usage:z.object({turn:z.object({
   provider_request_attempts:z.int().min(1).max(limits[role]),provider_requests:z.array(request)
 })})}).parse(JSON.parse(stdout))
 if(turn.provider_requests.length!==turn.provider_request_attempts||
    turn.provider_requests.some((row,i)=>row.sequence!==i+1))throw Error('Unverified provider accounting')
 return turn.provider_request_attempts
}
export function codingExecutable(){
 const binary=process.env.HOOKTRACE_TIRION_PATH
 if(!binary||!isAbsolute(binary)||!lstatSync(binary).isFile())throw Error('An absolute path to the trusted Tirion executable is required')
 return binary
}
export const transportReason='Live dispatch locked. No independently enforced provider-attempt ceiling is verified.'
export function assertTransport(){
 throw Error(transportReason)
}
export function askTirion(prompt:string){
 assertTransport()
 const cwd=mkdtempSync(join(tmpdir(),'hooktrace-triage-'))
 try{
   const result=spawnSync(codingExecutable(),['--prompt',prompt,'--mode','build','--format','result-json',
     '--build-provider-profile',profile,'--build-base-model',hostedModel(),'--reasoning-effort','medium','--max-model-requests',String(limits.diagnosis),
     '--access','manual','--deny-tool','*','--no-subagents','--no-memory-auto-save',
     '--prompt-permission-mode','fail-on-ask','--shell-sandbox','required','--timeout','90'],
     {cwd,env:filteredEnv(),shell:false,stdio:['ignore','pipe','ignore'],timeout:100000,windowsHide:true,encoding:'utf8',maxBuffer:1024*1024})
   if(result.error||result.status!==0)throw Error('Triage launch failed')
   attempts(result.stdout,'diagnosis')
   return result.stdout
 }finally{rmSync(cwd,{recursive:true,force:true})}
}
export function runWorker(id:string,live:boolean){
 const red=source('fixtures/red.ts'), green=source('sample/write.ts')
 const change='- '+red.trim()+'\n+ '+green.trim()
 if(!live)return receipt.parse({...empty('reference','Checked-in comparison'),ok:true,digest:hash(green),diff:change})
 assertTransport()
 const env=filteredEnv()
 execFileSync(process.execPath,['scripts/preflight.mjs','--tirion'],{env,stdio:'ignore'})
 const cwd=mkdtempSync(join(tmpdir(),'hooktrace-repair-'))
 const file=join(cwd,'write.ts')
 writeFileSync(file,red)
 git(['init','-q'],cwd)
 git(['add','--','write.ts'],cwd)
 git(['-c','user.name=HookTrace','-c','user.email=local@example.invalid','-c','commit.gpgsign=false','commit','-qm','Controlled baseline'],cwd)
 const base=git(['rev-parse','HEAD'],cwd)
 save(id,'workspace',{cwd,base})
 const spec=z.object({answer:z.strictObject({decision:z.literal('ignore-id-conflict'),reason:z.literal('retry-overcredit-distinct-preserved')})}).parse(read(id,'remediation'))
 const task=[brief,'Omega repair specification: '+JSON.stringify(spec.answer),
   'Complete current write.ts from the isolated checkout:',source(file).trim(),
   'Use apply_patch now against the exact line above. The patch reads and checks the file. No separate read or exploration. Then finish with one short sentence.'].join('\n')
 save(id,'repair-task',{spec:spec.answer,digest:hash(task),input:hash(source(file))})
 reserve(id,'worker')
 const result=spawnSync(codingExecutable(),['--prompt',task,'--mode','build','--format','result-json',
   '--build-provider-profile',profile,'--build-base-model',hostedModel(),'--reasoning-effort','medium','--max-model-requests',String(limits.worker),'--timeout','220','--allow-tool','read_slice','--allow-tool','apply_patch',
   '--access','workspace','--no-subagents','--no-memory-auto-save',
   '--prompt-permission-mode','fail-on-ask','--shell-sandbox','required'],
   {cwd,env,shell:false,stdio:['ignore','pipe','ignore'],timeout:240000,windowsHide:true,encoding:'utf8',maxBuffer:1024*1024})
 return finishWorker(id,cwd,base,result)
}

// Independently validate the process result and inspect disk before saving any candidate.
export function finishWorker(id:string,cwd:string,base:string,result:{status:number|null,error?:Error,stdout:string}){
 const green=source('sample/write.ts')
 const failure={...empty('tirion','No completed and validated patch'),base,exit:result.status}
 if(result.error||result.status!==0)return failure
 const metadata=parseResult(result.stdout)
 if(!metadata?.session)return failure
 const count=attempts(result.stdout,'worker')
 const candidate=checkCandidate(cwd,green)
 if(candidate.reason)return {...failure,reason:candidate.reason}
 if(git(['rev-parse','HEAD'],cwd)!==base||git(['status','--porcelain'],cwd)!=='M write.ts'||
   git(['diff','--cached','--name-only'],cwd)||git(['diff','--name-only'],cwd)!=='write.ts')return failure
 const diff=git(['diff','--no-ext-diff','--no-textconv','--','write.ts'],cwd)
 save(id,'worker-usage',{attempts:count})
 save(id,'candidate',{text:candidate.text})
 return receipt.parse({...failure,...metadata,ok:true,files:['write.ts'],digest:hash(green),diff,reason:'Exact approved source confirmed'})
}
