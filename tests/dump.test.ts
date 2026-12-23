import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll,beforeAll,describe,expect,it} from 'vitest'
import {step} from '../src/platform/delivery.ts'
import {dump,restore} from '../src/platform/dump.ts'
import {vault} from '../src/platform/store.ts'
import {open} from './support/database.ts'
import {service,type Json,type Service} from './support/service.ts'

describe.each(['pglite','postgres'] as const)('hosted backup on %s',kind=>{
let s:Service,dir:string,file:string,source:Json,counts:Record<string,number>
beforeAll(async()=>{
 dir=mkdtempSync(join(tmpdir(),'hooktrace-dump-'));file=join(dir,'one.htb');s=await service(kind)
 const owner=await s.account('backup-owner'),w=await s.workspace(owner);source=(await s.call(w+'/source',owner,{name:'S'})).data
 await s.call(w+'/destination',owner,{source:source.id,url:'https://hooks.customer-site.com/x'});await s.db.sql('update ht_dest set verified=true')
 await s.push(source,'one','payload-one');await step(s.db,s.box,{},async()=>200);await s.push(source,'two','payload-two')
 counts=await dump(s.db,s.box,file)
},60000)
afterAll(async()=>{await s?.close();rmSync(dir,{recursive:true,force:true})})
it('writes an encrypted private file with every table counted',()=>{
 const text=readFileSync(file,'utf8');expect(statSync(file).mode&0o777).toBe(0o600)
 for(const x of ['backup-owner','payload','customer-site','ht_event',source.id])expect(text).not.toContain(x)
 expect(counts).toMatchObject({ht_account:1,ht_event:2,ht_job:2,ht_attempt:1})
})
it('restores into an empty database and holds unsent work for a person',async()=>{
 const target=await open(kind)
 try{
  expect(await restore(target,s.box,file)).toEqual({rows:counts,held:1})
  // The event waiting at backup time may have been sent since, so it is not sent again by itself.
  expect((await target.sql('select state,count(*)::int as n from ht_job group by state order by state'))).toEqual([{state:'delivered',n:1},{state:'uncertain',n:1}])
  expect(await target.sql('select kind from ht_incident')).toEqual([{kind:'uncertain'}])
  const [e]=await target.sql("select space,id,body,created::text as at from ht_event where external='one'"),[same]=await s.db.sql('select created::text as at from ht_event where id=$1',e.id)
  expect(s.box.open(e.space+':event:'+e.id,e.body).toString()).toBe('payload-one');expect(e.at).toBe(same.at)
  await target.sql("insert into ht_log(kind) values('after restore')");await expect(restore(target,s.box,file)).rejects.toThrow('empty database')
 }finally{await target.close()}
},30000)
it('keeps nothing from a damaged, cut or wrongly keyed backup',async()=>{
 const target=await open(kind),lines=readFileSync(file,'utf8').trimEnd().split('\n'),bad=join(dir,'bad.htb')
 try{
  for(const text of [lines.slice(0,-1),[lines[0],lines[2],lines[1],...lines.slice(3)],lines.map((l,i)=>i===3?l.slice(0,-6)+'AAAAA=':l)]){writeFileSync(bad,text.join('\n')+'\n');await expect(restore(target,s.box,bad)).rejects.toThrow(/incomplete|cannot be read/)}
  await expect(restore(target,vault(randomBytes(32)),file)).rejects.toThrow('cannot be read')
  expect(await target.sql('select id from ht_account')).toEqual([])
 }finally{await target.close()}
},30000)
})
