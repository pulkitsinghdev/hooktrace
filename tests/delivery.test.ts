import {afterAll,beforeAll,beforeEach,describe,expect,inject,it} from 'vitest'
import {execFileSync,fork} from 'node:child_process'
import {once} from 'node:events'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer as https,type Server as Secure} from 'node:https'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {createServer as tcp,type Server} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import pg from 'pg'
import {Worker,step} from '../src/platform/delivery.ts'
import {backoff,decide} from '../src/platform/rules.ts'
import {NotStarted,deliver,eligible,pin,publicAddress,verified,type Dns,type Overrides} from '../src/platform/network.ts'
import {postgres} from '../src/platform/db.ts'
import {mac,vault} from '../src/platform/store.ts'
import {open,type Store} from './support/database.ts'

describe('destination policy',()=>{
it.each(['127.0.0.1','192.168.0.1','169.254.169.254','224.0.0.1','0.0.0.0','100.64.0.1','10.0.0.1','172.16.0.1','198.18.0.1','192.0.2.1','255.255.255.255','168.63.129.16','192.0.0.192',
 '::','::1','::ffff:127.0.0.1','::ffff:8.8.8.8','fc00::1','fd00:ec2::254','2001:db8::1','fe80::1','64:ff9b::7f00:1','2002:7f00:1::','ff02::1','3fff::1','not-an-address'])('refuses %s, even beside a public address',address=>{
 expect(publicAddress(address)).toBe(false);expect(()=>pin(['8.8.8.8',address])).toThrow()
})
it('accepts public addresses',()=>{expect(pin(['8.8.8.8','2606:4700:4700::1111'])).toBe('8.8.8.8');expect(()=>pin([])).toThrow()})
it.each(['http://a.customer.com/x','https://127.0.0.1/x','https://2130706433/x','https://0x7f.1/x','https://[::1]/x','https://user@a.customer.com/x','https://a.customer.com:444/x','https://a.customer.com/x?url=a','https://a.customer.com/x#y','https://a.customer.com/../x',
 'https://localhost/x','https://metadata.google.internal/x','https://printer.local/x','https://A.customer.com/x','https://a.customer.com./x','https://xn/x','https://hooktrace.customer.com/x'])('refuses the URL %s',url=>{
 expect(()=>eligible(url,{self:'hooktrace.customer.com'})).toThrow()
})
it('applies the operator list when one is set',()=>{
 expect(eligible('https://a.customer.com/x',{}).hostname).toBe('a.customer.com')
 expect(()=>eligible('https://a.customer.com/x',{allowed:[]})).toThrow()
})
})
describe('retry rules',()=>{
 const base={status:0,sent:true,n:1,tries:3,idempotent:false}
 it('spreads five attempts over more than twenty minutes and adds bounded jitter',()=>{
  const least=[1,2,3,4].map(n=>backoff(n,()=>0)),most=[1,2,3,4].map(n=>backoff(n,()=>1))
  expect(least).toEqual([30,120,600,1800]);expect(most).toEqual([38,150,750,2250]);expect(least.reduce((a,b)=>a+b)).toBeGreaterThan(1200)
  expect(new Set(Array.from({length:50},()=>backoff(4))).size).toBeGreaterThan(5)
 })
 it('retries only when nothing can have happened',()=>{
  expect(decide({...base,sent:false})).toBe('retry');for(const status of [408,429])expect(decide({...base,status})).toBe('retry')
  for(const status of [0,500,502,503,504])expect(decide({...base,status})).toBe('uncertain')
  for(const status of [301,400,401,404,410])expect(decide({...base,status})).toBe('dead')
 })
 it('retries uncertain outcomes only for receivers declared idempotent, and never calls them failed',()=>{
  expect(decide({...base,status:503,idempotent:true})).toBe('retry');expect(decide({...base,idempotent:true})).toBe('retry')
  expect(decide({...base,status:503,idempotent:true,n:3})).toBe('uncertain');expect(decide({...base,status:404,idempotent:true})).toBe('dead')
 })
 it('stops at the attempt limit',()=>{expect(decide({...base,sent:false,n:3})).toBe('dead')})
})
describe('HTTPS transport',()=>{
let dir:string,ca:Buffer,server:Secure,port:number,handle:(req:IncomingMessage,res:ServerResponse,body:string)=>void
const challenge='c'.repeat(64),host='hooks.customer-site.com'
const message={url:'https://'+host+'/path',challenge,method:'dns' as const,key:'k',id:'job-1',body:Buffer.from('payload'),media:'application/json',kind:'order.paid',provider:'generic'}
const dns=(o:Partial<Dns>={}):Dns=>({txt:async()=>['hooktrace='+challenge],addresses:async()=>['8.8.8.8'],...o})
// Tests route the already checked public address to loopback. Certificate and host name checks stay on.
const wire=(o:Overrides={}):Overrides=>({ca,port,lookup:((_h:string,_o:object,done:(e:null,a:string,f:number)=>void)=>done(null,'127.0.0.1',4)) as Overrides['lookup'],...o})
const failure=async(p:Promise<unknown>)=>p.then(()=>{throw Error('Expected a failure')},e=>e as Error)
const listening=async(s:Server)=>{s.listen(0,'127.0.0.1');await once(s,'listening');return (s.address() as {port:number}).port}
beforeAll(async()=>{
 dir=mkdtempSync(join(tmpdir(),'hooktrace-ca-'))
 const run=(...a:string[])=>execFileSync('openssl',a,{cwd:dir,stdio:'ignore'})
 run('req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.pem','-days','2','-subj','/CN=Test CA')
 run('req','-newkey','rsa:2048','-nodes','-keyout','s.key','-out','s.csr','-subj','/CN='+host)
 writeFileSync(join(dir,'ext'),'subjectAltName=DNS:'+host)
 run('x509','-req','-in','s.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','2','-extfile','ext','-out','s.pem')
 ca=readFileSync(join(dir,'ca.pem'))
 server=https({key:readFileSync(join(dir,'s.key')),cert:readFileSync(join(dir,'s.pem'))},(req,res)=>{let body='';req.on('data',b=>{body+=b});req.on('end',()=>handle(req,res,body))})
 port=await listening(server)
},30000)
beforeEach(()=>{handle=(_q,res)=>res.writeHead(204).end()})
afterAll(()=>{server?.close();server?.closeAllConnections();rmSync(dir,{recursive:true,force:true})})
it('sends one signed request to the verified host',async()=>{
 const seen:{headers:IncomingMessage['headers'],body:string}[]=[]
 handle=(req,res,body)=>{seen.push({headers:req.headers,body});res.writeHead(202,{'content-type':'application/json; charset=utf-8'}).end('{"ok":true}')}
 expect(await deliver(message,{},dns(),wire())).toMatchObject({status:202,size:11,media:'application/json'})
 expect(seen).toHaveLength(1);const h=seen[0].headers
 expect(h).toMatchObject({host:host+':'+port,'idempotency-key':'job-1','ht-id':'job-1','ht-type':'order.paid','content-type':'application/json'})
 expect(h['ht-signature']).toBe(mac('k',String(h['ht-time']),'job-1',Buffer.from(seen[0].body)))
})
it('does not follow a redirect, including one to a private address',async()=>{
 let count=0
 handle=(_q,res)=>{count++;res.writeHead(302,{location:'http://169.254.169.254/latest/meta-data'}).end()}
 expect((await deliver(message,{},dns(),wire())).status).toBe(302);expect(count).toBe(1);expect(decide({status:302,sent:true,n:1,tries:5,idempotent:false})).toBe('dead')
})
it('stops reading a huge response',async()=>{
 handle=(_q,res)=>{res.writeHead(200);const more=()=>{while(res.write('x'.repeat(16384)));res.once('drain',more)};more()}
 const r=await deliver(message,{},dns(),wire());expect(r.status).toBe(200);expect(r.text.length).toBeLessThanOrEqual(1024);expect(r.size).toBeLessThan(200000)
})
it('never connects when DNS includes a private address or ownership has lapsed',async()=>{
 let count=0;handle=(_q,res)=>{count++;res.end()}
 for(const d of [dns({addresses:async()=>['8.8.8.8','10.0.0.5']}),dns({txt:async()=>[]}),dns({txt:async()=>['hooktrace=other']}),dns({txt:async()=>{throw Error('SERVFAIL')}})])
  expect(await failure(deliver(message,{},d,wire()))).toBeInstanceOf(NotStarted)
 expect(count).toBe(0)
})
it('proves ownership with an HTTPS file',async()=>{
 const target={...message,method:'https' as const};let file='hooktrace='+challenge+'\n',status=200
 handle=(req,res)=>{expect([req.method,req.url]).toEqual(['GET','/.well-known/hooktrace.txt']);res.writeHead(status).end(file)}
 expect(await verified(target,{},dns(),wire())).toBe(true)
 status=404;expect(await verified(target,{},dns(),wire())).toBe(false)
 status=200;file='hooktrace=wrong';expect(await verified(target,{},dns(),wire())).toBe(false)
 // Several destinations can share one host, so the file holds one line for each of them.
 const own='hooktrace='+target.challenge
 for(const good of ['hooktrace=other\n'+own,own+'\r\nhooktrace=other\r\n']){file=good;expect(await verified(target,{},dns(),wire())).toBe(true)}
 for(const bad of [own+'x\nhooktrace=other','x'+own,'hooktrace=\n'+target.challenge,'hooktrace=other '+own,'']){file=bad;expect(await verified(target,{},dns(),wire())).toBe(false)}
 expect(await verified(target,{},dns({addresses:async()=>['127.0.0.1']}),wire())).toBe(false)
})
it('rejects an untrusted certificate and one for another host before sending',async()=>{
 let count=0;handle=(_q,res)=>{count++;res.end()}
 expect(await failure(deliver(message,{},dns(),wire({ca:undefined})))).toBeInstanceOf(NotStarted)
 expect(await failure(deliver({...message,url:'https://other.customer-site.com/path'},{},dns(),wire()))).toBeInstanceOf(NotStarted)
 expect(count).toBe(0)
})
it('separates failures before the request from failures after it',async()=>{
 const closed=tcp(),gone=await listening(closed);closed.close();await once(closed,'close')
 expect(await failure(deliver(message,{},dns(),wire({port:gone})))).toBeInstanceOf(NotStarted)
 const drops=tcp(s=>{s.on('error',()=>{});s.once('data',()=>s.destroy())}),p=await listening(drops)
 expect(await failure(deliver(message,{},dns(),wire({port:p})))).toBeInstanceOf(NotStarted);drops.close()
 const stalls=tcp(s=>{s.on('error',()=>{});s.resume()}),q=await listening(stalls)
 expect(await failure(deliver(message,{},dns(),wire({port:q,signal:AbortSignal.timeout(300)})))).toBeInstanceOf(NotStarted);stalls.close()
 handle=req=>req.socket.destroy();expect(await failure(deliver(message,{},dns(),wire()))).not.toBeInstanceOf(NotStarted)
 handle=()=>{};expect(await failure(deliver(message,{},dns(),wire({signal:AbortSignal.timeout(400)})))).not.toBeInstanceOf(NotStarted)
})
})

