import {it,expect} from 'vitest'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {platform} from '../src/platform/server.ts'
import {step,eligible,pin,verified} from '../src/platform/delivery.ts'
import {all,mac,migrate,rollbackEmpty,vault} from '../src/platform/store.ts'

it('enforces destination policy before any network request',async()=>{
 for(const ip of ['127.0.0.1','192.168.0.1','169.254.169.254','224.0.0.1','0.0.0.0','100.64.0.1','10.0.0.1','::1','::ffff:127.0.0.1','fc00::1','2001:db8::1','fe80::1','168.63.129.16']){
  expect(()=>pin(['8.8.8.8',ip])).toThrow()
 }
 expect(pin(['8.8.8.8'])).toBe('8.8.8.8')
 for(const url of ['http://example.org/x','https://127.0.0.1/x','https://user@example.org/x','https://example.org:444/x','https://example.org/x?url=a','https://example.org/../x'])
  expect(()=>eligible(url,[url])).toThrow()
 await expect(verified('https://example.org/x','no',[])).rejects.toThrow()
})
it('runs migrations, authenticated isolation, signed ingress and durable recovery on PostgreSQL',async()=>{
 const db=new PGlite(),key=randomBytes(32),box=vault(key)
 await migrate(db);await migrate(db);await rollbackEmpty(db);await migrate(db)
 const url='https://example.org/path'
 const {createServer}=await import('node:http')
 const server=createServer().listen(0,'127.0.0.1')
 await once(server,'listening')
 const addr=server.address()
 if(!addr||typeof addr==='string')throw Error()
 const root='http://127.0.0.1:'+addr.port
 try{
  server.on('request',platform(db,key,root,[url]))
  const call=async(path:string,cookie='',body?:object,expected=200)=>{
   const res=await fetch(root+path,{method:body?'POST':'GET',headers:{cookie,origin:root,'X-HookTrace':'workspace','content-type':'application/json'},body:body?JSON.stringify(body):undefined})
   expect(res.status,path).toBe(expected)
   return {data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]??''}
  }
  const creds={login:'owner',password:'a long test passphrase'}
  const a=(await call('/account/register','',creds)).cookie
  const b=(await call('/account/register','',{...creds,login:'reviewer'})).cookie
  const w='/workspace/'+(await call('/workspace',a,{name:'One'})).data.id
  await call(w,'',undefined,401);await call(w,b,undefined,403)
  await call(w+'/source',b,{name:'forged',space:w},403)
  await call(w+'/member',a,{login:'reviewer',role:'operator'})
  await call(w+'/source',b,{name:'x'},403)
  const source=(await call(w+'/source',a,{name:'Inbound'})).data
  const dest=(await call(w+'/destination',a,{source:source.id,url,tries:2})).data
  const ts=String(Math.floor(Date.now()/1000))
  const push=async(id:string,body='private-data',secret=source.secret,time=ts)=>{
   const response=await fetch(root+'/hooks/'+source.id,{method:'POST',body,headers:{'ht-time':time,'ht-id':id,'ht-signature':mac(secret,time,id,Buffer.from(body))}})
   return response.status
  }
  expect(await push('bad','x','wrong')).toBe(401)
  expect(await push('old','x',source.secret,'1700000000')).toBe(401)
  expect(await push('large','a'.repeat(65537))).toBe(413)
  expect(await push('first')).toBe(202)
  expect((await call(w,a)).data.jobs).toHaveLength(0)
  // Inject a verified destination and transport only in this disposable test database.
  await db.query('update ht_dest set verified=true where id=$1',[dest.id])
  const burst=await Promise.all(Array.from({length:10},()=>push('batch')))
  expect(burst.filter(s=>s===202)).toHaveLength(1)
  expect(burst.filter(s=>s===200)).toHaveLength(9)
  expect(await push('batch','different')).toBe(409)
  expect(JSON.stringify(await all(db,'select body from ht_event'))).not.toContain('private-data')
  const next=async(code:number)=>step(db,box,[url],async m=>{expect(m.body.toString()).toBe('private-data');return code})
  await next(429)
  const snapshot=async()=> (await call(w,a)).data
  const job=(await snapshot()).jobs[0]
  expect(job.state).toBe('retry')
  expect(await next(200)).toBe(false)
  await db.query('update ht_job set due=now()')
  await next(429)
  expect((await snapshot()).jobs[0].state).toBe('dead')
  await call(w+'/replay',b,{id:job.id})
  await call(w+'/approve',b,{id:job.id},403)
  await call(w+'/approve',a,{id:job.id})
  await next(204)
  expect((await snapshot()).jobs[0].state).toBe('delivered')
  expect(await next(200)).toBe(false)
  await call(w+'/replay',b,{id:job.id},409)
  expect(await push('loss')).toBe(202)
  await db.query("update ht_job set state='sending',due=now()-interval '2 minutes' where state='queued'")
  expect(await next(204)).toBe(false)
  expect((await snapshot()).jobs.some((j:{state:string})=>j.state==='uncertain')).toBe(true)
  const rotated=(await call(w+'/rotate',a,{id:source.id})).data
  expect(await push('oldkey')).toBe(401)
  await call(w+'/revoke',a,{id:source.id})
  expect(await push('newkey','x',rotated.secret)).toBe(401)
  await call('/workspace/logout',a,{})
  await call(w,a,undefined,401)
  await expect(rollbackEmpty(db)).rejects.toThrow()
 }finally{server.close();await db.close()}
},120000)
