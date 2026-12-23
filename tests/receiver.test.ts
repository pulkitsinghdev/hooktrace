import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createServer,type Server} from 'node:https'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {step} from '../src/platform/delivery.ts'
import {deliver,type Dns,type Overrides} from '../src/platform/network.ts'
import {receiver} from '../src/platform/receiver.ts'
import {mac} from '../src/platform/store.ts'
import {service,type Json,type Service} from './support/service.ts'

// The whole path over real TLS: ownership file, signed delivery, retry, rejection and an unanswered send.
const host='staging.customer-site.com',dns:Dns={txt:async()=>[],addresses:async()=>['8.8.8.8']},handler={current:receiver({challenge:'',secret:''})}
let dir:string,ca:Buffer,server:Server,port:number,s:Service,owner:string,w:string
const wire=():Overrides=>({ca,port,lookup:((_h:string,_o:object,done:(e:null,a:string,f:number)=>void)=>done(null,'127.0.0.1',4)) as Overrides['lookup']})
const send=()=>step(s.db,s.box,{},m=>deliver(m,{},dns,wire()).then(r=>r))
beforeAll(async()=>{
 dir=mkdtempSync(join(tmpdir(),'hooktrace-receiver-'))
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout','k.pem','-out','c.pem','-days','2','-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host],{cwd:dir,stdio:'ignore'})
 ca=readFileSync(join(dir,'c.pem'));server=createServer({key:readFileSync(join(dir,'k.pem')),cert:ca},(q,r)=>handler.current(q,r)).listen(0,'127.0.0.1')
 await once(server,'listening');port=(server.address() as {port:number}).port
 s=await service('pglite');owner=await s.account('receiver-owner');w=await s.workspace(owner)
},60000)
afterAll(async()=>{server?.close();server?.closeAllConnections();await s?.close();rmSync(dir,{recursive:true,force:true})})
it.each([['ok','delivered',{accepted:1}],['busy-once','delivered',{accepted:1,failedOnPurpose:1}],['reject','dead',{failedOnPurpose:1}]] as const)('handles %s',async(mode,expected,counts)=>{
 const source=(await s.call(w+'/source',owner,{name:mode})).data as Json,d=(await s.call(w+'/destination',owner,{source:source.id,url:'https://'+host+'/hooks/'+mode,method:'https'})).data as Json
 handler.current=receiver({challenge:d.challenge,secret:d.secret});await s.db.sql('update ht_dest set verified=true where id=$1',d.id)
 const id=(await s.push(source,'event-'+mode)).data.id
 await send();if(mode==='busy-once'){expect((await s.call(w+'/events/'+id,owner)).data.jobs[0].state).toBe('retry');await s.db.sql("update ht_job set due=now() where state='retry'");await send()}
 expect((await s.call(w+'/events/'+id,owner)).data.jobs[0].state).toBe(expected)
 const health=await new Promise<string>(done=>handler.current({method:'GET',url:'/health'} as never,{writeHead:()=>{},end:(v:string)=>done(v)} as never));expect(JSON.parse(health)).toMatchObject(counts)
})
it('refuses unsigned, stale and unknown requests',async()=>{
 const http=(await import('node:http')).createServer(receiver({challenge:'c',secret:'k'})).listen(0,'127.0.0.1');await once(http,'listening')
 const root='http://127.0.0.1:'+(http.address() as {port:number}).port,post=(path:string,time:string,key='k')=>fetch(root+path,{method:'POST',body:'x',headers:{'ht-id':'1','ht-time':time,'ht-signature':mac(key,time,'1',Buffer.from('x'))}}).then(r=>r.status),now=String(Math.floor(Date.now()/1000))
 try{
  expect([await post('/hooks/ok',now),await post('/hooks/ok',now),await post('/hooks/ok',now,'other'),await post('/hooks/ok','1000'),await post('/other',now)]).toEqual([200,200,401,401,404])
  expect(await (await fetch(root+'/health')).json()).toEqual({ok:true,accepted:1,repeated:1,refused:2,failedOnPurpose:0});expect(await (await fetch(root+'/.well-known/hooktrace.txt')).text()).toBe('hooktrace=c')
 }finally{http.close();http.closeAllConnections()}
})
it('serves several destinations at once',async()=>{
 const http=(await import('node:http')).createServer(receiver({challenge:'c1,c2',secret:'k1,k2'})).listen(0,'127.0.0.1');await once(http,'listening')
 const root='http://127.0.0.1:'+(http.address() as {port:number}).port,now=String(Math.floor(Date.now()/1000))
 const post=(id:string,key:string)=>fetch(root+'/hooks/ok',{method:'POST',body:'x',headers:{'ht-id':id,'ht-time':now,'ht-signature':mac(key,now,id,Buffer.from('x'))}}).then(r=>r.status)
 try{
  expect([await post('1','k1'),await post('2','k2'),await post('3','k3'),await post('4','k1,k2'),await post('5','')]).toEqual([200,200,401,401,401])
  expect(await (await fetch(root+'/.well-known/hooktrace.txt')).text()).toBe('hooktrace=c1\nhooktrace=c2')
 }finally{http.close();http.closeAllConnections()}
})
