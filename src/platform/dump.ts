import {closeSync,createReadStream,fsyncSync,openSync,writeSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {all,one,type Database} from './db.ts'
import {migrations,populated,version} from './migrations.ts'
import {requireThat,type Vault} from './store.ts'

// Parents come before children. Sessions, one-time links and worker heartbeats are left out on purpose.
const tables=['ht_account','ht_space','ht_member','ht_invite','ht_source','ht_dest','ht_event','ht_job','ht_attempt','ht_incident','ht_task','ht_usage','ht_log','ht_feedback','ht_mail']
const label=(n:number)=>'backup:'+n
type Part={schema?:number,created?:string,table?:string,rows?:unknown[],counts?:Record<string,number>}
// Writes one consistent snapshot. Every line is encrypted and bound to its position, and the last line holds the counts.
export async function dump(db:Database,box:Vault,file:string){
 const out=openSync(file,'wx',0o600),counts:Record<string,number>={}
 let n=0
 const put=(part:Part)=>{writeSync(out,box.seal(label(n++),Buffer.from(JSON.stringify(part)))+'\n')}
 try{
  await db.owner(async t=>{
   await t.query('set transaction isolation level repeatable read,read only')
   put({schema:migrations.length,created:new Date((await one(t,'select now() as at'))!.at).toISOString()})
   for(const table of tables){
    counts[table]=0
    await t.query(`declare part no scroll cursor for select to_jsonb(x) as row from ${table} x`)
    for(;;){
     const rows=(await all(t,'fetch 100 from part')).map(r=>r.row)
     if(!rows.length)break
     counts[table]+=rows.length;put({table,rows})
    }
    await t.query('close part')
   }
  })
  put({counts});fsyncSync(out)
 }finally{closeSync(out)}
 return counts
}
// Loads a backup into an empty database in one transaction. Nothing is kept unless every line and count is right.
export async function restore(db:Database,box:Vault,file:string){
 requireThat(await version(db)===migrations.length&&!await populated(db),409,'Restore needs a migrated, empty database')
 return db.owner(async t=>{
  const seen:Record<string,number>=Object.fromEntries(tables.map(x=>[x,0]))
  let n=0,expected:Record<string,number>|undefined
  for await(const line of createInterface({input:createReadStream(file,'utf8'),crlfDelay:Infinity})){
   requireThat(!expected,422,'Backup has data after its end')
   let part:Part
   try{part=JSON.parse(box.open(label(n++),line).toString())}catch{throw Error('Backup line '+n+' cannot be read with this key')}
   if(n===1)requireThat(part.schema===migrations.length,422,'Backup was made with another schema version')
   if(part.table&&part.rows){
    requireThat(tables.includes(part.table),422,'Backup names an unknown table')
    await t.query(`insert into ${part.table} overriding system value select * from jsonb_populate_recordset(null::${part.table},$1::jsonb)`,[JSON.stringify(part.rows)])
    seen[part.table]+=part.rows.length
   }
   expected=part.counts
  }
  requireThat(expected&&tables.every(x=>expected![x]===seen[x]),422,'Backup is incomplete')
  await t.query("select setval(pg_get_serial_sequence('ht_log','seq'),greatest((select max(seq) from ht_log),1))")
  // Work that was waiting when the backup was made may have been sent since. A person decides about each one.
  const held=await all(t,"update ht_job set state='uncertain',lease=null where state in ('queued','retry','sending') returning space,id")
  for(const j of held){
   await t.query("update ht_attempt set result='interrupted',finished=now() where space=$1 and job=$2 and finished is null",[j.space,j.id])
   await t.query("insert into ht_log(space,kind,ref) values($1,'held after restore',$2)",[j.space,j.id])
   await t.query("insert into ht_incident(space,job,kind) values($1,$2,'uncertain') on conflict do nothing",[j.space,j.id])
  }
  return {rows:seen,held:held.length}
 })
}
