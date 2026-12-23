import {one,type Database} from './db.ts'
import {requireThat} from './store.ts'

// Version 1 is the original local schema and must not change.
export const first=`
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

const tenant=['ht_member','ht_source','ht_dest','ht_event','ht_job','ht_attempt','ht_log','ht_invite','ht_incident','ht_usage','ht_task']
const setNull=(table:string,column:string,constraint:string)=>
 `alter table ${table} drop constraint ${constraint};alter table ${table} add constraint ${constraint} foreign key(${column}) references ht_account on delete set null;`
export const second=`
alter table ht_account add verified timestamptz,add created timestamptz not null default now(),add terms timestamptz;
alter table ht_session drop constraint ht_session_actor_fkey;
alter table ht_session add constraint ht_session_actor_fkey foreign key(actor) references ht_account on delete cascade;
alter table ht_session add created timestamptz not null default now();
alter table ht_member drop constraint ht_member_actor_fkey;
alter table ht_member add constraint ht_member_actor_fkey foreign key(actor) references ht_account on delete cascade;
${setNull('ht_log','actor','ht_log_actor_fkey')}
${setNull('ht_job','requested','ht_job_requested_fkey')}
create table ht_token(digest text primary key,actor uuid not null references ht_account on delete cascade,kind text not null check(kind in ('verify','reset')),expires timestamptz not null,created timestamptz not null default now());
create index ht_token_actor on ht_token(actor,kind);
alter table ht_space add created timestamptz not null default now(),add retention int not null default 7 check(retention between 1 and 30),add alerts boolean not null default true,add alerted timestamptz;
create table ht_invite(space uuid not null references ht_space,id uuid default gen_random_uuid(),login text not null,role text not null check(role in ('operator','viewer')),digest text unique not null,expires timestamptz not null,created timestamptz not null default now(),primary key(space,id),unique(space,login));
alter table ht_source add provider text not null default 'generic' check(provider in ('generic','github','stripe')),add suspended boolean not null default false,add created timestamptz not null default now(),add deleted timestamptz,add previous text,add previous_until timestamptz;
alter table ht_dest add name text,add method text not null default 'dns' check(method in ('dns','https')),add idempotent boolean not null default false,add created timestamptz not null default now(),add deleted timestamptz,add checked timestamptz;
alter table ht_dest drop constraint ht_dest_tries_check;
alter table ht_dest add constraint ht_dest_tries_check check(tries between 1 and 8);
alter table ht_event add kind text,add media text,add bytes int;
create index ht_event_digest on ht_event(space,source,digest);
alter table ht_job add created timestamptz not null default now(),add deadline timestamptz not null default now()+interval '24 hours',add approved uuid references ht_account on delete set null;
create index ht_job_event on ht_job(space,event);
create index ht_job_recent on ht_job(space,created);
alter table ht_attempt add sent boolean,add error text,add size int,add media text;
create table ht_incident(space uuid not null references ht_space,id uuid default gen_random_uuid(),job uuid not null,kind text not null,state text not null default 'open' check(state in ('open','resolved')),opened timestamptz not null default now(),resolved timestamptz,actor uuid references ht_account on delete set null,note text,primary key(space,id),foreign key(space,job) references ht_job);
create unique index ht_incident_open on ht_incident(space,job) where state='open';
create index ht_log_ref on ht_log(space,ref);
create table ht_usage(space uuid not null references ht_space,day date not null default current_date,events int not null default 0,bytes bigint not null default 0,sends int not null default 0,primary key(space,day));
create table ht_task(space uuid not null references ht_space,id uuid default gen_random_uuid(),incident uuid not null,state text not null default 'proposed' check(state in ('proposed','approved','completed','uncertain','rejected','cancelled')),prompt text not null,evidence jsonb not null,digest text not null,receipts jsonb,requested uuid references ht_account on delete set null,approved uuid references ht_account on delete set null,created timestamptz not null default now(),ended timestamptz,primary key(space,id),foreign key(space,incident) references ht_incident,unique(space,incident));
create table ht_feedback(id uuid primary key default gen_random_uuid(),actor uuid references ht_account on delete set null,message text not null,created timestamptz not null default now());
create table ht_mail(day date primary key default current_date,sent int not null default 0);
create table ht_worker(id uuid primary key,started timestamptz not null default now(),seen timestamptz not null default now(),stopped timestamptz);
insert into ht_incident(space,job,kind) select space,id,state from ht_job where state in ('dead','uncertain','approval');

