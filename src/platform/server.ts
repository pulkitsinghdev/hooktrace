import express from 'express'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import type {PGlite} from '@electric-sql/pglite'
import {z} from 'zod'
import {all,audit,equal,Fault,hash,mac,one,password,requireThat,token,vault,type DB,type Vault} from './store.ts'
import {eligible,verified} from './delivery.ts'
import {loginPattern} from './login.ts'

export const loginName=z.string().trim().regex(new RegExp('^'+loginPattern+'$')).toLowerCase()
const name=z.string().trim().min(1).max(60)
const uuid=z.uuid()
const credentials=z.strictObject({login:loginName,password:z.string().min(12).max(128)})
function limiter(max:number){
 const buckets=new Map<string,number>()
 let until=0
 return (key:string)=>{
  if(Date.now()>=until){buckets.clear();until=Date.now()+60000}
  const n=buckets.get(key)??0
  requireThat(n<max&&(n>0||buckets.size<2000),429,'Rate limit reached')
  buckets.set(key,n+1)
 }
}
async function membership(t:DB,space:string,actor:string){
 const m=await one(t,'select role from ht_member where space=$1 and actor=$2',space,actor)
 requireThat(m,403,'Workspace access denied')
 return m.role
}
// Forged requests are unauthenticated, so their records are bounded per source and per workspace.
async function recordRejection(db:PGlite,space:string,source:string){
 const recent=(t:DB)=>one(t,"select seq from ht_log where space=$1 and ref=$2 and kind='signature rejected' and at>now()-interval '1 hour' limit 1",space,source)
 if(await recent(db))return
 await db.transaction(async t=>{
  await t.query('select id from ht_space where id=$1 for update',[space])
  if(await recent(t))return
  await audit(t,space,null,'signature rejected',source)
  await t.query("delete from ht_log where space=$1 and kind='signature rejected' and seq not in (select seq from ht_log where space=$1 and kind='signature rejected' order by seq desc limit 500)",[space])
 })
}
async function inbox(t:DB,space:string,actor:string){
 const role=await membership(t,space,actor)
 const get=(sql:string)=>all(t,sql,space)
 return {role,
 members:await get('select login,role from ht_member join ht_account on actor=id where space=$1'),
 sources:await get('select id,name, secret is not null as enabled from ht_source where space=$1'),
 destinations:await get('select id,source,url,challenge,verified,tries from ht_dest where space=$1'),
 events:await get('select id,source,external,digest,created,body is not null as retained from ht_event where space=$1 order by created desc limit 100'),
 jobs:await get('select id,event,dest,state,attempt,due from ht_job where space=$1 order by due desc limit 100'),
 attempts:await get('select job,n,started,finished,code,ms,result from ht_attempt where space=$1 order by started desc limit 200'),
 history:await get('select seq,kind,actor,ref,at from ht_log where space=$1 order by seq desc limit 200')}
}

