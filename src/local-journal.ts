/** Only for local audit jobs. No provider, credential, retry or hosted-mode dependencies.
 * Keep this DB on a local filesystem under the operator's sole control. SHA-256 detects
 * mixups/corruption; this is not authentication against a malicious writer or rollback.
 * Restore/clone/delete of the DB invalidates exactly-once claims across that boundary.
 */
import {byText} from './order.ts'
import {createHash,randomUUID} from 'node:crypto'
import {closeSync,constants,fsyncSync,lstatSync,mkdirSync,openSync,realpathSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {z} from 'zod'

const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const revision=z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const sha=z.string().regex(/^[a-f0-9]{64}$/)
const role=z.enum(['diagnosis','remediation'])
const label=z.string().min(1).max(512).regex(/^[!-~]+$/)
const nativeSession=z.string().min(1).max(256).regex(/^[!-~]+$/)
const iso=z.iso.datetime()
const identity=z.strictObject({v:z.literal(1),jobId:id,revision,measurementDigest:sha,model:label,transport:label})
const op=identity.extend({role,promptDigest:sha,priorReceiptDigest:sha.nullable()})
const intent=op.extend({nonce:z.uuid(),startedAt:iso})
const receipt=z.strictObject({v:z.literal(1),intentDigest:sha,completedAt:iso,sessionId:nativeSession,result:z.json()})
type Op=z.infer<typeof op>
export type LocalRoleBinding={ directory:string; jobId:string; revision:string; measurementDigest:string; role:Op['role']; model:string; transport:string; prompt:string; priorReceiptDigest?:string }

function canonical(value:unknown,depth=0):string{
 if(depth>64)throw Error('Journal data is too deeply nested')
 if(value===null||typeof value==='boolean'||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value)))return JSON.stringify(value)
 if(Array.isArray(value)){
  const fields=[];for(let i=0;i<value.length;i++)fields.push(canonical(value[i],depth+1))
  return '['+fields.join(',')+']'
 }
 if(typeof value!=='object'||(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null))throw Error('Expected plain JSON journal data')
 return '{'+Object.keys(value).sort(byText).map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k],depth+1)).join(',')+'}'
}
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex')
export const journalDigest=(value:unknown)=>hash(canonical(value))
const LIMIT=1_048_576
function pack(data:unknown){
 const body=canonical(data)
 if(Buffer.byteLength(body)>LIMIT)throw Error('Journal record too large')
 return {body,digest:hash(body)}
}
function unpack(row:Record<string,unknown>|undefined):unknown{
 if(!row||typeof row.body!=='string'||Buffer.byteLength(row.body)>LIMIT||hash(row.body)!==row.digest)throw Error('Invalid or missing local journal record')
 const value:unknown=JSON.parse(row.body)
 if(canonical(value)!==row.body)throw Error('Noncanonical local journal record')
 return value
}
function code(error:unknown){return (error as NodeJS.ErrnoException)?.code}
function syncDir(path:string){
 if(process.platform==='win32')return // Windows uses SQLite's native durable VFS, not POSIX directory handles.
 const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY)
 try{fsyncSync(fd)}finally{closeSync(fd)}
}
function privateDir(path:string){
 try{if(lstatSync(path).isDirectory())return;throw Error('Journal path must be a directory')}
 catch(e){if(code(e)!=='ENOENT')throw e}
 const parent=dirname(path);privateDir(parent)
 try{mkdirSync(path,{mode:0o700})}catch(e){if(code(e)!=='EEXIST'||!lstatSync(path).isDirectory())throw e}
 syncDir(parent)
}
function txn<T>(db:DatabaseSync,fn:()=>T):T{
 db.exec('BEGIN IMMEDIATE')
 try{const value=fn();db.exec('COMMIT');return value}
 catch(e){try{db.exec('ROLLBACK')}catch{/* original exception is more useful */}throw e}
}
function safeDir(dir:string){
 const mode=lstatSync(dir)
 if(!mode.isDirectory()||realpathSync(dir)!==dir||(process.platform!=='win32'&&((mode.mode&0o022)!==0||mode.uid!==process.getuid?.())))throw Error('Local journal directory must be owner-controlled')
}
function safeFile(file:string){
 const stat=lstatSync(file)
 if(!stat.isFile()||stat.nlink!==1||(process.platform!=='win32'&&((stat.mode&0o077)!==0||stat.uid!==process.getuid?.())))throw Error('Unsafe local journal file')
}
function pathFor(path:string){
 if(!path||path.includes('\0'))throw Error('A dedicated local journal directory is required')
 const dir=resolve(path);return {dir,file:join(dir,'local-journal.sqlite')}
}
function existing(path:string,allowHotRecovery=false){
 const {dir,file}=pathFor(path)
 try{safeDir(dir);safeFile(file)}catch(e){if(code(e)==='ENOENT')return undefined;throw e}
 // A read/write VFS can roll back a hot SQLite journal after process death. Only
 // the resume existence check opts in; SQL writes remain disabled.
 const db=new DatabaseSync(file,{readOnly:!allowHotRecovery})
 try{db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');return db}
 catch(e){db.close();throw e}
}

// Inspection never opens a writable connection, claims a role or invokes a provider.
export function journalIndex(directory:string){
 const db=existing(directory)
 if(!db)return []
 try{
  return db.prepare("SELECT job_id, body, digest FROM snapshots WHERE name='measurements'").all().flatMap(row=>{
   try{
    const record=z.object({jobId:z.uuid(),revision,value:z.object({rows:z.array(z.object({started:iso})).min(1)})}).parse(unpack(row))
    if(record.jobId!==row.job_id)return []
    return [{id:record.jobId,revision:record.revision,start:record.value.rows[0].started}]
   }catch{return []}
  })
 }finally{db.close()}
}

export function inspectJournal(directory:string,jobId:string,rev:string){
 const db=existing(directory)
 if(!db)throw Error('Missing journal')
 try{
  db.exec('BEGIN')
  const snapshots=new Map<string,unknown>()
  for(const row of db.prepare('SELECT * FROM snapshots WHERE job_id=?').all(jobId)){
   const name=id.parse(row.name)
   snapshots.set(name,snapshotSchema(jobId,rev,name).parse(unpack(row)).value)
  }
  const turns:Verified[]=[]
  for(const name of role.options){
   const row=db.prepare('SELECT * FROM intents WHERE job_id=? AND role=?').get(jobId,name)
   if(!row)continue
   const entry=intent.parse(unpack(row))
   if(entry.jobId!==jobId||entry.revision!==rev||entry.role!==name)throw Error('Unexpected journal identity')
   const {jobId:job,revision:r,model,measurementDigest,transport}=entry
   const {current}=validateState(db,{v:1,jobId:job,revision:r,model,measurementDigest,transport},entry)
   if(!current)throw Error('Missing native intent')
   turns.push(current)
  }
  return {snapshots,turns}
 }finally{db.close()}
}

function openJournal(path:string){
 const {dir,file}=pathFor(path);privateDir(dir);safeDir(dir)
 try{const fd=openSync(file,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL,0o600);closeSync(fd);syncDir(dir)}
 catch(e){if(code(e)!=='EEXIST')throw e}
 safeFile(file)
 const db=new DatabaseSync(file)
 try{
  db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA synchronous=EXTRA; PRAGMA fullfsync=ON')
  txn(db,()=>db.exec(`
   CREATE TABLE IF NOT EXISTS jobs(job_id TEXT PRIMARY KEY,body TEXT NOT NULL,digest TEXT NOT NULL,phase INTEGER NOT NULL CHECK(phase BETWEEN 0 AND 4)) STRICT;
   CREATE TABLE IF NOT EXISTS intents(job_id TEXT NOT NULL REFERENCES jobs,role TEXT NOT NULL CHECK(role IN ('diagnosis','remediation')),body TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(job_id,role)) STRICT;
   CREATE TABLE IF NOT EXISTS receipts(job_id TEXT NOT NULL,role TEXT NOT NULL,session_id TEXT NOT NULL UNIQUE,body TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(job_id,role),FOREIGN KEY(job_id,role) REFERENCES intents(job_id,role)) STRICT;
   CREATE TABLE IF NOT EXISTS snapshots(job_id TEXT NOT NULL,name TEXT NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(job_id,name)) STRICT;
  `))
  return db
 }catch(e){db.close();throw e}
}

function nativeTime(value:unknown,begin:string,end:string){
 if(value===null||typeof value!=='object'||(!('startedAt' in value)&&!('endedAt' in value)))return
 const {startedAt,endedAt}=z.object({startedAt:iso,endedAt:iso}).parse(value)
 if(Date.parse(startedAt)<Date.parse(begin)||Date.parse(endedAt)<Date.parse(startedAt)||Date.parse(endedAt)>Date.parse(end))throw Error('Native receipt outside local intent window')
}
function keyFor(b:LocalRoleBinding){
 const base=identity.parse({v:1,jobId:b.jobId,revision:b.revision,measurementDigest:b.measurementDigest,model:b.model,transport:b.transport})
 if(typeof b.prompt!=='string'||!b.prompt.trim()||Buffer.byteLength(b.prompt)>128*1024)throw Error('Invalid journal prompt')
 const key=op.parse({...base,role:b.role,promptDigest:hash(b.prompt),priorReceiptDigest:b.priorReceiptDigest??null})
 if((key.role==='diagnosis')!==(key.priorReceiptDigest===null))throw Error('Invalid upstream receipt binding')
 return {base,key}
}
type Verified={intent:z.infer<typeof intent>;intentDigest:string;receipt?:z.infer<typeof receipt>;receiptDigest?:string}
function validateState(db:DatabaseSync,base:z.infer<typeof identity>,expected:Op){
 const job=db.prepare('SELECT * FROM jobs WHERE job_id=?').get(base.jobId)
 if(journalDigest(identity.parse(unpack(job)))!==journalDigest(base))throw Error('Stale or mismatched local job identity')
 const phase=z.number().int().min(0).max(4).parse(job?.phase)
 let previous:Verified|undefined,current:Verified|undefined
 for(const [i,name] of role.options.entries()){
  const started=db.prepare('SELECT * FROM intents WHERE job_id=? AND role=?').get(base.jobId,name)
  const ended=db.prepare('SELECT * FROM receipts WHERE job_id=? AND role=?').get(base.jobId,name)
  if(!!started!==(phase>=2*i+1)||!!ended!==(phase>=2*i+2))throw Error('Inconsistent local journal phase')
  if(!started)continue
  const entry=intent.parse(unpack(started))
  const want={...base,role:name,promptDigest:name===expected.role?expected.promptDigest:entry.promptDigest,priorReceiptDigest:previous?.receiptDigest??null}
  if(journalDigest(entry)!==journalDigest({...want,startedAt:entry.startedAt,nonce:entry.nonce}))throw Error('Local intent binding mismatch')
  if(Date.parse(entry.startedAt)>Date.now()||(previous?.receipt&&entry.startedAt<previous.receipt.completedAt))throw Error('Invalid local intent time')
  const verified:Verified={intent:entry,intentDigest:sha.parse(started.digest)}
  if(ended){
   const out=receipt.parse(unpack(ended))
   if(out.intentDigest!==verified.intentDigest||out.completedAt<entry.startedAt||Date.parse(out.completedAt)>Date.now()||
      out.sessionId!==ended.session_id||out.sessionId===previous?.receipt?.sessionId)throw Error('Local receipt binding mismatch')
   nativeTime(out.result,entry.startedAt,out.completedAt)
   verified.receipt=out;verified.receiptDigest=sha.parse(ended.digest)
  }
  if(name===expected.role)current=verified
  previous=verified
 }
 if(expected.role==='remediation'){
  const diagnosis=db.prepare("SELECT digest FROM receipts WHERE job_id=? AND role='diagnosis'").get(base.jobId)
  if(!diagnosis||expected.priorReceiptDigest!==diagnosis.digest)throw Error('Unverified diagnosis handoff')
 }
 return {phase,current}
}
/** A committed intent is never retried, even if process death, parse error or timeout
 * prevented receipt persistence. Each inspector must validate the adapter's native
 * receipt and its attribution; journal session IDs are genuine adapter output, not ours. */
export async function journalRole<T>(binding:LocalRoleBinding,execute:()=>Promise<T>,inspect:(value:unknown)=>{sessionId:string;result:T},options:{readOnly?:boolean}={}):Promise<{result:T;reused:boolean;receiptDigest:string}>{
 const {base,key}=keyFor(binding),db=options.readOnly?existing(binding.directory):openJournal(binding.directory)
 if(!db)throw Error('No local receipt to replay')
 const {jobId}=base,name=key.role,firstPhase=name==='diagnosis'?0:2
 try{
  const prepare=()=>{
   if(!options.readOnly){const j=pack(base);db.prepare('INSERT OR IGNORE INTO jobs VALUES(?,?,?,0)').run(jobId,j.body,j.digest)}
   const {phase,current}=validateState(db,base,key)
   if(current?.receipt&&current.receiptDigest){
    const checked=inspect(current.receipt.result)
    if(checked.sessionId!==current.receipt.sessionId||journalDigest(checked.result)!==journalDigest(current.receipt.result))throw Error('Native receipt did not round-trip')
    return {saved:{result:checked.result,reused:true,receiptDigest:current.receiptDigest}}
   }
   if(options.readOnly||current||phase!==firstPhase)throw Error('Uncertain or missing local role outcome; manual review required; no replay')
   const record=pack({...key,nonce:randomUUID(),startedAt:new Date().toISOString()})
   db.prepare('INSERT INTO intents VALUES(?,?,?,?)').run(jobId,name,record.body,record.digest)
   db.prepare('UPDATE jobs SET phase=? WHERE job_id=?').run(firstPhase+1,jobId)
   return {claim:record.digest}
  }
  let initial:ReturnType<typeof prepare>
  if(options.readOnly){
   db.exec('BEGIN');try{initial=prepare()}finally{db.exec('ROLLBACK')}
  }else initial=txn(db,prepare)
  if(initial.saved)return initial.saved
  const checked=inspect(await execute()),session=nativeSession.parse(checked.sessionId)
  return txn(db,()=>{
   const {phase,current}=validateState(db,base,key)
   if(phase!==firstPhase+1||!current||current.intentDigest!==initial.claim||current.receipt)throw Error('Local intent changed during dispatch')
   if(db.prepare('SELECT 1 FROM receipts WHERE session_id=?').get(session))throw Error('Native session already recorded; no replay')
   const record=receipt.parse({v:1,intentDigest:initial.claim,sessionId:session,completedAt:new Date().toISOString(),result:checked.result})
   if(record.completedAt<current.intent.startedAt)throw Error('Local clock moved backward')
   nativeTime(record.result,current.intent.startedAt,record.completedAt)
   const stamped=pack(record)
   db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(jobId,name,session,stamped.body,stamped.digest)
   db.prepare('UPDATE jobs SET phase=? WHERE job_id=?').run(firstPhase+2,jobId)
   return {result:checked.result,reused:false,receiptDigest:stamped.digest}
  })
 }finally{db.close()}
}

function snapshotSchema(jobId:string,rev:string,name:string){
 return z.strictObject({v:z.literal(1),jobId:z.literal(id.parse(jobId)),name:z.literal(id.parse(name)),revision:z.literal(revision.parse(rev)),value:z.json()})
}
/** A captured measurement makes a job resumable even before its first native intent. */
export function journalHasJob(directory:string,jobId:string,rev:string):boolean{
 const schema=snapshotSchema(jobId,rev,'measurements')
 const db=existing(directory,true);if(!db)return false
 try{
  const measure=db.prepare("SELECT * FROM snapshots WHERE job_id=? AND name='measurements'").get(jobId)
  const job=db.prepare('SELECT * FROM jobs WHERE job_id=?').get(jobId)
  if(measure)schema.parse(unpack(measure))
  if(job){const base=identity.parse(unpack(job));if(base.jobId!==jobId||base.revision!==rev)throw Error('Stale local journal job')}
  return !!measure||!!job
 }finally{db.close()}
}
export function readJournalSnapshot<T>(directory:string,jobId:string,rev:string,name:string,inspect:(value:unknown)=>T):T|undefined{
 const schema=snapshotSchema(jobId,rev,name),db=existing(directory);if(!db)return undefined
 try{
  const row=db.prepare('SELECT * FROM snapshots WHERE job_id=? AND name=?').get(jobId,name)
  return row?inspect(schema.parse(unpack(row)).value):undefined
 }finally{db.close()}
}
/** Only for repeatable local measurements/report calculations: competing producers may
 * calculate, but the first committed value wins. Never use for external dispatch. */
export async function journalSnapshot<T>(directory:string,jobId:string,rev:string,name:string,create:()=>Promise<T>,inspect:(value:unknown)=>T):Promise<T>{
 const schema=snapshotSchema(jobId,rev,name),db=openJournal(directory)
 const load=()=>db.prepare('SELECT * FROM snapshots WHERE job_id=? AND name=?').get(jobId,name)
 const check=(row:Record<string,unknown>)=>inspect(schema.parse(unpack(row)).value)
 try{
  const old=load()
  if(old)return check(old)
  const value=inspect(await create())
  const stored=pack(schema.parse({v:1,jobId,name,revision:rev,value}))
  return txn(db,()=>{
   const winner=load();if(winner)return check(winner)
   db.prepare('INSERT INTO snapshots VALUES(?,?,?,?)').run(jobId,name,stored.body,stored.digest)
   return check(stored)
  })
 }finally{db.close()}
}
