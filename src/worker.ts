import {execFileSync,spawnSync} from 'node:child_process'
import {writeFileSync,readFileSync,readdirSync,lstatSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {read,save} from './store.ts'

export function git(args:string[],cwd=process.cwd()){
 return execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000}).trim()
}
export function revision(){
 try{return git(['rev-parse','HEAD'])}catch{return 'unversioned'}
}
export function source(path:string){return readFileSync(path,'utf8').replaceAll('\r\n','\n')}
export function hash(value:string){return createHash('sha256').update(value).digest('hex')}
export const brief='Edit only write.ts. The credits table has id TEXT PRIMARY KEY and units INTEGER. A retry currently credits the same ID twice. Keep the declaration, SQL prefix through ON CONFLICT(id), quotes and formatting unchanged. Replace the update action with the SQLite conflict action that leaves an existing row untouched. No other changes, no commands, no commits. Two distinct IDs must still yield two credits.'
const profile='chatgpt',model='gpt-6.3-astra'
const provider=z.literal('openai_codex')
export const sessionId=z.string().regex(/^sess_[a-zA-Z0-9_-]{4,100}$/)
const price=z.object({billing:z.literal('subscription'),provider_profile:z.literal(profile),provider,model:z.literal(model)})
const evidence=z.object({
 outcome:z.object({status:z.literal('completed')}),exit_code:z.literal(0),provider,effective_model:z.literal(model),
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
export function askTirion(prompt:string){
 const cwd=mkdtempSync(join(tmpdir(),'hooktrace-triage-'))
 try{
   const result=spawnSync('tirion',['--prompt',prompt,'--mode','build','--format','result-json',
     '--build-provider-profile',profile,'--build-base-model',model,'--max-model-requests','1',
     '--access','manual','--deny-tool','*','--no-subagents','--no-memory-auto-save',
     '--prompt-permission-mode','fail-on-ask','--shell-sandbox','required','--timeout','90'],
     {cwd,env:filteredEnv(),shell:false,stdio:['ignore','pipe','ignore'],timeout:100000,windowsHide:true,encoding:'utf8',maxBuffer:1024*1024})
   if(result.error||result.status!==0)throw Error('Triage launch failed')
   return result.stdout
 }finally{rmSync(cwd,{recursive:true,force:true})}
}
export function runWorker(id:string,live:boolean){
 const red=source('fixtures/red.ts'), green=source('sample/write.ts')
 const change='- '+red.trim()+'\n+ '+green.trim()
 if(!live)return receipt.parse({...empty('reference','Checked-in comparison'),ok:true,digest:hash(green),diff:change})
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
 const result=spawnSync('tirion',['--prompt',task,'--mode','build','--format','result-json',
   '--build-provider-profile',profile,'--build-base-model',model,'--max-model-requests','2',
   '--access','workspace','--no-subagents','--no-memory-auto-save',
   '--prompt-permission-mode','fail-on-ask','--shell-sandbox','required'],
   {cwd,env,shell:false,stdio:['ignore','pipe','ignore'],timeout:240000,windowsHide:true,encoding:'utf8',maxBuffer:1024*1024})
 const failure={...empty('tirion','No completed and validated patch'),base,exit:result.status}
 if(result.error||result.status!==0)return failure
 const metadata=parseResult(result.stdout)
 if(!metadata)return failure
 const candidate=checkCandidate(cwd,green)
 if(candidate.reason)return {...failure,reason:candidate.reason}
 save(id,'candidate',{text:candidate.text})
 return receipt.parse({...failure,...metadata,ok:true,files:['write.ts'],digest:hash(green),diff:change,reason:'Exact approved source confirmed'})
}
