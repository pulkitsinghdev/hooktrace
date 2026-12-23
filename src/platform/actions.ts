import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {audit,Fault,hash,one,requireThat,token,type DB} from './store.ts'
import {eligible} from './network.ts'
import {providers,suppliedSecret,validSupplied} from './providers.ts'
import {accept,propose} from './diagnosis.ts'
import {anyLogin} from './accounts.ts'
import type {Limits} from './limits.ts'
import type {Options} from './options.ts'

export const name=z.string().trim().min(1).max(60)
export const uuid=z.uuid()
const tries=z.coerce.number().int().min(1).max(8)
const flag=z.boolean().default(false)
type Context={t:DB,space:string,actor:string,role:string,o:Options,limits:Limits}
type Result={id:string,ref?:string,[key:string]:unknown}
type Action={role:'owner'|'operator',run(c:Context,input:unknown):Promise<Result>}
const act=<T>(role:Action['role'],schema:z.ZodType<T>,run:(c:Context,input:T)=>Promise<Result>):Action=>({role,run:(c,input)=>run(c,schema.parse(input))})
const byId=z.object({id:uuid})
const busy="exists(select 1 from ht_job j where j.space=e.space and j.event=e.id and j.state in ('queued','sending','retry','approval'))"
const cancelFor=(column:'source'|'dest')=>`update ht_job j set state='cancelled' where j.space=$1 and j.state in ('queued','retry','approval') and ${column==='dest'?'j.dest=$2':'exists(select 1 from ht_event e where e.space=j.space and e.id=j.event and e.source=$2)'}`
const closeIncident=(t:DB,space:string,job:string,actor:string,note:string)=>
 t.query("update ht_incident set state='resolved',resolved=now(),actor=$3,note=$4 where space=$1 and job=$2 and state='open'",[space,job,actor,note])
const inbound=(c:Context,id:string,value:string)=>c.o.box.seal(c.space+':in:'+id,Buffer.from(value))
const endpoint=(c:Context,id:string)=>c.o.origin+'/hooks/'+id