export function platform(db:PGlite,key:Buffer,origin:string,allowed:string[]){
 const app=express(),box=vault(key),authLimit=limiter(20),eventQuota=limiter(90),controlQuota=limiter(90),globalLimit=limiter(600)
 app.disable('x-powered-by')
 app.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"})
  requireThat('http://'+req.get('host')===origin,403,'Local host required')
  // Webhook posts are unauthenticated until their signature is checked, so they never spend shared quotas here.
  if(req.method!=='POST'||!req.path.startsWith('/hooks/'))globalLimit('all')
  if(req.method!=='GET'&&!req.path.startsWith('/hooks/'))
   requireThat(req.get('origin')===origin&&req.get('X-HookTrace')==='workspace'&&req.is('application/json'),403,'Invalid origin')
  next()
 })
 app.get('/health',async(_req,res)=>{await db.query('select version from ht_version');res.json({ok:true})})
 app.post('/hooks/:id',express.raw({type:()=>true,inflate:false,limit:'64kb'}),async(req,res)=>{
  const source=uuid.parse(req.params.id)
  const ts=req.get('ht-time')??'',external=req.get('ht-id')??'',sig=req.get('ht-signature')??''
  requireThat(Buffer.isBuffer(req.body)&&req.body.length>0&&/^[A-Za-z0-9_-]{1,96}$/.test(external)&&/^\d{10}$/.test(ts),400,'Invalid envelope')
  const s=await one(db,'select space,secret from ht_source where id=$1',source)
  requireThat(s?.secret,401,'Signature rejected')
  const secret=box.open(s.space+':in:'+source,s.secret).toString()
  if(Math.abs(Date.now()/1000-Number(ts))>300||!equal(sig,mac(secret,ts,external,req.body))){
   await recordRejection(db,s.space,source)
   throw new Fault(401,'Signature rejected')
  }
  eventQuota(s.space)
  const result=await db.transaction(async t=>{
   // Lock the source and confirm the key was not rotated or revoked after the signature check.
   if(!await one(t,'select id from ht_source where id=$1 and secret=$2 for update',source,s.secret))return null
   const digest=hash(req.body)
   const prior=await one(t,'select id,digest from ht_event where space=$1 and source=$2 and external=$3',s.space,source,external)
   if(prior){
    const same=prior.digest===digest
    await audit(t,s.space,null,same?'duplicate':'conflicting event ID',prior.id)
    return {status:same?200:409,id:prior.id,message:same?'duplicate':'event ID conflict'}
   }
   requireThat(!await one(t,"select id from ht_event where space=$1 and body is not null offset 999",s.space),429,'Retention quota reached')
   const id=randomUUID()
   await t.query('insert into ht_event(space,id,source,external,digest,body) values($1,$2,$3,$4,$5,$6)',[s.space,id,source,external,digest,box.seal(s.space+':event:'+id,req.body)])
   await t.query('insert into ht_job(space,event,dest) select space,$1,id from ht_dest where space=$2 and source=$3 and verified',[id,s.space,source])
   await audit(t,s.space,null,'event accepted',id)
   return {status:202,id,message:'accepted'}
  })
  requireThat(result,401,'Signature rejected')
  res.status(result.status).json(result)
 })
 app.use(express.json({limit:'4kb'}))
 app.post('/account/:action',async(req,res)=>{
  authLimit(req.ip??'local')
  const a=credentials.parse(req.body),create=z.enum(['register','login']).parse(req.params.action)==='register'
  const user=await one(db,'select * from ht_account where login=$1',a.login)
  const salt=user?.salt??token(),proof=await password(a.password,salt),session=token()
  if(!create)requireThat(user&&equal(proof,user.verifier),401,'Invalid sign-in')
  await db.transaction(async t=>{
   if(create)requireThat(!await one(t,'select id from ht_account offset 99'),429,'Account quota reached')
   const account=create?await one(t,'insert into ht_account(login,salt,verifier) values($1,$2,$3) on conflict do nothing returning id',a.login,salt,proof):user
   requireThat(account,409,'Account unavailable')
   await t.query('delete from ht_session where expires<=now() or actor=$1',[account.id])
   await t.query("insert into ht_session values($1,$2,now()+interval '8 hours')",[hash(session),account.id])
   await audit(t,null,account.id,create?'registered':'signed in')
  })
  res.cookie('ht_session',session,{httpOnly:true,sameSite:'strict',path:'/workspace',maxAge:28800000}).json({ok:true})
 })
 app.use('/workspace',async(req,res,next)=>{
  const digest=hash(req.headers.cookie?.match(/(?:^|; )ht_session=([a-f0-9]{64})(?:;|$)/)?.[1]??'')
  const session=await one(db,'select actor,login from ht_session join ht_account on actor=id where digest=$1 and expires>now()',digest)
  requireThat(session,401,'Sign in required')
  res.locals.actor=session.actor
  res.locals.login=session.login
  next()
 })
 app.get('/workspace',async(_req,res)=>res.json({login:res.locals.login,spaces:await all(db,'select id,name,role from ht_space join ht_member on space=id where actor=$1 order by name',res.locals.actor)}))
 app.post('/workspace/logout',async(_req,res)=>{
  await db.query('delete from ht_session where actor=$1',[res.locals.actor])
  await audit(db,null,res.locals.actor,'signed out');res.json({ok:true})
 })
 app.post('/workspace',async(req,res)=>{
  const actor=res.locals.actor
  res.json(await db.transaction(async t=>{
   requireThat(!await one(t,"select space from ht_member where actor=$1 and role='owner' offset 9",actor),429,'Workspace limit')
   const s=await one(t,'insert into ht_space(name) values($1) returning id',name.parse(req.body.name))
   requireThat(s)
   await t.query("insert into ht_member values($1,$2,'owner')",[s.id,actor])
   await audit(t,s.id,actor,'workspace created')
   return s
  }))
 })
 app.get('/workspace/:space/alerts',async(req,res)=>{
  const space=uuid.parse(req.params.space)
  await membership(db,space,res.locals.actor)
  res.json(await all(db,"select seq,at,kind,ref from ht_log where space=$1 and kind in ('dead','uncertain','interrupted send requires reconciliation','signature rejected') order by seq desc limit 100",space))
 })
 app.get('/workspace/:space',async(req,res)=>res.json(await db.transaction(t=>inbox(t,uuid.parse(req.params.space),res.locals.actor))))
 app.post('/workspace/:space/:action',async(req,res)=>{
  const space=uuid.parse(req.params.space),actor=res.locals.actor,action=req.params.action
  const role=await membership(db,space,actor)
  requireThat(role==='owner'||(role==='operator'&&action==='replay'),403,'Insufficient permission')
  controlQuota(space)
  if(action==='verify'){
   const dest=await one(db,'select * from ht_dest where space=$1 and id=$2',space,uuid.parse(req.body.id))
   requireThat(dest)
   requireThat(await verified(dest.url,dest.challenge,allowed),422,'Check ownership TXT and approved host')
  }
  res.json(await db.transaction(async t=>{
   requireThat(await membership(t,space,actor)===role,403)
   const result=await change(t,space,actor,action,req.body,box,allowed)
   await audit(t,space,actor,action,result.id)
   return result
  }))
 })
 app.get(['/', '/index.html'],(_req,res)=>res.type('html').send(readFileSync('dist/index.html','utf8').replace('<head>','<head><meta name="hooktrace-service" content="workspace">')))
 app.use(express.static('dist',{index:false}))
 const failure:express.ErrorRequestHandler=(err,_req,res,_next)=>{
  if(res.headersSent)return _next(err)
  const status=err instanceof Fault?err.status:err instanceof z.ZodError?400:err.status===413?413:err.status===400?400:500
  if(status===500)console.error(JSON.stringify({event:'platform_error',status}))
  res.status(status).json({error:err instanceof Fault?err.message:status===413?'Body too large':'Request unavailable'})
 }
 app.use(failure)
 return app
}

