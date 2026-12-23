import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {createServer as tcp,type Server} from 'node:net'
import {createServer as tls} from 'node:tls'
import {PGlite} from '@electric-sql/pglite'
import {NotStarted,backoff,deliver,step,transmit} from '../src/platform/delivery.ts'
import {all,migrate,vault} from '../src/platform/store.ts'

// Loopback transport checks use an in-memory TLS pre-shared key. No certificate or key file is needed.
const psk=randomBytes(32)
const message={url:'https://example.org/path',challenge:'c',key:'k',id:'job-1',body:Buffer.from('payload')}
const listening=async(server:Server)=>{
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const address=server.address()
 if(!address||typeof address==='string')throw Error('No port')
 return address.port
}
const secure=(respond:(received:string,socket:import('node:tls').TLSSocket)=>void)=>tls({ciphers:'PSK',maxVersion:'TLSv1.2',pskCallback:()=>psk},socket=>{
 let received=''
 socket.on('error',()=>{})
 socket.on('data',b=>{received+=b;respond(received,socket)})
})
const send=(port:number,ms=3000)=>transmit(message,'127.0.0.1',{port,ciphers:'PSK',maxVersion:'TLSv1.2',
 pskCallback:()=>({psk,identity:'test'}),checkServerIdentity:()=>undefined,signal:AbortSignal.timeout(ms)})
const failure=async(p:Promise<unknown>)=>p.then(()=>{throw Error('Expected a failure')},e=>e as Error)

it('reports a refused connection as not started',async()=>{
 const server=tcp(),port=await listening(server)
 server.close();await once(server,'close')
 expect(await failure(send(port))).toBeInstanceOf(NotStarted)
})
it('reports a connection lost during the TLS handshake as not started',async()=>{
 const server=tcp(s=>{s.on('error',()=>{});s.once('data',()=>s.destroy())}),port=await listening(server)
 try{expect(await failure(send(port))).toBeInstanceOf(NotStarted)}finally{server.close()}
})
it('reports a stalled TLS handshake as not started',async()=>{
 const server=tcp(s=>{s.on('error',()=>{});s.resume()}),port=await listening(server)
 try{expect(await failure(send(port,300))).toBeInstanceOf(NotStarted)}finally{server.close()}
})
it('keeps a connection lost after the request was sent ambiguous',async()=>{
 let seen=''
 const server=secure((received,s)=>{seen=received;if(received.endsWith('payload'))s.destroy()}),port=await listening(server)
 try{
  expect(await failure(send(port))).not.toBeInstanceOf(NotStarted)
  expect(seen).toContain('payload')
 }finally{server.close()}
})
it('keeps a missing response ambiguous',async()=>{
 const server=secure(()=>{}),port=await listening(server)
 try{expect(await failure(send(port,600))).not.toBeInstanceOf(NotStarted)}finally{server.close()}
})
it('returns the response status and sends the signed body',async()=>{
 let seen=''
 const server=secure((received,s)=>{seen=received;if(received.endsWith('payload'))s.end('HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n')}),port=await listening(server)
 try{
  expect(await send(port)).toBe(204)
  expect(seen.toLowerCase()).toContain('idempotency-key: job-1')
  expect(seen.toLowerCase()).toContain('content-length: 7')
 }finally{server.close()}
})
it('reports a destination refused by policy as not started',async()=>{
 expect(await failure(deliver(message,[]))).toBeInstanceOf(NotStarted)
})
it('spreads five attempts over more than twenty minutes',()=>{
 const waits=[1,2,3,4].map(backoff)
 expect(waits).toEqual([...waits].sort((a,b)=>a-b))
 expect(waits.reduce((a,b)=>a+b)).toBeGreaterThan(1200)
 expect(Math.max(...waits,backoff(9))).toBeLessThanOrEqual(1800)
})

describe('delivery queue',()=>{
let db:PGlite,box:ReturnType<typeof vault>
const space='00000000-0000-4000-8000-000000000001',ref='00000000-0000-4000-8000-000000000002'
beforeAll(async()=>{db=new PGlite();box=vault(randomBytes(32));await migrate(db)},60000)
beforeEach(async()=>{
 await db.query('truncate ht_space cascade')
 await db.query("insert into ht_space values($1,'s')",[space])
 await db.query("insert into ht_source values($1,$2,'s',null)",[space,ref])
 await db.query("insert into ht_dest values($1,$2,$2,'https://example.org/path','c',$3,true,2)",[space,ref,box.seal(space+':out:'+ref,Buffer.from('k'))])
 await db.query("insert into ht_event(space,id,source,external,digest,body) values($1,$2,$2,'e','d',$3)",[space,ref,box.seal(space+':event:'+ref,Buffer.from('payload'))])
 await db.query('insert into ht_job(space,id,event,dest) values($1,$2,$2,$2)',[space,ref])
})
afterAll(()=>db.close())
const run=async(send:Parameters<typeof step>[3],vaultKey=box)=>{
 await db.query("update ht_job set due=now() where state in ('queued','retry')")
 await step(db,vaultKey,[],send)
 const [job]=await all(db,'select state from ht_job'),attempts=await all(db,'select code,result from ht_attempt order by n')
 return {state:job.state,last:attempts.at(-1)}
}
it('retries a send that never started and dead-letters it at the attempt limit',async()=>{
 const refuse=async()=>{throw new NotStarted('refused')}
 expect(await run(refuse)).toEqual({state:'retry',last:{code:null,result:'not sent, retry'}})
 expect(await run(refuse)).toEqual({state:'dead',last:{code:null,result:'not sent, dead'}})
})
it('never retries an ambiguous transport failure',async()=>{
 expect((await run(async()=>{throw Error('socket hang up')})).state).toBe('uncertain')
 let sent=false
 await run(async()=>{sent=true;return 200})
 expect(sent).toBe(false)
})
it.each([500,502,503,504])('holds HTTP %i for review because the receiver may have acted',async code=>{
 expect((await run(async()=>code)).state).toBe('uncertain')
})
it.each([408,429])('retries HTTP %i because the receiver declined the request',async code=>{
 expect((await run(async()=>code)).state).toBe('retry')
})
it('treats an unreadable stored message as not started',async()=>{
 let sent=false
 expect((await run(async()=>{sent=true;return 200},vault(randomBytes(32)))).state).toBe('retry')
 expect(sent).toBe(false)
})
})
