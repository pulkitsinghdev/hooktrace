import {createServer} from 'node:http'
import {config} from './config.ts'
import {all,one,postgres} from './db.ts'
import {migrations} from './migrations.ts'
import {platform} from './server.ts'
import {Worker,step} from './delivery.ts'
import {alerts} from './alerts.ts'
import {limitedMailer,providerMailer} from './mail.ts'

const log=(entry:Record<string,unknown>)=>console.log(JSON.stringify({at:new Date().toISOString(),...entry}))
async function main(){
 const c=config(process.env),db=postgres({app:c.HOOKTRACE_DATABASE_URL,max:5})
 // Refuse to serve with a role that could ignore row policies, or against an unexpected schema.
 await db.tx({},async t=>{
  const role=await one(t,'select rolsuper or rolbypassrls or rolcreaterole or rolcreatedb as elevated from pg_roles where rolname=session_user')
  const owns=await all(t,"select 1 from pg_class c join pg_roles r on r.oid=c.relowner where c.relname like 'ht_%' and r.rolname=session_user limit 1")
  if(role?.elevated||owns.length)throw Error('The web process must use the restricted hooktrace_web role')
  if((await one(t,'select max(version) as v from ht_version'))?.v!==migrations.length)throw Error('Run the database migration first')
 })
 const policy={self:new URL(c.origin).hostname}
 const mail=limitedMailer(db,providerMailer(process.env)!,c.HOOKTRACE_MAIL_DAILY)
 const notify=alerts(db,mail,c.origin,()=>log({event:'alert_failed'}))
 const worker=new Worker(db,()=>step(db,c.box,policy,undefined,notify))
 const secret=c.TURNSTILE_SECRET_KEY
 const captcha=c.TURNSTILE_SITE_KEY&&secret?{site:c.TURNSTILE_SITE_KEY,check:async(token:string)=>{
  try{
   const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',signal:AbortSignal.timeout(8000),redirect:'error',body:new URLSearchParams({secret,response:token})})
   const result=await r.json() as {success?:boolean,hostname?:string}
   return result.success===true&&(!result.hostname||result.hostname===policy.self)
  }catch{return false}
 }}:undefined
 const started=Date.now()
 const app=platform({db,box:c.box,origin:c.origin,policy,accounts:'email',signup:c.HOOKTRACE_SIGNUP,accessCode:c.HOOKTRACE_ACCESS_CODE,mail,captcha,log,wake:()=>worker.wake(),
  clientIp:c.HOOKTRACE_CLIENT_IP_HEADER,contact:c.HOOKTRACE_CONTACT,limits:{accounts:c.HOOKTRACE_MAX_ACCOUNTS},
  health:()=>({revision:c.RENDER_GIT_COMMIT?.slice(0,12)??null,uptimeSeconds:Math.round((Date.now()-started)/1000),workerLastSuccess:worker.lastSuccess?new Date(worker.lastSuccess).toISOString():null})})
 const server=createServer(app)
 server.requestTimeout=15000;server.headersTimeout=8000;server.maxConnections=500
 server.listen(c.PORT,'0.0.0.0',()=>log({event:'started',port:c.PORT}))
 await worker.start()
 let stopping=false
 const stop=async()=>{
  if(stopping)return
  stopping=true
  server.close();server.closeIdleConnections()
  await worker.stop();await db.close();log({event:'stopped'});process.exit(0)
 }
 process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop())
}
main().catch(e=>{
 // Connection errors can contain host names, so only our own messages are shown.
 log({event:'start_failed',reason:e?.code==='42501'?'The web process must use the restricted hooktrace_web role':e?.code?'database '+e.code:e instanceof Error?e.message:'unknown'})
 process.exit(1)
})