do $$ begin if not exists(select 1 from pg_roles where rolname='hooktrace_app') then create role hooktrace_app nologin; end if; end $$;
grant usage on schema public to hooktrace_app;
grant select,insert,update,delete on ht_account,ht_session,ht_token,ht_space,ht_member,ht_source,ht_dest,ht_event,ht_job,ht_attempt,ht_invite,ht_incident,ht_usage,ht_task,ht_mail,ht_worker to hooktrace_app;
-- History is append only for the application role.
grant select,insert on ht_log,ht_feedback to hooktrace_app;
grant select on ht_version to hooktrace_app;
grant usage on all sequences in schema public to hooktrace_app;

create function ht_space_now() returns uuid language sql stable as $$ select nullif(current_setting('app.space',true),'')::uuid $$;
create function ht_actor_now() returns uuid language sql stable as $$ select nullif(current_setting('app.actor',true),'')::uuid $$;
alter table ht_space enable row level security;
create policy tenant on ht_space using(id=ht_space_now() or exists(select 1 from ht_member m where m.space=id and m.actor=ht_actor_now())) with check(id=ht_space_now());
${tenant.map(t=>`alter table ${t} enable row level security;`).join('\n')}
create policy tenant on ht_member using(space=ht_space_now() or actor=ht_actor_now()) with check(space=ht_space_now());
create policy tenant on ht_log using(space=ht_space_now()) with check(space=ht_space_now() or space is null);
${tenant.filter(t=>!['ht_member','ht_log'].includes(t)).map(t=>`create policy tenant on ${t} using(space=ht_space_now()) with check(space=ht_space_now());`).join('\n')}

-- The functions below are the only cross-tenant paths. Each returns the minimum needed to enter one tenant.
create function ht_route(p_source uuid) returns setof ht_source language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select * from ht_source where id=p_source and deleted is null and not suspended and secret is not null $$;
create function ht_claim(p_lease uuid) returns table(o_space uuid,o_id uuid) language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare r record;
begin
 for r in update ht_job set state='uncertain',lease=null where state='sending' and due<now() returning space,id loop
  update ht_attempt set result='interrupted',finished=now() where space=r.space and job=r.id and finished is null;
  insert into ht_log(space,kind,ref) values(r.space,'interrupted send requires reconciliation',r.id);
  insert into ht_incident(space,job,kind) values(r.space,r.id,'uncertain') on conflict do nothing;
 end loop;
 for r in update ht_job set state='dead' where state in ('queued','retry') and deadline<now() returning space,id loop
  insert into ht_log(space,kind,ref) values(r.space,'retry lifetime expired',r.id);
  insert into ht_incident(space,job,kind) values(r.space,r.id,'dead') on conflict do nothing;
 end loop;
 select j.space,j.id into r from ht_job j join ht_dest d on d.space=j.space and d.id=j.dest join ht_event e on e.space=j.space and e.id=j.event
  where j.state in ('queued','retry') and j.due<=now() and d.verified and d.deleted is null and e.body is not null
  order by j.due limit 1 for update of j skip locked;
 if not found then return; end if;
 update ht_job set state='sending',attempt=attempt+1,lease=p_lease,due=now()+interval '60 seconds' where space=r.space and id=r.id;
 insert into ht_attempt(space,job,n) select space,id,attempt from ht_job where space=r.space and id=r.id;
 insert into ht_log(space,kind,ref) values(r.space,'send claimed',r.id);
 o_space:=r.space;o_id:=r.id;return next;
