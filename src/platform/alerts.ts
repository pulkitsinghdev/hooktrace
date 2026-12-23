import {all,one,type Database} from './store.ts'
import type {Mailer} from './mail.ts'
import type {Notify} from './delivery.ts'

// Emails the owner at most once an hour per workspace. The message names no customer data.
export function alerts(db:Database,mail:Mailer,origin:string,failed:()=>void):Notify{
 const send=async(space:string,kind:string)=>{
  const found=await db.tx({space},async t=>{
   const row=await one(t,"update ht_space set alerted=now() where id=$1 and alerts and (alerted is null or alerted<now()-interval '1 hour') returning name",space)
   return row?{name:row.name as string,to:(await all(t,"select a.login from ht_member m join ht_account a on a.id=m.actor where m.space=$1 and m.role='owner' and a.verified is not null",space)).map(r=>r.login as string)}:undefined
  })
  for(const to of found?.to??[])await mail({to,subject:'HookTrace: a delivery needs attention',text:`A delivery in "${found!.name}" ${kind==='dead'?'stopped after its last attempt':'has an uncertain outcome and was not retried'}.\n\nReview it at ${origin}\n\nYou get at most one of these messages an hour. Turn them off in workspace settings.`})
 }
 return ({space,kind})=>{send(space,kind).catch(failed)}
}