export const actions:Record<string,Action>={
 // Sources
 source:act('owner',z.object({name,provider:z.enum(providers).default('generic')}),async(c,i)=>{
  const {t,space}=c,id=randomUUID(),supplied=suppliedSecret(i.provider),secret=token()
  requireThat(!await one(t,'select id from ht_source where space=$1 and deleted is null offset $2',space,c.limits.sources-1),429,'Source limit reached','limit')
  await t.query('insert into ht_source(space,id,name,provider,secret) values($1,$2,$3,$4,$5)',[space,id,i.name,i.provider,supplied?null:inbound(c,id,secret)])
  return {id,endpoint:endpoint(c,id),...(supplied?{next:'secret'}:{secret})}
 }),
 'source-edit':act('owner',z.object({id:uuid,name:name.optional(),suspended:z.boolean().optional()}),async({t,space},i)=>{
  requireThat(await one(t,'update ht_source set name=coalesce($3,name),suspended=coalesce($4,suspended) where space=$1 and id=$2 and deleted is null returning id',space,i.id,i.name??null,i.suspended??null))
  return {id:i.id}
 }),
 // Provider-issued signing secret, entered by the owner.
 secret:act('owner',z.object({id:uuid,secret:z.string().max(200),grace:flag}),async(c,i)=>{
  const s=await one(c.t,'select provider from ht_source where space=$1 and id=$2 and deleted is null',c.space,i.id)
  requireThat(s)
  requireThat(suppliedSecret(s.provider)&&validSupplied(i.secret),422,'Enter the signing secret shown by the provider. It starts with whsec_.','invalid_secret')
  await replaceSecret(c,i.id,i.secret,i.grace)
  return {id:i.id}
 }),
 rotate:act('owner',z.object({id:uuid,grace:flag}),async(c,i)=>{
  const s=await one(c.t,'select provider from ht_source where space=$1 and id=$2 and deleted is null',c.space,i.id)
  requireThat(s)
  requireThat(!suppliedSecret(s.provider),409,'Rotate this secret with the provider, then save the new one here','provider_secret')
  const secret=token()
  await replaceSecret(c,i.id,secret,i.grace)
  return {id:i.id,secret}
 }),
 revoke:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,'update ht_source set secret=null,previous=null,previous_until=null where space=$1 and id=$2 and deleted is null returning id',space,id))
  return {id}
 }),
 'source-delete':act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,'update ht_source set secret=null,previous=null,previous_until=null,deleted=now() where space=$1 and id=$2 and deleted is null returning id',space,id))
  await t.query(cancelFor('source'),[space,id])
  await t.query('update ht_dest set deleted=now(),verified=false where space=$1 and source=$2 and deleted is null',[space,id])
  return {id}
 }),
 // Destinations
 destination:act('owner',z.object({source:uuid,url:z.string().max(512),tries:tries.default(5),name:name.optional(),method:z.enum(['dns','https']).default('dns'),idempotent:flag}),async(c,i)=>{
  const {t,space}=c,url=eligible(i.url,c.o.policy).href,id=randomUUID(),secret=token(),challenge=token()
  requireThat(!await one(t,'select id from ht_dest where space=$1 and deleted is null offset $2',space,c.limits.destinations-1),429,'Destination limit reached','limit')
  requireThat(await one(t,'select id from ht_source where space=$1 and id=$2 and deleted is null',space,i.source))
  await t.query('insert into ht_dest(space,id,source,url,challenge,secret,tries,name,method,idempotent) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
   [space,id,i.source,url,challenge,c.o.box.seal(space+':out:'+id,Buffer.from(secret)),i.tries,i.name??null,i.method,i.idempotent])
  return {id,secret,challenge,method:i.method}
 }),
 'destination-edit':act('owner',z.object({id:uuid,name:name.optional(),tries:tries.optional(),idempotent:z.boolean().optional(),method:z.enum(['dns','https']).optional()}),async({t,space},i)=>{
  // Changing the ownership method requires a new proof before the next send.
  requireThat(await one(t,'update ht_dest set name=coalesce($3,name),tries=coalesce($4,tries),idempotent=coalesce($5,idempotent),verified=verified and ($6::text is null or $6=method),method=coalesce($6,method) where space=$1 and id=$2 and deleted is null returning id',
   space,i.id,i.name??null,i.tries??null,i.idempotent??null,i.method??null))
  return {id:i.id}
 }),
 'destination-rotate':act('owner',byId,async(c,{id})=>{
  const secret=token()
  requireThat(await one(c.t,'update ht_dest set secret=$3 where space=$1 and id=$2 and deleted is null returning id',c.space,id,c.o.box.seal(c.space+':out:'+id,Buffer.from(secret))))
  return {id,secret}
 }),
 'destination-delete':act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,'update ht_dest set deleted=now(),verified=false where space=$1 and id=$2 and deleted is null returning id',space,id))
  await t.query(cancelFor('dest'),[space,id])
  return {id}
 }),
 // The server proves ownership before this runs.
 verify:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,'update ht_dest set verified=true,checked=now() where space=$1 and id=$2 and deleted is null returning id',space,id))
  return {id}
 }),
 pause:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,'update ht_dest set verified=false where space=$1 and id=$2 and deleted is null returning id',space,id))
  return {id}
 }),
 // Events and deliveries
 purge:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,`update ht_event e set body=null where space=$1 and id=$2 and created<now()-interval '7 days' and not ${busy} returning id`,space,id),409,'Payload is newer than seven days or still in use','payload_in_use')
  return {id}
 }),
 erase:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,`update ht_event e set body=null where space=$1 and id=$2 and not ${busy} returning id`,space,id),409,'Cancel active deliveries first','payload_in_use')
  return {id}
 }),
 deliver:act('owner',z.object({event:uuid,destination:uuid}),async({t,space,actor},i)=>{
  const row=await one(t,`insert into ht_job(space,event,dest,requested,approved) select e.space,e.id,d.id,$4,$4 from ht_event e join ht_dest d on d.space=e.space and d.source=e.source
   where e.space=$1 and e.id=$2 and d.id=$3 and e.body is not null and d.verified and d.deleted is null on conflict do nothing returning id`,space,i.event,i.destination,actor)
  requireThat(row,409,'Needs a retained payload, a verified destination and no earlier delivery','delivery_unavailable')
  return {id:row.id}
 }),
 cancel:act('operator',byId,async({t,space,actor},{id})=>{
  // A send in progress cannot be cancelled because its outcome is not known yet.
  requireThat(await one(t,"update ht_job set state='cancelled' where space=$1 and id=$2 and state in ('queued','retry','approval') returning id",space,id),409,'Only waiting deliveries can be cancelled','not_waiting')
  await closeIncident(t,space,id,actor,'Delivery cancelled')
  return {id}
 }),
 // Owners replay directly. Operators ask, and an owner decides. The history records both people.
 replay:act('operator',z.object({id:uuid,acknowledge:flag}),async({t,space,actor,role},i)=>{
  const job=await one(t,'select j.state,j.attempt,e.body is not null as retained,d.verified,d.deleted from ht_job j join ht_event e on e.space=j.space and e.id=j.event join ht_dest d on d.space=j.space and d.id=j.dest where j.space=$1 and j.id=$2 for update of j',space,i.id)
  requireThat(job)
  requireThat(['dead','uncertain','delivered','cancelled'].includes(job.state)&&job.attempt<20&&job.retained&&!job.deleted,409,'Replay unavailable','replay_unavailable')
  requireThat(!['uncertain','delivered'].includes(job.state)||i.acknowledge,409,'The receiver may already have processed this event. Confirm to send it again.','may_repeat')
  const direct=role==='owner'
  await t.query("update ht_job set state=$3,requested=$4,approved=$5,due=now(),deadline=now()+interval '24 hours' where space=$1 and id=$2",[space,i.id,direct?'queued':'approval',actor,direct?actor:null])
  if(!direct)await t.query("insert into ht_incident(space,job,kind) values($1,$2,'approval') on conflict(space,job) where state='open' do nothing",[space,i.id])
  return {id:i.id,state:direct?'queued':'approval'}
 }),
 approve:act('owner',byId,async({t,space,actor},{id})=>{
  requireThat(await one(t,`update ht_job j set state='queued',approved=$3,due=now(),deadline=now()+interval '24 hours' where j.space=$1 and j.id=$2 and state='approval'
   and exists(select 1 from ht_event e where e.space=j.space and e.id=j.event and e.body is not null) returning id`,space,id,actor),409,'Nothing is waiting for approval, or its payload is gone','approval_unavailable')
  return {id}
 }),
 reject:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,"update ht_job set state='dead' where space=$1 and id=$2 and state='approval' returning id",space,id),409,'Nothing is waiting for approval','approval_unavailable')
  return {id}
 }),
 resolve:act('operator',z.object({id:uuid,note:z.string().trim().min(3).max(300)}),async({t,space,actor},i)=>{
  requireThat(await one(t,"update ht_incident set state='resolved',resolved=now(),actor=$3,note=$4 where space=$1 and id=$2 and state='open' returning id",space,i.id,actor,i.note),409,'Incident is already resolved','already_resolved')
  return {id:i.id}
 }),
 // Diagnosis. A person asks, an owner approves, and an operator runs it offline. Nothing here starts a model.
 diagnose:act('operator',byId,async({t,space,actor},{id})=>{
  const task=await propose(t,space,actor,id)
  return {id:task,ref:task}
 }),
 'task-approve':act('owner',byId,async({t,space,actor},{id})=>{
  requireThat(await one(t,"update ht_task set state='approved',approved=$3 where space=$1 and id=$2 and state='proposed' returning id",space,id,actor),409,'Nothing is waiting for approval','approval_unavailable')
  return {id}
 }),
 'task-reject':act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,"update ht_task set state='rejected',ended=now() where space=$1 and id=$2 and state in ('proposed','approved') returning id",space,id),409,'Nothing is waiting for approval','approval_unavailable')
  return {id}
 }),
 'task-receipt':act('operator',z.object({id:uuid,receipt:z.unknown()}),async({t,space},i)=>accept(t,space,i.id,i.receipt)),
 // People and settings
 member:act('owner',z.object({login:z.string().max(254),role:z.enum(['viewer','operator','remove'])}),async({t,space,actor,o,limits},i)=>{
  const member=await one(t,'select a.id,m.role from ht_account a left join ht_member m on m.actor=a.id and m.space=$2 where a.login=$1',anyLogin(o).parse(i.login),space)
  // With public accounts, people join by accepting an invitation.
  requireThat(member&&member.id!==actor&&member.role!=='owner'&&(member.role||o.accounts==='local'&&i.role!=='remove'),404,'Not a member of this workspace','not_member')
  if(i.role==='remove')await t.query("delete from ht_member where space=$1 and actor=$2 and role<>'owner'",[space,member.id])
  else{
   requireThat(member.role||!await one(t,'select actor from ht_member where space=$1 offset $2',space,limits.members-1),429,'Member limit reached','limit')
   await t.query("insert into ht_member values($1,$2,$3) on conflict(space,actor) do update set role=excluded.role where ht_member.role<>'owner'",[space,member.id,i.role])
  }
  return {id:member.id,ref:member.id+' '+i.role}
 }),
 invite:act('owner',z.object({login:z.string().max(254),role:z.enum(['viewer','operator'])}),async({t,space,o,limits},i)=>{
  const login=anyLogin(o).parse(i.login),value=token()
  requireThat(!await one(t,'select 1 as x from ht_member m join ht_account a on a.id=m.actor where m.space=$1 and a.login=$2',space,login),409,'Already a member','already_member')
  requireThat(!await one(t,'select 1 as x from (select actor from ht_member where space=$1 union all select id from ht_invite where space=$1 and login<>$2) p offset $3',space,login,limits.members-1),429,'Member limit reached','limit')
  // The history survives a restart, so the daily limit does too.
  requireThat(!await one(t,"select 1 as x from ht_log where space=$1 and kind='invite' and at>now()-interval '1 day' offset 9",space),429,'You can send 10 invitations a day','invite_limit')
  const row=(await one(t,`insert into ht_invite(space,login,role,digest,expires) values($1,$2,$3,$4,now()+interval '3 days')
   on conflict(space,login) do update set role=excluded.role,digest=excluded.digest,expires=excluded.expires,created=now() returning id`,space,login,i.role,hash(value)))!
  return {id:row.id,link:o.origin+'/#invite='+value,login}
 }),
 uninvite:act('owner',byId,async({t,space},{id})=>{
  requireThat(await one(t,'delete from ht_invite where space=$1 and id=$2 returning id',space,id))
  return {id}
 }),
 settings:act('owner',z.object({name:name.optional(),retention:z.coerce.number().int().min(1).max(30).optional(),alerts:z.boolean().optional()}),async({t,space},i)=>{
  await t.query('update ht_space set name=coalesce($2,name),retention=coalesce($3,retention),alerts=coalesce($4,alerts) where id=$1',[space,i.name??null,i.retention??null,i.alerts??null])
  return {id:space}
 })
}
async function replaceSecret(c:Context,id:string,value:string,grace:boolean){
 await c.t.query("update ht_source set previous=case when $4 then secret end,previous_until=case when $4 and secret is not null then now()+interval '24 hours' end,secret=$3 where space=$1 and id=$2",[c.space,id,inbound(c,id,value),grace])
}
const rank={viewer:0,operator:1,owner:2} as Record<string,number>
export function permitted(action:string,role:string){
 const found=Object.hasOwn(actions,action)?actions[action]:undefined
 requireThat(found,400,'Unknown operation','unknown_operation')
 requireThat(rank[role]>=rank[found.role],403,'Insufficient permission','forbidden')
 return found
}
export async function perform(c:Context,action:string,input:unknown){
 const {ref,...result}=await permitted(action,c.role).run(c,input??{})
 await audit(c.t,c.space,c.actor,action,ref??result.id)
 return result
}
export async function membership(t:DB,space:string,actor:string):Promise<string>{
 const m=await one(t,'select role from ht_member where space=$1 and actor=$2',space,actor)
 if(!m)throw new Fault(403,'Workspace access denied','forbidden')
 return m.role
}