describe.each(['pglite','postgres'] as const)('queue on %s',kind=>{
let db:Store,url='',space:string,dest:string,source:string
const key=randomBytes(32),box=vault(key)
beforeAll(async()=>{db=await open(kind);if(kind==='postgres')url=inject('cluster').web+(await db.sql('select current_database() as n'))[0].n},60000)
afterAll(()=>db?.close())
beforeEach(async()=>{
 await db.sql("update ht_job set state='cancelled' where state in ('queued','retry','sending')")
 space=randomUUID();dest=randomUUID();source=randomUUID()
 await db.sql("insert into ht_space(id,name) values($1,'s')",space);await db.sql("insert into ht_source(space,id,name) values($1,$2,'s')",space,source)
 await db.sql("insert into ht_dest(space,id,source,url,challenge,secret,verified,tries) values($1,$2,$3,'https://hooks.customer-site.com/path','c',$4,true,2)",space,dest,source,box.seal(space+':out:'+dest,Buffer.from('k')))
})
const add=async()=>{
 const event=randomUUID()
 await db.sql("insert into ht_event(space,id,source,external,digest,body) values($1,$2,$3,$4,'d',$5)",space,event,source,event,box.seal(space+':event:'+event,Buffer.from('payload')))
 return (await db.sql('insert into ht_job(space,event,dest) values($1,$2,$3) returning id',space,event,dest))[0].id as string
}
const state=async(id:string)=>{
 const [job]=await db.sql('select state from ht_job where id=$1',id),attempts=await db.sql('select code,result,sent,error from ht_attempt where job=$1 order by n',id)
 return {state:job.state,last:attempts.at(-1)}
}
const run=async(id:string,send:Parameters<typeof step>[3],b=box)=>{await db.sql("update ht_job set due=now() where state in ('queued','retry')");await step(db,b,{},send);return state(id)}
it('retries a send that never started, then dead-letters it',async()=>{
 const id=await add(),refuse=async()=>{throw new NotStarted('ECONNREFUSED')}
 expect(await run(id,refuse)).toEqual({state:'retry',last:{code:null,result:'not sent, retry',sent:false,error:'ECONNREFUSED'}})
 expect((await run(id,refuse)).state).toBe('dead')
})
it('holds an ambiguous failure and never sends it again by itself',async()=>{
 const id=await add();let sent=0
 expect((await run(id,async()=>{sent++;throw Error('socket hang up')})).state).toBe('uncertain')
 await run(id,async()=>{sent++;return 200});expect(sent).toBe(1)
})
it('retries an ambiguous failure for a receiver declared idempotent, with the same key',async()=>{
 await db.sql('update ht_dest set idempotent=true where id=$1',dest)
 const id=await add(),keys:string[]=[]
 expect((await run(id,async m=>{keys.push(m.id);return 503})).state).toBe('retry')
 expect((await run(id,async m=>{keys.push(m.id);return 200})).state).toBe('delivered');expect(keys).toEqual([id,id])
})
it('treats an unreadable stored message as not started',async()=>{
 const id=await add();let sent=false
 expect((await run(id,async()=>{sent=true;return 200},vault(randomBytes(32)))).state).toBe('retry');expect(sent).toBe(false)
})
it('ignores a late result after another process recovered the job',async()=>{
 const id=await add()
 await run(id,async()=>{await db.sql("update ht_job set due=now()-interval '1 minute' where id=$1",id);await step(db,box,{},async()=>200);return 200})
 expect(await state(id)).toMatchObject({state:'uncertain',last:{result:'interrupted'}})
})
it('delivers each job once with competing workers and wakes for new work',async()=>{
 const seen=new Map<string,number>(),ids:string[]=[]
 for(let i=0;i<12;i++)ids.push(await add())
 const work=()=>step(db,box,{},async m=>{seen.set(m.id,(seen.get(m.id)??0)+1);await new Promise(r=>setTimeout(r,5));return 200})
 const workers=[new Worker(db,work),new Worker(db,work)]
 await Promise.all(workers.map(w=>w.start()))
 await expect.poll(()=>seen.size,{timeout:15000}).toBe(12)
 ids.push(await add());workers[0].wake();await expect.poll(()=>seen.size,{timeout:5000}).toBe(13)
 await Promise.all(workers.map(w=>w.stop()))
 expect([...seen.values()].every(n=>n===1)).toBe(true);expect([...seen.keys()].sort()).toEqual([...ids].sort())
 expect(await db.sql('select stopped is not null as clean from ht_worker')).toEqual([{clean:true},{clean:true}])
},30000)
it('removes expired payloads and old finished records but keeps unresolved work',async()=>{
 const ids=[await add(),await add(),await add()],settled=await add()
 await db.sql("update ht_job set state='uncertain' where id=$1",settled);await db.sql("insert into ht_incident(space,job,kind,state,resolved) values($1,$2,'uncertain','resolved',now())",space,settled)
 await db.sql("update ht_job set state='delivered' where id=$1",ids[0]);await db.sql("update ht_job set state='delivered' where id=$1",ids[1]);await db.sql("update ht_job set state='uncertain' where id=$1",ids[2])
 const age=(id:string,days:number)=>db.sql("update ht_event set created=now()-make_interval(days=>$2) where id=(select event from ht_job where id=$1)",id,days)
 await age(settled,40);await age(ids[0],40);await age(ids[1],8);await age(ids[2],40);await db.tx({},t=>t.query('select ht_maintain()'))
 expect(await db.sql('select j.id,e.body is null as gone from ht_job j join ht_event e on e.id=j.event where j.space=$1 order by j.id',space)).toEqual([ids[1],ids[2]].sort().map(id=>({id,gone:true})))
})
if(kind==='postgres'){
it('holds a job whose worker was killed after sending',async()=>{
 const id=await add(),child=fork('tests/support/crash.ts',[url,key.toString('hex')],{execArgv:['--import','tsx'],stdio:['ignore','ignore','ignore','ipc']})
 expect((await once(child,'message'))[0]).toBe('sent');child.kill('SIGKILL');expect((await once(child,'exit'))[1]).toBe('SIGKILL')
 let sent=0;const again=()=>step(db,box,{},async()=>{sent++;return 200})
 // The lease still protects the job right after the crash.
 expect(await again()).toBe(false);expect((await state(id)).state).toBe('sending')
 await db.sql("update ht_job set due=now()-interval '1 second' where id=$1",id)
 expect(await again()).toBe(false);expect(sent).toBe(0)
 expect(await state(id)).toMatchObject({state:'uncertain',last:{result:'interrupted'}});expect(await db.sql('select kind,state from ht_incident where job=$1',id)).toEqual([{kind:'uncertain',state:'open'}])
},30000)
it('refuses the work but keeps running when a connection is lost in the middle of a transaction',async()=>{
 const own=postgres({app:url,max:1}),admin=new pg.Client(url);await admin.connect()
 await expect(own.tx({},async t=>{
  const {pid}=(await t.query('select pg_backend_pid() as pid')).rows[0] as {pid:number}
  await admin.query('select pg_terminate_backend($1)',[pid]);await new Promise(r=>setTimeout(r,300));await t.query('select 1')
 })).rejects.toThrow()
 expect(await own.tx({},async t=>(await t.query('select 1 as ok')).rows)).toEqual([{ok:1}])
 await admin.end();await own.close()
},20000)
it('continues after the database drops every connection',async()=>{
 const own=postgres({app:url}),worker=new Worker(own,()=>step(own,box,{},async()=>200)),admin=new pg.Client(url)
 await worker.start();await expect.poll(()=>worker.lastSuccess).toBeGreaterThan(0);await admin.connect()
 await admin.query('select pg_terminate_backend(pid) from pg_stat_activity where usename=current_user and datname=current_database() and pid<>pg_backend_pid()');await admin.end()
 const id=await add();worker.wake();await expect.poll(async()=>(await state(id)).state,{timeout:12000}).toBe('delivered')
 await worker.stop();await own.close()
},30000)
}
})