end $$;
create function ht_next() returns timestamptz language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select min(t) from (
  select j.due as t from ht_job j join ht_dest d on d.space=j.space and d.id=j.dest join ht_event e on e.space=j.space and e.id=j.event
   where j.state in ('queued','retry') and d.verified and d.deleted is null and e.body is not null
  union all select due from ht_job where state='sending'
  union all select deadline from ht_job where state in ('queued','retry')) x $$;
create function ht_reject(p_space uuid,p_source uuid) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 -- Checked before the lock so a flood of forgeries does not hold up real events.
 if exists(select 1 from ht_log where space=p_space and ref=p_source::text and kind='signature rejected' and at>now()-interval '1 hour') then return false; end if;
 perform 1 from ht_space where id=p_space for update;
 if exists(select 1 from ht_log where space=p_space and ref=p_source::text and kind='signature rejected' and at>now()-interval '1 hour') then return false; end if;
 insert into ht_log(space,kind,ref) values(p_space,'signature rejected',p_source);
 delete from ht_log where space=p_space and kind='signature rejected' and seq not in (select seq from ht_log where space=p_space and kind='signature rejected' order by seq desc limit 500);
 return true;
end $$;
create function ht_accept(p_digest text,p_actor uuid) returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare i ht_invite;
begin
 delete from ht_invite v using ht_account a where v.digest=p_digest and v.expires>now() and a.id=p_actor and a.login=v.login returning v.* into i;
 if not found then return null; end if;
 insert into ht_member values(i.space,p_actor,i.role) on conflict do nothing;
 insert into ht_log(space,actor,kind,ref) values(i.space,p_actor,'invitation accepted',p_actor);
 return i.space;
end $$;
create function ht_drop_space(p_space uuid,p_actor uuid) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform 1 from ht_space where id=p_space for update;
 if not exists(select 1 from ht_member where space=p_space and actor=p_actor and role='owner') then return false; end if;
 delete from ht_task where space=p_space;delete from ht_incident where space=p_space;delete from ht_attempt where space=p_space;
 delete from ht_job where space=p_space;delete from ht_event where space=p_space;delete from ht_dest where space=p_space;
 delete from ht_source where space=p_space;delete from ht_invite where space=p_space;delete from ht_usage where space=p_space;
 delete from ht_log where space=p_space;delete from ht_member where space=p_space;delete from ht_space where id=p_space;
 return true;
end $$;
create function ht_drop_account(p_actor uuid) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s uuid;
begin
 for s in select space from ht_member where actor=p_actor and role='owner' loop perform ht_drop_space(s,p_actor); end loop;
 delete from ht_log where actor=p_actor and space is null;
 delete from ht_account where id=p_actor;
