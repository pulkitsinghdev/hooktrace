import {chmodSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {join,resolve} from 'node:path'
import {all,postgres} from './db.ts'
import {ensureLogin,migrate,version} from './migrations.ts'
import {keyring,rekey,vault} from './store.ts'

// Operator commands that need the database owner. Run them on your own computer, never in the web process.
const command=process.argv[2],owner=process.env.HOOKTRACE_OWNER_URL
const usage='Usage: HOOKTRACE_OWNER_URL=… npm run hosted -- setup | migrate | status | feedback | rekey | check'
async function main(){
 if(!owner||!['setup','migrate','status','feedback','rekey','check'].includes(command))throw Error(usage)
 const db=postgres({app:owner,owner,max:1})
 try{
  if(command==='setup'){
   const dir=resolve('runs/hosted'),file=join(dir,'web.env')
   mkdirSync(dir,{recursive:true,mode:0o700})
   if(existsSync(file))throw Error('runs/hosted/web.env already exists. Use migrate for later releases.')
   const secret=randomBytes(32).toString('hex'),url=new URL(owner)
   await migrate(db);await ensureLogin(db,secret)
   url.username='hooktrace_web';url.password=secret
   writeFileSync(file,'HOOKTRACE_DATABASE_URL='+url.href+'\nHOOKTRACE_MASTER_KEYS=1:'+randomBytes(32).toString('base64')+'\n',{flag:'wx',mode:0o600})
   chmodSync(file,0o600)
   console.log('Schema version',await version(db),'ready. Copy the two values in runs/hosted/web.env to the host\'s secret settings, keep one offline copy of the master key, then delete the file.')
  }
  if(command==='migrate'){await migrate(db);console.log('Schema version',await version(db))}
  if(command==='status')console.log(JSON.stringify(await db.owner(async t=>({
   capacity:(await all(t,'select accounts,events,bytes::float8 as bytes from ht_capacity()'))[0],jobs:await all(t,'select state,count(*)::int as n from ht_job group by state order by state'),
   openIncidents:(await all(t,"select count(*)::int as n from ht_incident where state='open'"))[0].n,mailToday:(await all(t,'select sent from ht_mail where day=current_date'))[0]?.sent??0,
   lastWorker:(await all(t,'select started,seen,stopped from ht_worker order by seen desc limit 1'))[0]??null})),null,2))
  if(command==='feedback')console.log(JSON.stringify(await db.owner(t=>all(t,'select created,message from ht_feedback order by created desc limit 100')),null,2))
  if(command==='rekey'){
   // Keys come from a file so they never appear in shell history. The new key goes first.
   const keys=keyring(readFileSync(resolve(process.env.HOOKTRACE_KEY_FILE??'runs/hosted/master-keys'),'utf8').trim())
   if(keys.length<2)throw Error('List the new key first, then the old key')
   console.log('Re-encrypted values:',await rekey(db,vault(keys)))
  }
  if(command==='check'){
   const problems=await db.owner(t=>all(t,`select 'delivered without an accepted attempt' as problem,count(*)::int as n from ht_job j where state='delivered' and not exists(select 1 from ht_attempt a where a.space=j.space and a.job=j.id and a.result='delivered')
    union all select 'sending without a lease',count(*)::int from ht_job where state='sending' and lease is null
    union all select 'lease overdue by ten minutes',count(*)::int from ht_job where state='sending' and due<now()-interval '10 minutes'
    union all select 'attempt count mismatch',count(*)::int from ht_job j where attempt<>(select count(*) from ht_attempt a where a.space=j.space and a.job=j.id)
    union all select 'stopped delivery without an incident',count(*)::int from ht_job j where state in ('dead','uncertain') and not exists(select 1 from ht_incident i where i.space=j.space and i.job=j.id)
    union all select 'workspace without an owner',count(*)::int from ht_space s where not exists(select 1 from ht_member m where m.space=s.id and m.role='owner')`))
   console.table(problems)
   if(problems.some(p=>p.n>0))process.exitCode=1
  }
 }finally{await db.close()}
}
main().catch(e=>{console.error(e?.code?'Database error '+e.code:e instanceof Error?e.message:usage);process.exitCode=1})
