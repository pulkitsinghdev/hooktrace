import {afterAll,beforeAll,describe,expect,it} from 'vitest'
import {randomBytes,randomUUID} from 'node:crypto'
import {all,one} from '../src/platform/db.ts'
import {first,migrate,migrations,populated,rollbackEmpty,second,version} from '../src/platform/migrations.ts'
import {audit,rekey,vault} from '../src/platform/store.ts'
import {open,type Store} from './support/database.ts'

describe.each(['pglite','postgres'] as const)('%s store',kind=>{
let db:Store
const a=randomUUID(),b=randomUUID()
beforeAll(async()=>{
 db=await open(kind)
 for(const id of [a,b])await db.tx({space:id},async t=>{
  await t.query('insert into ht_space(id,name) values($1,$2)',[id,'w'])
  await t.query("insert into ht_source(space,name,secret) values($1,'s','x')",[id])
 })
},90000)
afterAll(()=>db?.close())
it('hides one workspace from another even when the query forgets its filter',async()=>{
 const rows=await db.tx({space:a},t=>all(t,'select space from ht_source'))
 expect(rows.map(r=>r.space)).toEqual([a])
 expect(await db.tx({},t=>all(t,'select * from ht_source'))).toEqual([])
 expect(await db.tx({},t=>all(t,'select * from ht_space'))).toEqual([])
})
it('refuses to write into another workspace',async()=>{
 await expect(db.tx({space:a},t=>t.query("insert into ht_source(space,name) values($1,'forged')",[b]))).rejects.toThrow(/row-level security/)
 await db.tx({space:a},t=>t.query("update ht_source set name='changed'"))
 expect((await db.sql('select name from ht_source where space=$1',b))[0].name).toBe('s')
})
it('covers every workspace table with a row policy',async()=>{
 const rows=await db.sql("select c.relname from pg_class c join pg_attribute t on t.attrelid=c.oid and t.attname='space' where c.relkind='r' and c.relname like 'ht_%' and not c.relrowsecurity")
 expect(rows).toEqual([])
})
it('gives the application role no schema, history or policy control',async()=>{
 const denied=(sql:string)=>expect(db.tx({space:a},t=>t.query(sql))).rejects.toThrow(/permission denied|must be owner/)
 await denied('delete from ht_log');await denied("update ht_log set kind='x'")
 await denied('drop table ht_source');await denied('alter table ht_source disable row level security')
 await denied('insert into ht_version values(99)');await denied('create table public.x(a int)')
})
it('does not carry a workspace scope into the next transaction',async()=>{
 await db.tx({space:a},t=>all(t,'select 1'))
 expect(await db.tx({},t=>all(t,'select * from ht_source'))).toEqual([])
})
it('rolls back the whole transaction on failure',async()=>{
 await expect(db.tx({space:a},async t=>{await audit(t,a,null,'partial');throw Error('stop')})).rejects.toThrow('stop')
 expect(await db.sql("select 1 from ht_log where kind='partial'")).toEqual([])
})
it('ignores a temporary table that shadows a real one inside privileged functions',async()=>{
 const source=(await db.sql('select id from ht_source where space=$1',a))[0].id
 const found=await db.tx({},async t=>{
  await t.query('create temporary table ht_source on commit drop as select gen_random_uuid() as id')
  return one(t,'select space from ht_route($1)',source)
 })
 expect(found?.space).toBe(a)
})
})

describe('migrations on PostgreSQL',()=>{
it('upgrades a populated version 1 store and keeps every record',async()=>{
 const db=await open('postgres',false)
 try{
  await migrate(db,[first])
  const [account]=await db.sql("insert into ht_account(login,salt,verifier) values('kept','s','v') returning id")
  const [space]=await db.sql("insert into ht_space(name) values('kept') returning id")
  await db.sql("insert into ht_member values($1,$2,'owner')",space.id,account.id)
  const [s]=await db.sql("insert into ht_source(space,name,secret) values($1,'in','x') returning id",space.id)
  const [d]=await db.sql("insert into ht_dest(space,source,url,challenge,secret,verified,tries) values($1,$2,'https://example.org/x','c','x',true,3) returning id",space.id,s.id)
  const [e]=await db.sql("insert into ht_event(space,source,external,digest,body) values($1,$2,'e','d','b') returning id",space.id,s.id)
  await db.sql("insert into ht_job(space,event,dest,state) values($1,$2,$3,'uncertain')",space.id,e.id,d.id)
  await migrate(db)
  expect(await version(db)).toBe(2)
  expect((await db.sql('select login from ht_account'))[0].login).toBe('kept')
  expect((await db.sql('select kind,state from ht_incident'))).toEqual([{kind:'uncertain',state:'open'}])
  await expect(rollbackEmpty(db)).rejects.toThrow('Restore a backup')
 }finally{await db.close()}
},60000)
it('leaves the previous version usable when a migration fails',async()=>{
 const db=await open('postgres',false)
 try{
  await migrate(db,[first])
  await expect(migrate(db,[first,second+'select broken_function();'])).rejects.toThrow()
  expect(await version(db)).toBe(1)
  expect((await db.sql("select to_regclass('ht_incident') as t"))[0].t).toBeNull()
  await migrate(db);expect(await version(db)).toBe(migrations.length)
  await rollbackEmpty(db);expect(await version(db)).toBe(0);expect(await populated(db)).toBe(false)
  await migrate(db);expect(await version(db)).toBe(migrations.length)
 }finally{await db.close()}
},60000)
it('applies each version once when two processes start together',async()=>{
 const db=await open('postgres',false)
 try{await Promise.all([migrate(db),migrate(db)]);expect(await version(db)).toBe(2)}finally{await db.close()}
},60000)
})

describe('encryption keys',()=>{
const old={id:'1',key:randomBytes(32)},next={id:'2',key:randomBytes(32)}
it('opens values sealed by an older key and seals with the newest',()=>{
 const sealed=vault([old]).seal('s',Buffer.from('v')),both=vault([next,old])
 expect(both.open('s',sealed).toString()).toBe('v')
 expect(both.current(sealed)).toBe(false);expect(both.current(both.seal('s',Buffer.from('v')))).toBe(true)
 expect(()=>vault([next]).open('s',sealed)).toThrow()
 expect(()=>both.open('other',sealed)).toThrow()
})
it('re-encrypts stored values so the old key can be removed',async()=>{
 const db=await open('postgres')
 try{
  const space=randomUUID(),id=randomUUID(),scope=space+':in:'+id
  await db.sql("insert into ht_space(id,name) values($1,'w')",space)
  await db.sql("insert into ht_source(space,id,name,secret) values($1,$2,'s',$3)",space,id,vault([old]).seal(scope,Buffer.from('v')))
  expect(await rekey(db,vault([next,old]))).toBe(1);expect(await rekey(db,vault([next,old]))).toBe(0)
  const [row]=await db.sql('select secret from ht_source')
  expect(vault([next]).open(scope,row.secret).toString()).toBe('v')
 }finally{await db.close()}
},60000)
})