async function change(t:DB,space:string,actor:string,action:string,input:Record<string,unknown>,box:Vault,allowed:string[]){
 const id=['source','destination'].includes(action)?randomUUID():action==='member'?undefined:uuid.parse(input.id)
 if(action==='member'){
  const member=await one(t,'select id from ht_account where login=$1',loginName.parse(input.login))
  requireThat(member&&member.id!==actor)
  const role=z.enum(['viewer','operator','remove']).parse(input.role)
  if(role==='remove')await t.query("delete from ht_member where space=$1 and actor=$2 and role<>'owner'",[space,member.id])
  else{
   requireThat(!await one(t,'select actor from ht_member where space=$1 offset 24',space),429,'Member limit')
   await t.query("insert into ht_member values($1,$2,$3) on conflict(space,actor) do update set role=excluded.role where ht_member.role<>'owner'",[space,member.id,role])
  }
  return {id:member.id+' '+role}
 }
 requireThat(id)
 const secret=token()
 if(action==='source'){
  requireThat(!await one(t,'select id from ht_source where space=$1 offset 19',space),429,'Source limit')
  await t.query('insert into ht_source values($1,$2,$3,$4)',[space,id,name.parse(input.name),box.seal(space+':in:'+id,Buffer.from(secret))])
  return {id,secret}
 }
 if(action==='rotate'||action==='revoke'){
  const encrypted=action==='rotate'?box.seal(space+':in:'+id,Buffer.from(secret)):null
  requireThat(await one(t,'update ht_source set secret=$3 where space=$1 and id=$2 returning id',space,id,encrypted))
  return encrypted?{id,secret}:{id}
 }
 if(action==='purge'){
  requireThat(await one(t,`update ht_event set body=null where space=$1 and id=$2 and created<now()-interval '7 days'
   and not exists(select 1 from ht_job where space=$1 and event=$2 and state in ('queued','sending','retry','approval')) returning id`,space,id))
  return {id}
 }
 if(action==='destination'){
  const url=eligible(z.string().max(512).parse(input.url),allowed).href
  requireThat(!await one(t,'select id from ht_dest where space=$1 offset 9',space),429,'Destination limit')
  requireThat(await one(t,'select id from ht_source where space=$1 and id=$2',space,uuid.parse(input.source)))
  await t.query('insert into ht_dest(space,id,source,url,challenge,secret,tries) values($1,$2,$3,$4,$5,$6,$7)',[space,id,input.source,url,token(),box.seal(space+':out:'+id,Buffer.from(secret)),z.coerce.number().int().min(1).max(5).parse(input.tries)])
  return {id,secret}
 }
 if(action==='verify'||action==='pause'){
  requireThat(await one(t,'update ht_dest set verified=$3 where space=$1 and id=$2 returning id',space,id,action==='verify'))
 }else if(action==='erase'){
  requireThat(await one(t,"update ht_event set body=null where space=$1 and id=$2 and not exists(select 1 from ht_job where space=$1 and event=$2 and state in ('queued','sending','retry','approval')) returning id",space,id))
 }else if(action==='replay'){
  requireThat((await membership(t,space,actor))==='operator',403,'An operator must request replay')
  requireThat(await one(t,"update ht_job set state='approval',requested=$3 where space=$1 and id=$2 and state in ('dead','uncertain') and attempt<10 returning id",space,id,actor),409,'Replay unavailable')
 }else if(action==='approve'||action==='reject'){
  requireThat(await one(t,`update ht_job j set state=$4,due=now() where j.space=$1 and j.id=$2 and state='approval'
   and (requested<>$3 or $4='dead') and exists(select 1 from ht_event e where e.space=j.space and e.id=j.event and e.body is not null) returning id`,space,id,actor,action==='approve'?'queued':'dead'),409,'Requires retained content and independent approval')
 }else throw new Fault(400,'Unknown operation')
 return {id}
}
