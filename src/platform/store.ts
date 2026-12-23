import {PGlite,type Transaction} from '@electric-sql/pglite'
import {createHash,createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual,scrypt} from 'node:crypto'
import {promisify} from 'node:util'

export type DB=Pick<Transaction,'query'>
export const all=async(db:DB,sql:string,...values:unknown[])=>(await db.query<Record<string,string>>(sql,values)).rows
export const one=async(db:DB,sql:string,...values:unknown[])=> (await all(db,sql,...values))[0] as Record<string,string>|undefined
export class Fault extends Error{
 status:number
 constructor(status:number,message:string){super(message);this.status=status}
}
export function requireThat(value:unknown,status=404,message='Record unavailable'):asserts value{
 if(!value)throw new Fault(status,message)
}
export const token=()=>randomBytes(32).toString('hex')
export const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex')
export const mac=(key:string,ts:string,id:string,b:Buffer)=>createHmac('sha256',key).update(ts+'.'+id+'.').update(b).digest('hex')
export const equal=(a:string,b:string)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
export async function password(value:string,salt:string){
 return ((await promisify(scrypt)(value,salt,64)) as Buffer).toString('hex')
}
export function vault(key:Buffer){
 requireThat(key.length===32,500,'Expected a 32-byte encryption key')
 return {
  seal(scope:string,plain:Buffer){
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
   cipher.setAAD(Buffer.from(scope))
   return Buffer.concat([iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]).toString('base64')
  },
  open(scope:string,data:string){
   const raw=Buffer.from(data,'base64'),cipher=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12))
   cipher.setAAD(Buffer.from(scope));cipher.setAuthTag(raw.subarray(-16))
   return Buffer.concat([cipher.update(raw.subarray(12,-16)),cipher.final()])
  }
 }
}
export type Vault=ReturnType<typeof vault>
const up=`
create table ht_account(id uuid primary key default gen_random_uuid(),login text unique not null,salt text not null,verifier text not null);
create table ht_session(digest text primary key,actor uuid references ht_account,expires timestamptz not null);
create table ht_space(id uuid primary key default gen_random_uuid(),name text not null);
create table ht_member(space uuid references ht_space,actor uuid references ht_account,role text check(role in ('owner','operator','viewer')),primary key(space,actor));
create index ht_by_actor on ht_member(actor);
create table ht_source(space uuid references ht_space,id uuid default gen_random_uuid(),name text not null,secret text,primary key(space,id),unique(id));
create table ht_dest(space uuid,id uuid default gen_random_uuid(),source uuid,url text,challenge text,secret text,verified boolean default false,tries int check(tries between 1 and 5),primary key(space,id),foreign key(space,source) references ht_source);
create table ht_event(space uuid,id uuid default gen_random_uuid(),source uuid,external text,digest text,body text,created timestamptz default now(),primary key(space,id),foreign key(space,source) references ht_source,unique(space,source,external));
create index ht_inbox on ht_event(space,created);
create table ht_job(space uuid,id uuid default gen_random_uuid(),event uuid,dest uuid,state text default 'queued',attempt int default 0,due timestamptz default now(),lease uuid,requested uuid references ht_account,primary key(space,id),foreign key(space,event) references ht_event,foreign key(space,dest) references ht_dest,unique(space,event,dest));
create index ht_due on ht_job(state,due);
create table ht_attempt(space uuid,job uuid,n int,started timestamptz default now(),finished timestamptz,code int,ms int,result text,primary key(space,job,n),foreign key(space,job) references ht_job);
create table ht_log(seq bigint generated always as identity primary key,space uuid references ht_space,actor uuid references ht_account,kind text,ref text,at timestamptz default now());
create index ht_timeline on ht_log(space,at);
create table ht_version(version integer primary key);
insert into ht_version values(1);`
export async function migrate(db:PGlite){
 await db.transaction(async t=>{
  if(!(await one(t,"select to_regclass('public.ht_version') as present"))?.present)await t.exec(up)
  requireThat((await one(t,'select version from ht_version'))?.version.toString()==='1',500,'Unsupported schema')
 })
}
export async function rollbackEmpty(db:PGlite){
 await db.transaction(async t=>{
  requireThat(!(await one(t,'select id from ht_account limit 1')),409,'Restore a backup for populated stores')
  await t.exec('drop table ht_attempt,ht_job,ht_event,ht_dest,ht_source,ht_log,ht_session,ht_member,ht_space,ht_account,ht_version')
 })
}
export async function audit(db:DB,space:string|null,actor:string|null,kind:string,ref=''){
 await db.query('insert into ht_log(space,actor,kind,ref) values($1,$2,$3,$4)',[space,actor,kind,ref])
}
