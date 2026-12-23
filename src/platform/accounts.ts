import type {Express,Request,Response} from 'express'
import {z} from 'zod'
import {all,audit,equal,Fault,hash,one,password,passwordMatches,requireThat,token,type DB} from './store.ts'
import {loginPattern} from './login.ts'
import {limiter,type capacity} from './limits.ts'
import type {Options} from './options.ts'

export const loginName=z.string().trim().regex(new RegExp('^'+loginPattern+'$')).toLowerCase()
const email=z.string().trim().max(254).toLowerCase().pipe(z.email())
const secret=z.string().min(12).max(128)
const digest64=z.string().regex(/^[a-f0-9]{64}$/)
export const anyLogin=(o:Options)=>o.accounts==='email'?email:loginName
const ms=28800000

export function accounts(app:Express,o:Options,room:ReturnType<typeof capacity>){
 const {db}=o,secure=o.origin.startsWith('https:'),cookie=secure?'__Host-ht_session':'ht_local_session'
 const perIp=limiter(20),signups=limiter(10,3600),perLogin=limiter(10,900),mails=limiter(4,3600)
 const name=anyLogin(o)
 const ip=(req:Request)=>(o.clientIp&&req.get(o.clientIp))||req.socket.remoteAddress||'unknown'
 const settings={httpOnly:true,sameSite:'strict',secure,path:'/'} as const
 const open=async(t:DB,actor:string,kind:string)=>{
  const value=token()
  await t.query('delete from ht_session where expires<=now() or digest in (select digest from ht_session where actor=$1 order by created desc offset 4)',[actor])
  await t.query("insert into ht_session(digest,actor,expires) values($1,$2,now()+interval '8 hours')",[hash(value),actor])
  await audit(t,null,actor,kind)
  return value
 }
 const enter=(res:Response,value:string)=>res.cookie(cookie,value,{...settings,maxAge:ms}).json({ok:true})
 const issue=async(t:DB,actor:string,kind:'verify'|'reset')=>{
  const value=token()
  await t.query('delete from ht_token where actor=$1 and kind=$2',[actor,kind])
  await t.query("insert into ht_token(digest,actor,kind,expires) values($1,$2,$3,now()+interval '1 hour')",[hash(value),actor,kind])
  return value
 }
 const post=async(to:string,subject:string,text:string)=>{
  requireThat(o.mail,503,'Email is not configured','mail_unavailable')
  try{await o.mail({to,subject,text})}
  catch{throw new Fault(503,'Email could not be sent. Try again later.','mail_unavailable')}
 }
 const footer='\n\nIf you did not ask for this, ignore this message. Nothing changes without the link.\n\nHookTrace beta · '+o.origin
 const verifyMail=(to:string,value:string)=>post(to,'Verify your HookTrace email','Open this link within one hour, then enter the password you chose:\n\n'+o.origin+'/#verify='+value+footer)

 app.get('/config',(_req,res)=>res.json({accounts:o.accounts,signup:o.signup??'open',accessCode:!!o.accessCode,captcha:o.captcha?.site??null,contact:o.contact??null}))
 app.post('/account/register',async(req,res)=>{
  perIp(ip(req))
  const a=z.strictObject({login:name,password:secret,terms:z.boolean().optional(),captcha:z.string().max(4096).optional(),code:z.string().max(200).optional()}).parse(req.body)
  requireThat((o.signup??'open')==='open',403,'Registration is closed','signup_closed')
  requireThat(!o.accessCode||equal(hash(a.code??''),hash(o.accessCode)),403,'Enter a valid access code','access_code')
  if(o.accounts==='email'){
   requireThat(a.terms===true,422,'Accept the terms and acceptable use policy','terms_required')
   signups(ip(req));mails(a.login)
  }
  requireThat(!o.captcha||a.captcha&&await o.captcha.check(a.captcha),403,'Complete the verification challenge','captcha')
  await room.signup()
  const salt=token(),verifier=await password(a.password,salt)
  const made=await db.tx({},async t=>{
   const row=await one(t,'insert into ht_account(login,salt,verifier,verified,terms) values($1,$2,$3,case when $4 then now() end,case when $5 then now() end) on conflict do nothing returning id',a.login,salt,verifier,o.accounts==='local',!!a.terms)
   if(!row)return
   await audit(t,null,row.id,'registered')
   return o.accounts==='local'?{session:await open(t,row.id,'signed in')}:{verify:await issue(t,row.id,'verify')}
  })
  if(o.accounts==='local'){
   requireThat(made?.session,409,'Account unavailable','login_taken')
   return void enter(res,made.session)
  }
  // The response is the same for new and existing addresses. Only the mailbox owner learns which it was.
  if(made?.verify)await verifyMail(a.login,made.verify)
  else{
   const again=await db.tx({},async t=>{
    const user=await one(t,'select id,verified from ht_account where login=$1',a.login)
    return user&&!user.verified?issue(t,user.id,'verify'):undefined
   })
   if(again)await verifyMail(a.login,again)
   else await post(a.login,'You already have a HookTrace account','Someone tried to register with this address. Sign in, or reset your password here:\n\n'+o.origin+'/#forgot'+footer)
  }
  res.status(202).json({ok:true,next:'email'})
 })
 app.post('/account/login',async(req,res)=>{
  perIp(ip(req))
  const a=z.strictObject({login:name,password:secret}).parse(req.body)
  perLogin.check(a.login)
  const user=await db.tx({},t=>one(t,'select * from ht_account where login=$1',a.login))
  const ok=await passwordMatches(a.password,user?.salt??token(),user?.verifier??'n15:'+token()+token())
  if(!user||!ok){perLogin(a.login);throw new Fault(401,'Invalid sign-in','invalid_sign_in')}
  requireThat(o.accounts==='local'||user.verified,403,'Verify your email first','unverified')
  enter(res,await db.tx({},t=>open(t,user.id,'signed in')))
 })
 if(o.accounts==='email'){
  // Verification needs the mailbox and the password, so nobody can pre-register an address for its real owner.
  app.post('/account/verify',async(req,res)=>{
   perIp(ip(req))
   const a=z.strictObject({token:digest64,password:secret}).parse(req.body)
   const user=await db.tx({},t=>one(t,"select a.* from ht_token k join ht_account a on a.id=k.actor where k.digest=$1 and k.kind='verify' and k.expires>now()",hash(a.token)))
   requireThat(user,410,'This link has expired. Request a new one.','link_expired')
   perLogin.check(user.login)
   if(!await passwordMatches(a.password,user.salt,user.verifier)){perLogin(user.login);throw new Fault(401,'That is not the password chosen at registration. Reset it to continue.','invalid_sign_in')}
   enter(res,await db.tx({},async t=>{
    requireThat(await one(t,"delete from ht_token where digest=$1 and kind='verify' returning actor",hash(a.token)),410,'This link has expired. Request a new one.','link_expired')
    await t.query('update ht_account set verified=coalesce(verified,now()) where id=$1',[user.id])
    await audit(t,null,user.id,'email verified')
    return open(t,user.id,'signed in')
   }))
  })
  app.post(['/account/resend','/account/forgot'],async(req,res)=>{
   perIp(ip(req))
   const a=z.strictObject({login:name}).parse(req.body),reset=req.path.endsWith('forgot')
   mails(a.login)
   const value=await db.tx({},async t=>{
    const user=await one(t,'select id,verified from ht_account where login=$1',a.login)
    return user&&(reset||!user.verified)?issue(t,user.id,reset?'reset':'verify'):undefined
   })
   // Delivery failures are logged, not returned, because a failure would reveal that the address exists.
   if(value)void(reset?post(a.login,'Reset your HookTrace password','Open this link within one hour to choose a new password:\n\n'+o.origin+'/#reset='+value+footer):verifyMail(a.login,value))
    .catch(()=>o.log?.({event:'mail_failed'}))
   res.status(202).json({ok:true,next:'email'})
  })
  app.post('/account/reset',async(req,res)=>{
   perIp(ip(req))
   const a=z.strictObject({token:digest64,password:secret}).parse(req.body)
   requireThat(await db.tx({},t=>one(t,"select 1 as ok from ht_token where digest=$1 and kind='reset' and expires>now()",hash(a.token))),410,'This link has expired. Request a new one.','link_expired')
   const salt=token(),verifier=await password(a.password,salt)
   enter(res,await db.tx({},async t=>{
    const used=await one(t,"delete from ht_token where digest=$1 and kind='reset' and expires>now() returning actor",hash(a.token))
    requireThat(used,410,'This link has expired. Request a new one.','link_expired')
    await t.query('update ht_account set salt=$2,verifier=$3,verified=coalesce(verified,now()) where id=$1',[used.actor,salt,verifier])
    await t.query('delete from ht_session where actor=$1',[used.actor]);await t.query('delete from ht_token where actor=$1',[used.actor])
    await audit(t,null,used.actor,'password reset')
    return open(t,used.actor,'signed in')
   }))
  })
 }
 app.use('/workspace',async(req,res,next)=>{
  const value=req.headers.cookie?.split('; ').find(c=>c.startsWith(cookie+'='))?.slice(cookie.length+1)??''
  const digest=hash(/^[a-f0-9]{64}$/.test(value)?value:'')
  const session=await db.tx({},t=>one(t,'select actor,login from ht_session join ht_account on actor=id where digest=$1 and expires>now()',digest))
  requireThat(session,401,'Sign in required','sign_in')
  Object.assign(res.locals,{actor:session.actor,login:session.login,digest})
  next()
 })
 app.post('/workspace/logout',async(_req,res)=>{
  await db.tx({},async t=>{await t.query('delete from ht_session where digest=$1',[res.locals.digest]);await audit(t,null,res.locals.actor,'signed out')})
  res.clearCookie(cookie,settings).json({ok:true})
 })
 const confirm=async(req:Request,res:Response,value:string)=>{
  perIp(ip(req));perLogin.check(res.locals.login)
  const user=(await db.tx({},t=>one(t,'select * from ht_account where id=$1',res.locals.actor)))!
  if(!await passwordMatches(value,user.salt,user.verifier)){perLogin(res.locals.login);throw new Fault(403,'Password does not match','invalid_password')}
 }
 app.post('/workspace/account/password',async(req,res)=>{
  const a=z.strictObject({current:secret,password:secret}).parse(req.body)
  await confirm(req,res,a.current)
  const salt=token(),verifier=await password(a.password,salt)
  await db.tx({},async t=>{
   await t.query('update ht_account set salt=$2,verifier=$3 where id=$1',[res.locals.actor,salt,verifier])
   await t.query('delete from ht_session where actor=$1 and digest<>$2',[res.locals.actor,res.locals.digest])
   await audit(t,null,res.locals.actor,'password changed')
  })
  res.json({ok:true})
 })
 app.post('/workspace/account/delete',async(req,res)=>{
  await confirm(req,res,z.strictObject({password:secret}).parse(req.body).password)
  await db.tx({actor:res.locals.actor},t=>t.query('select ht_drop_account($1)',[res.locals.actor]))
  res.clearCookie(cookie,settings).json({ok:true})
 })
 app.get('/workspace/account/export',async(_req,res)=>{
  const {actor}=res.locals
  res.attachment('hooktrace-account.json').json(await db.tx({actor},async t=>({
   account:await one(t,'select login,created,verified,terms from ht_account where id=$1',actor),
   workspaces:await all(t,'select s.id,s.name,m.role from ht_space s join ht_member m on m.space=s.id where m.actor=$1',actor)})))
 })
 app.post('/workspace/accept',async(req,res)=>{
  const a=z.strictObject({token:digest64}).parse(req.body)
  const row=await db.tx({actor:res.locals.actor},t=>one(t,'select ht_accept($1,$2) as id',hash(a.token),res.locals.actor))
  requireThat(row?.id,410,'This invitation has expired or was sent to another account','invitation_unavailable')
  res.json({id:row.id})
 })
}