end $$;
create function ht_capacity() returns table(accounts int,events int,bytes bigint) language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select (select count(*) from ht_account)::int,coalesce((select sum(events) from ht_usage where day=current_date),0)::int,pg_database_size(current_database()) $$;
create function ht_maintain() returns int language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare n int;
begin
 update ht_event e set body=null from ht_space s where s.id=e.space and e.body is not null and e.created<now()-make_interval(days=>s.retention)
  and not exists(select 1 from ht_job j where j.space=e.space and j.event=e.id and j.state in ('queued','sending','retry','approval'));
 get diagnostics n=row_count;
 -- Delivery metadata lasts 30 days. Unresolved work is never removed.
 create temp table gone on commit drop as select e.space,e.id from ht_event e where e.created<now()-interval '30 days'
  and not exists(select 1 from ht_job j where j.space=e.space and j.event=e.id and (j.state in ('queued','sending','retry','approval') or exists(select 1 from ht_incident i where i.space=j.space and i.job=j.id and i.state='open')
   or j.state='uncertain' and not exists(select 1 from ht_incident i where i.space=j.space and i.job=j.id)));
 delete from ht_task t using ht_incident i,ht_job j,gone g where t.space=i.space and t.incident=i.id and i.space=j.space and i.job=j.id and j.space=g.space and j.event=g.id;
 delete from ht_incident i using ht_job j,gone g where i.space=j.space and i.job=j.id and j.space=g.space and j.event=g.id;
 delete from ht_attempt a using ht_job j,gone g where a.space=j.space and a.job=j.id and j.space=g.space and j.event=g.id;
 delete from ht_job j using gone g where j.space=g.space and j.event=g.id;
 delete from ht_event e using gone g where e.space=g.space and e.id=g.id;
 delete from ht_log where at<now()-interval '90 days';
 delete from ht_usage where day<current_date-90;delete from ht_mail where day<current_date-30;
 delete from ht_session where expires<now();delete from ht_token where expires<now();delete from ht_invite where expires<now();
 delete from ht_worker where seen<now()-interval '7 days';
 delete from ht_account a where a.verified is null and a.created<now()-interval '7 days' and a.terms is not null and not exists(select 1 from ht_member m where m.actor=a.id);
 return n;
end $$;
revoke all on function ht_route,ht_claim,ht_next,ht_reject,ht_accept,ht_drop_space,ht_drop_account,ht_capacity,ht_maintain from public;
grant execute on function ht_route,ht_claim,ht_next,ht_reject,ht_accept,ht_drop_space,ht_drop_account,ht_capacity,ht_maintain to hooktrace_app;
insert into ht_version values(2);`
export const migrations=[first,second]

export async function version(db:Database){
 return db.owner(async t=>(await one(t,"select to_regclass('public.ht_version') as present"))?.present?Number((await one(t,'select max(version) as v from ht_version'))?.v):0)
}
// Each version commits with its own version row, so a failed step leaves the previous version intact.
export async function migrate(db:Database,steps=migrations){
 for(let v=await version(db);v<steps.length;v++)await db.owner(async t=>{
  await t.query("select pg_advisory_xact_lock(7241001)")
  if(Number((await one(t,"select to_regclass('public.ht_version') as present"))?.present?(await one(t,'select max(version) as v from ht_version'))?.v:0)===v)await t.script(steps[v])
 })
 requireThat(await version(db)===steps.length,500,'Unsupported schema')
}
export async function populated(db:Database){
 return db.owner(async t=>!!(await one(t,"select to_regclass('public.ht_account') as present"))?.present&&!!await one(t,'select id from ht_account limit 1'))
}
export async function rollbackEmpty(db:Database){
 requireThat(!await populated(db),409,'Restore a backup for populated stores')
 await db.owner(async t=>{
  await t.script(`drop table if exists ht_task,ht_incident,ht_attempt,ht_job,ht_event,ht_dest,ht_source,ht_invite,ht_usage,ht_log,ht_session,ht_token,ht_feedback,ht_mail,ht_worker,ht_member,ht_space,ht_account,ht_version cascade;
   drop function if exists ht_route,ht_claim,ht_next,ht_reject,ht_accept,ht_drop_space,ht_drop_account,ht_capacity,ht_maintain,ht_space_now,ht_actor_now;`)
 })
}
// The web process signs in with this role. It cannot bypass row policies or change the schema.
export async function ensureLogin(db:Database,secret:string){
 requireThat(/^[a-f0-9]{64}$/.test(secret),500,'Invalid role secret')
 await db.owner(async t=>{
  const exists=await one(t,"select 1 as ok from pg_roles where rolname='hooktrace_web'")
  await t.script(`${exists?'alter':'create'} role hooktrace_web login nocreatedb nocreaterole password '${secret}';grant hooktrace_app to hooktrace_web;`)
 })
}
