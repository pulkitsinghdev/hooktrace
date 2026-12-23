import {one,type Database} from './store.ts'

export type Mail={to:string,subject:string,text:string}
export type Mailer=(mail:Mail)=>Promise<void>
type Post=typeof fetch
async function submit(post:Post,url:string,headers:Record<string,string>,body:object){
 const r=await post(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)})
 await r.body?.cancel()
 // Provider responses can echo addresses, so only the status is reported.
 if(!r.ok)throw Error('Email provider returned '+r.status)
}
export function providerMailer(env:Record<string,string|undefined>,post:Post=fetch):Mailer|undefined{
 const from=env.HOOKTRACE_MAIL_FROM
 if(!from)return
 if(env.BREVO_API_KEY)return m=>submit(post,'https://api.brevo.com/v3/smtp/email',{'api-key':env.BREVO_API_KEY!},{sender:{name:'HookTrace',email:from},to:[{email:m.to}],subject:m.subject,textContent:m.text})
 if(env.RESEND_API_KEY)return m=>submit(post,'https://api.resend.com/emails',{authorization:'Bearer '+env.RESEND_API_KEY},{from:'HookTrace <'+from+'>',to:[m.to],subject:m.subject,text:m.text})
}
// The count lives in the database so restarts cannot exceed the provider's free daily allowance.
export function limitedMailer(db:Database,send:Mailer,daily:number):Mailer{
 return async mail=>{
  const ok=await db.tx({},t=>one(t,'insert into ht_mail(sent) values(1) on conflict(day) do update set sent=ht_mail.sent+1 where ht_mail.sent<$1 returning sent',daily))
  if(!ok)throw Error('Daily email allowance reached')
  await send(mail)
 }
}
