import express from 'express'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {all,audit,Fault,hash,one,requireThat} from './store.ts'
import {verified} from './network.ts'
import {authentic,mediaTypes,parse} from './providers.ts'
import {accounts} from './accounts.ts'
import {membership,name,perform,permitted,uuid} from './actions.ts'
import {capacity,countEvent,defaults,limiter,type Limits} from './limits.ts'
import {taskBundle} from './diagnosis.ts'
import {build,publish,shareText,verify,type Report} from '../report/engine.ts'
import {markdown,page} from '../report/export.ts'
import {collect} from '../report/workspace.ts'
import * as views from './views.ts'
import type {Options} from './options.ts'

export {loginName} from './accounts.ts'
export type {Options} from './options.ts'
const turnstile='https://challenges.cloudflare.com'

export function platform(o:Options){
 const app=express(),{db,box,origin}=o,limits:Limits={...defaults,...o.limits},host=new URL(origin).host,dist=o.dist??'dist'
 const secure=origin.startsWith('https:'),room=capacity(db,limits)
 const eventQuota=limiter(90),controlQuota=limiter(90),readQuota=limiter(600),reportQuota=limiter(30),reportHours=limiter(120,3600),invites=limiter(10,86400,5000,'You can send 10 invitations a day','invite_limit'),forged=limiter(1000),wake=o.wake??(()=>{})
 const extra=o.captcha?' '+turnstile:''
 const policy=`default-src 'self'; script-src 'self'${extra}; frame-src${extra||" 'none'"}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`
 const ip=(req:express.Request)=>(o.clientIp&&req.get(o.clientIp))||req.socket.remoteAddress||'unknown'
 app.disable('x-powered-by')
 app.use((req,res,next)=>{
  const id=randomUUID(),start=Date.now()
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Request-Id':id,'Cross-Origin-Opener-Policy':'same-origin','Content-Security-Policy':policy,
   'Permissions-Policy':'camera=(), microphone=(self), geolocation=(), payment=()',...(secure?{'Strict-Transport-Security':'max-age=31536000'}:{})})
  // Only the route template is logged. Paths, bodies, addresses and identities are not.
  if(o.log)res.once('finish',()=>o.log!({event:'request',id,method:req.method,route:req.route?.path?String(req.route.path):'other',status:res.statusCode,ms:Date.now()-start}))
  next()
 })
 // Liveness never reads the database, so checks cannot keep a sleeping database awake.
 app.get('/health',(_req,res)=>res.json({ok:true,...o.health?.()}))
 app.use((req,_res,next)=>{
  requireThat(req.get('host')===host,403,'Unknown host','unknown_host')
  if(!['GET','HEAD'].includes(req.method)&&!req.path.startsWith('/hooks/'))
   requireThat(req.get('origin')===origin&&req.get('X-HookTrace')==='workspace'&&req.is('application/json'),403,'Invalid origin','invalid_origin')
  next()
 })
 let ready=0
 app.get('/ready',async(_req,res)=>{
  if(Date.now()-ready>30000){
   requireThat((await db.tx({},t=>one(t,'select max(version) as v from ht_version')))?.v===2,503,'Database not ready','not_ready')
   ready=Date.now()
  }
  res.json({ok:true})
 })
 app.post('/hooks/:id',express.raw({type:()=>true,inflate:false,limit:limits.payloadBytes}),async(req,res)=>{
  const from=ip(req)
  forged.check(from)
  const refuse=(status=401,message='Signature rejected',code='signature_rejected')=>{forged(from);return new Fault(status,message,code)}
  const media=(req.get('content-type')??'application/octet-stream').split(';')[0].trim().toLowerCase()
  requireThat(mediaTypes.test(media),415,'Unsupported content type','unsupported_media')
  requireThat(Buffer.isBuffer(req.body)&&req.body.length>0,400,'Invalid envelope','invalid_envelope')
  const source=uuid.parse(req.params.id),body:Buffer=req.body
  const s=await db.tx({},t=>one(t,'select space,provider,secret,previous,previous_until>now() as grace from ht_route($1)',source))
  if(!s)throw refuse()
  const envelope=parse(s.provider,{header:n=>req.get(n),body}),open=(v:string)=>box.open(s.space+':in:'+source,v).toString()
  if(!authentic(envelope,[open(s.secret),...(s.previous&&s.grace?[open(s.previous)]:[])])){
   // Forged requests are unauthenticated, so their records are bounded per source and per workspace.
   await db.tx({},t=>t.query('select ht_reject($1,$2)',[s.space,source]))
   throw refuse()
  }
  eventQuota(s.space)
  await room.event()
  const result=await db.tx({space:s.space},async t=>{
   // Lock the source and confirm the key was not rotated, revoked or suspended after the signature check.
   requireThat(await one(t,'select id from ht_source where id=$1 and secret=$2 and not suspended and deleted is null for update',source,s.secret),401,'Signature rejected','signature_rejected')
   const digest=hash(body)
   const prior=await one(t,'select id,digest from ht_event where space=$1 and source=$2 and external=$3',s.space,source,envelope.external)
    // GitHub does not sign its delivery ID, so a captured body under a new ID is treated as the original event.
    ??(envelope.time===undefined?await one(t,'select id,digest from ht_event where space=$1 and source=$2 and digest=$3 order by created limit 1',s.space,source,digest):undefined)
   if(prior){
    const same=prior.digest===digest
    await audit(t,s.space,null,same?'duplicate':'conflicting event ID',prior.id)
    return {status:same?200:409,id:prior.id,message:same?'duplicate':'event ID conflict',digest:prior.digest,deliveries:0}
   }
   await countEvent(t,s.space,body.length,limits)
   const id=randomUUID()
   await t.query('insert into ht_event(space,id,source,external,digest,body,kind,media,bytes) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',[s.space,id,source,envelope.external,digest,box.seal(s.space+':event:'+id,body),envelope.kind||null,media,body.length])
   const deliveries=(await all(t,'insert into ht_job(space,event,dest) select space,$1,id from ht_dest where space=$2 and source=$3 and verified and deleted is null returning id',id,s.space,source)).length
   await audit(t,s.space,null,'event accepted',id)
   return {status:202,id,message:'accepted',digest,deliveries}
  })
  res.status(result.status).json(result)
  if(result.deliveries)wake()
 })
 app.use(express.json({limit:'32kb'}))
 accounts(app,o,room)
 app.use('/workspace',(_req,res,next)=>{readQuota(res.locals.actor);next()})
 app.get('/workspace',async(_req,res)=>{
  const {actor,login}=res.locals
  res.json({login,spaces:await db.tx({actor},t=>all(t,'select s.id,s.name,m.role from ht_space s join ht_member m on m.space=s.id where m.actor=$1 order by s.name',actor))})
 })
 app.post('/workspace',async(req,res)=>{
  const {actor}=res.locals,id=randomUUID(),title=z.object({name}).parse(req.body).name
  await db.tx({space:id,actor},async t=>{
   await t.query('select id from ht_account where id=$1 for update',[actor])
   requireThat(!await one(t,"select space from ht_member where actor=$1 and role='owner' offset $2",actor,limits.spaces-1),429,'Workspace limit reached','limit')
   await t.query('insert into ht_space(id,name) values($1,$2)',[id,title])
   await t.query("insert into ht_member values($1,$2,'owner')",[id,actor])
   await audit(t,id,actor,'workspace created')
  })
  res.json({id})
 })
 app.post('/workspace/feedback',async(req,res)=>{
  controlQuota('feedback:'+res.locals.actor)
  const {message}=z.strictObject({message:z.string().trim().min(5).max(2000)}).parse(req.body)
  await db.tx({},t=>t.query('insert into ht_feedback(actor,message) values($1,$2)',[res.locals.actor,message]))
  res.json({ok:true})
 })
 // Every read resolves membership in the same transaction, under the row policies of that workspace.
 const read=(path:string,run:(t:Parameters<typeof membership>[0],c:{space:string,actor:string,role:string,req:express.Request})=>Promise<unknown>)=>
  app.get('/workspace/:space'+path,async(req,res)=>{
   const space=uuid.parse(req.params.space),{actor}=res.locals
   res.json(await db.tx({space,actor},async t=>run(t,{space,actor,role:await membership(t,space,actor),req})))
  })
 const id=(req:express.Request)=>uuid.parse(req.params.id)
 read('',(t,c)=>views.overview(t,c.space,c.role))
 read('/events',(t,c)=>views.events(t,c.space,views.pageQuery.parse(c.req.query)))
 read('/events/:id',(t,c)=>views.event(t,c.space,c.actor,c.role,id(c.req),box))
 read('/jobs',(t,c)=>views.jobs(t,c.space,views.pageQuery.parse(c.req.query)))
 read('/jobs/:id',(t,c)=>views.job(t,c.space,id(c.req)))
 read('/incidents',(t,c)=>views.incidents(t,c.space,views.pageQuery.parse(c.req.query)))
 read('/incidents/:id',(t,c)=>views.incident(t,c.space,id(c.req)))
 // Reports are computed on request from the records in the window. Fixing from and to gives the same report again.
 const report=async(t:Parameters<typeof membership>[0],c:{space:string,req:express.Request})=>{
  const q=z.object({from:z.iso.datetime({offset:true}).optional(),to:z.iso.datetime({offset:true}).optional(),hours:z.coerce.number().int().min(1).max(168).default(12)}).parse(c.req.query)
  const now=new Date((await one(t,'select now() as at'))!.at),to=q.to?new Date(q.to):now,from=q.from?new Date(q.from):new Date(to.getTime()-q.hours*3600000)
  requireThat(to<=now&&from<to&&to.getTime()-from.getTime()<=7*86400000,422,'Choose a past window of up to seven days','invalid_window')
  reportQuota(c.space);reportHours(c.space)
  return build(await collect(t,box,c.space,{from,to},o.accounts==='email'?'cloud-workspace':'local-workspace'))
 }
 const parts={summary:(r:Report)=>r.summary,metrics:(r:Report)=>r.metrics,timeline:(r:Report)=>r.timeline,handovers:(r:Report)=>r.record.handovers,evidence:(r:Report)=>r.record.facts,ledger:(r:Report)=>r.ledger,comic:(r:Report)=>r.comic,replay:(r:Report)=>r.record.recoveries,
  attention:(r:Report)=>r.attention,briefing:(r:Report)=>r.briefing,verification:verify,manifest:(r:Report)=>r.manifest,public:publish}
 read('/report',report)
 read('/report/:part',async(t,c)=>{
  const part=z.enum(Object.keys(parts) as [keyof typeof parts]).parse(c.req.params.part),r=await report(t,c)
  return {version:1,source:r.record.source,window:r.record.window,[part]:parts[part](r)}
 })
 app.get('/workspace/:space/export/:format',async(req,res)=>{
  const space=uuid.parse(req.params.space),{actor}=res.locals,format=z.enum(['json','markdown','html','public']).parse(req.params.format)
  const r=await db.tx({space,actor},async t=>{await membership(t,space,actor);return report(t,{space,req})})
  const file=(name:string,type:string,body:string)=>res.attachment(name).type(type).send(body)
  if(format==='json')return void file('hooktrace-private.json','application/json',JSON.stringify(r))
  if(format==='markdown')return void file('hooktrace-private.md','text/markdown',markdown(r))
  if(format==='html')return void file('hooktrace-private.html','text/html',page(r))
  const shared=publish(r)
  file('hooktrace-public.json','application/json',JSON.stringify({...shared,shareText:shareText(shared)}))
 })
 read('/tasks',(t,c)=>views.tasks(t,c.space))
 read('/tasks/:id',(t,c)=>taskBundle(t,c.space,id(c.req)))
 read('/usage',(t,c)=>views.usage(t,c.space,limits))
 read('/metrics',(t,c)=>views.metrics(t,c.space,z.coerce.number().int().min(1).max(720).default(24).parse(c.req.query.hours)))
 read('/alerts',(t,c)=>all(t,"select seq::int as seq,at,kind,ref from ht_log where space=$1 and kind in ('dead','uncertain','interrupted send requires reconciliation','retry lifetime expired','signature rejected') order by ht_log.seq desc limit 100",c.space))
 app.post('/workspace/:space/leave',async(req,res)=>{
  const space=uuid.parse(req.params.space),{actor}=res.locals
  await db.tx({space,actor},async t=>{
   requireThat(await membership(t,space,actor)!=='owner',409,'Owners delete the workspace instead','owner_cannot_leave')
   await t.query('delete from ht_member where space=$1 and actor=$2',[space,actor]);await audit(t,space,actor,'left workspace')
  })
  res.json({id:space})
 })
 app.post('/workspace/:space/delete',async(req,res)=>{
  const space=uuid.parse(req.params.space),{actor}=res.locals,typed=z.strictObject({name:z.string()}).parse(req.body).name
  await db.tx({space,actor},async t=>{
   requireThat(await membership(t,space,actor)==='owner',403,'Insufficient permission','forbidden')
   requireThat((await one(t,'select name from ht_space where id=$1',space))?.name===typed,422,'Type the workspace name to confirm','confirm_name')
   requireThat((await one(t,'select ht_drop_space($1,$2) as ok',space,actor))?.ok)
   await audit(t,null,actor,'workspace deleted',space)
  })
  res.json({id:space})
 })
 app.post('/workspace/:space/:action',async(req,res)=>{
  const space=uuid.parse(req.params.space),{actor}=res.locals,action=req.params.action
  const role=await db.tx({space,actor},t=>membership(t,space,actor))
  permitted(action,role)
  controlQuota(space)
  // Invitations reach people outside the service, so the person sending them is limited across workspaces.
  if(action==='invite'&&o.accounts==='email')invites(actor)
  if(action==='verify'){
   const dest=await db.tx({space,actor},t=>one(t,'select url,challenge,method from ht_dest where space=$1 and id=$2 and deleted is null',space,uuid.parse(req.body?.id)))
   requireThat(dest)
   requireThat(await verified(dest as {url:string,challenge:string,method:'dns'|'https'},o.policy,o.dns),422,dest.method==='dns'?'Ownership record not found. DNS changes can take a few minutes.':'Ownership file not found at the expected address.','ownership_unproven')
  }
  const result=await db.tx({space,actor},async t=>{
   // Membership is read again so a role removed meanwhile cannot finish the change.
   const now=await membership(t,space,actor)
   permitted(action,now)
   return perform({t,space,actor,role:now,o,limits},action,req.body)
  })
  if(action==='invite'&&o.accounts==='email'){
   let emailed=false
   try{
    await o.mail?.({to:String(result.login),subject:'You are invited to a HookTrace workspace',text:'Someone invited you to join their HookTrace workspace. Create an account or sign in with this email address, then open:\n\n'+result.link+'\n\nThe link works for three days. If you do not know the sender, ignore this message.'})
    emailed=!!o.mail
   }catch{/* the owner can still copy the link */}
   Object.assign(result,{emailed})
  }
  res.json(result)
  if(['approve','replay','verify','deliver'].includes(action))wake()
 })
 app.get(['/','/index.html'],(_req,res)=>res.type('html').send(readFileSync(join(dist,'index.html'),'utf8').replace('<head>','<head><meta name="hooktrace-service" content="workspace">')))
 app.use(express.static(dist,{index:false,setHeaders:(res,path)=>{if(/[\\/]assets[\\/]/.test(path))res.setHeader('Cache-Control','public, max-age=31536000, immutable')}}))
 app.use(()=>{throw new Fault(404,'Not found','not_found')})
 const failure:express.ErrorRequestHandler=(err,_req,res,_next)=>{
  if(res.headersSent)return _next(err)
  const status=err instanceof Fault?err.status:err instanceof z.ZodError?400:[400,413,415].includes(err.status)?err.status:500
  // Only the class and database code are logged. Messages can contain customer data.
  if(status===500)console.error(JSON.stringify({event:'platform_error',id:res.get('X-Request-Id'),type:err?.name,code:err?.code}))
  if(status===429||status===503)res.set('Retry-After','60')
  res.status(status).json({error:err instanceof Fault?err.message:status===413?'Body too large':status===500?'Request unavailable':'Check the submitted values',
   code:err instanceof Fault?err.code??'unavailable':status===413?'too_large':status===500?'internal':'invalid_request',
   ...(err instanceof z.ZodError?{fields:[...new Set(err.issues.map(i=>i.path.join('.')).filter(Boolean))]}:{})})
 }
 app.use(failure)
 return app
}
