import {execFile,spawn,type ChildProcess} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {afterAll,beforeAll,expect,it} from 'vitest'
import pg from 'pg'
import {config} from '../src/platform/config.ts'
import {pglite} from '../src/platform/db.ts'
import {first,migrate} from '../src/platform/migrations.ts'
import {childEnv,loader} from './support/child.ts'
import {cluster} from './support/cluster.ts'

// These tests start the real commands as separate processes in a temporary folder.
const dir=mkdtempSync(join(tmpdir(),'hooktrace-hosted-')),script=(name:string)=>resolve('src/platform/'+name),children:ChildProcess[]=[]
let c:Awaited<ReturnType<typeof cluster>>,owner:string
beforeAll(async()=>{
 c=await cluster()
 const client=new pg.Client(c.owner+'postgres');await client.connect();await client.query('create database hosted');await client.query('create database copy');await client.end()
 owner=c.owner+'hosted'
},60000)
afterAll(async()=>{for(const p of children)p.kill('SIGKILL');await c?.close();rmSync(dir,{recursive:true,force:true})})
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const a=s.address() as {port:number};s.close();await once(s,'close');return a.port}
const run=(name:string,args:string[],extra:Record<string,string>)=>new Promise<{code:number,out:string}>(done=>execFile(process.execPath,[...loader,script(name),...args],{cwd:dir,env:childEnv(dir,extra),timeout:30000},(e,out,err)=>done({code:typeof e?.code==='number'?e.code:e?-1:0,out:out+err})))
const admin=(args:string[],url=owner)=>run('admin.ts',args,{HOOKTRACE_OWNER_URL:url})
function launch(name:string,extra:Record<string,string>){
 const p=spawn(process.execPath,[...loader,script(name)],{cwd:dir,env:childEnv(dir,extra),stdio:['ignore','pipe','pipe']}),log={text:''}
 for(const s of [p.stdout,p.stderr])s.on('data',d=>{log.text+=d})
 children.push(p);return {p,log}
}
async function until<T>(get:()=>Promise<T|undefined|false>,what:string,ms=25000):Promise<T>{
 for(const end=Date.now()+ms;Date.now()<end;await new Promise(r=>setTimeout(r,100))){const v=await get().catch(()=>undefined);if(v)return v}
 throw Error('Timed out: '+what)
}
const status=(url:string)=>fetch(url,{signal:AbortSignal.timeout(5000)}).then(r=>r.status)

const good={HOOKTRACE_ORIGIN:'https://hooktrace.example.com',HOOKTRACE_DATABASE_URL:'postgres://secret-host/db',HOOKTRACE_MASTER_KEYS:'1:'+Buffer.alloc(32,7).toString('base64'),HOOKTRACE_MAIL_FROM:'beta@example.com',BREVO_API_KEY:'secret-mail-key'}
it('accepts complete settings, keeps signup closed by default and names only the bad ones',()=>{
 expect(config(good)).toMatchObject({HOOKTRACE_SIGNUP:'closed',origin:good.HOOKTRACE_ORIGIN,HOOKTRACE_MAIL_DAILY:90})
 expect(config({...good,HOOKTRACE_ORIGIN:'',RENDER_EXTERNAL_URL:'https://x.onrender.com/'}).origin).toBe('https://x.onrender.com')
 for(const [change,name] of [[{HOOKTRACE_ORIGIN:'http://example.com'},'HOOKTRACE_ORIGIN'],[{HOOKTRACE_ORIGIN:'https://a.example/path'},'HOOKTRACE_ORIGIN'],[{HOOKTRACE_MASTER_KEYS:'1:c2hvcnQ='},'HOOKTRACE_MASTER_KEYS'],[{BREVO_API_KEY:''},'RESEND_API_KEY'],[{TURNSTILE_SITE_KEY:'x'},'TURNSTILE_SECRET_KEY'],[{HOOKTRACE_SIGNUP:'open'},'registration is open'],[{HOOKTRACE_DATABASE_URL:''},'HOOKTRACE_DATABASE_URL']] as const){
  let message='';try{config({...good,...change})}catch(e){message=(e as Error).message}
  expect(message).toContain(name);expect(message).not.toMatch(/secret-host|secret-mail|c2hvcnQ/)
 }
})
it('sets up, serves, survives a database restart, backs up and stops cleanly',async()=>{
 const setup=await admin(['setup']);expect(setup.code,setup.out).toBe(0)
 const file=join(dir,'runs/hosted/web.env'),text=readFileSync(file,'utf8'),web=Object.fromEntries(text.trim().split('\n').map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]))
 expect(statSync(file).mode&0o777).toBe(0o600);expect(statSync(join(dir,'runs/hosted/master-keys')).mode&0o777).toBe(0o600)
 const password=new URL(web.HOOKTRACE_DATABASE_URL).password;expect(setup.out).not.toContain(password)
 expect((await admin(['setup'])).code).toBe(1)
 const port=await freePort(),origin='http://127.0.0.1:'+port,settings={...web,HOOKTRACE_ORIGIN:origin,PORT:String(port),HOOKTRACE_MAIL_FROM:'beta@example.com',BREVO_API_KEY:'unused-mail-key',RENDER_GIT_COMMIT:'abcdef1234567890'}
 // The owner role could change policies, so the web process refuses it.
 const refused=await run('hosted.ts',[],{...settings,HOOKTRACE_DATABASE_URL:owner});expect(refused.code).toBe(1);expect(refused.out).toContain('restricted hooktrace_web role');expect(refused.out).not.toContain(new URL(owner).password)
 const {p,log}=launch('hosted.ts',settings)
 await until(async()=>await status(origin+'/ready')===200,'service ready '+log.text)
 expect(await (await fetch(origin+'/health')).json()).toMatchObject({ok:true,revision:'abcdef123456'})
 expect(await (await fetch(origin+'/config')).json()).toEqual({accounts:'email',signup:'closed',accessCode:false,captcha:null,contact:null})
 const post=(path:string,body:object)=>fetch(origin+path,{method:'POST',headers:{origin,'X-HookTrace':'workspace','content-type':'application/json'},body:JSON.stringify(body)}).then(r=>r.status)
 expect(await post('/account/register',{login:'a@example.com',password:'a long test passphrase',terms:true})).toBe(403)
 expect(await post('/account/login',{login:'a@example.com',password:'a long test passphrase'})).toBe(401)
 await c.stop()
 expect(await status(origin+'/health')).toBe(200);expect(await post('/account/login',{login:'a@example.com',password:'a long test passphrase'})).toBe(500)
 await c.start();await until(async()=>await post('/account/login',{login:'a@example.com',password:'a long test passphrase'})===401,'recovery after database restart')
 const checked=await admin(['check']);expect(checked.code,checked.out).toBe(0)
 expect(JSON.parse((await admin(['status'])).out)).toMatchObject({openIncidents:0})
 const db=new pg.Client(owner);await db.connect()
 await db.query("with a as (insert into ht_account(login,salt,verifier) values('abuse@example.com','s','v') returning id),w as (insert into ht_space(name) values('Abuse') returning id) insert into ht_member select w.id,a.id,'owner' from a,w")
 const missing=await admin(['remove','nobody@example.com']);expect(missing.code).toBe(1);expect(missing.out).toContain('No account')
 const removed=await admin(['remove','abuse@example.com']);expect(removed.code,removed.out).toBe(0);expect(JSON.parse(removed.out)).toEqual({removed:true,workspacesDeleted:1})
 expect((await db.query('select 1 from ht_account union all select 1 from ht_space')).rows).toEqual([]);await db.end()
 const saved=await admin(['backup']);expect(saved.code,saved.out).toBe(0)
 expect((await admin(['migrate'],c.owner+'copy')).code).toBe(0)
 const back=await admin(['restore',JSON.parse(saved.out).file],c.owner+'copy');expect(back.code,back.out).toBe(0)
 p.kill('SIGTERM');await once(p,'exit');expect(p.exitCode).toBe(0)
 for(const x of [password,web.HOOKTRACE_MASTER_KEYS,'unused-mail-key','a@example.com'])expect(log.text).not.toContain(x)
 expect(log.text).toContain('"event":"stopped"')
},90000)
it('refuses to upgrade an older local store until asked, then backs it up first',async()=>{
 const data=join(dir,'local'),old=pglite(join(data,'db'))
 mkdirSync(data,{recursive:true,mode:0o700});writeFileSync(join(data,'master'),Buffer.alloc(32,3),{mode:0o600})
 await migrate(old,[first]);await old.owner(t=>t.script("insert into ht_account(login,salt,verifier) values('old-user','s','v')"));await old.close()
 const port=await freePort(),settings={HOOKTRACE_DATA:data,HOOKTRACE_PORT:String(port)}
 const refused=await run('start.ts',[],settings);expect(refused.code,refused.out).toBe(2);expect(refused.out).toContain('Nothing was changed');expect(existsSync(join(data,'backups'))).toBe(false)
 const {p,log}=launch('start.ts',{...settings,HOOKTRACE_UPGRADE:'1'})
 const codes=new Set<number>()
 await until(async()=>{const code=await status('http://127.0.0.1:'+port+'/ready');codes.add(code);return code===200},'local upgrade '+log.text)
 expect(codes).toContain(503)
 p.kill('SIGTERM');await once(p,'exit')
 const [stamp]=readdirSync(join(data,'backups')),copy=pglite(join(data,'backups',stamp,'db'))
 expect(await copy.owner(async t=>(await t.query('select max(version) as v from ht_version')).rows[0].v)).toBe(1);await copy.close()
 const now=pglite(join(data,'db'));expect(await now.owner(async t=>(await t.query('select login from ht_account')).rows)).toEqual([{login:'old-user'}]);await now.close()
},90000)
it('reports feedback, changes the encryption key, finds inconsistent records and refuses incomplete commands',async()=>{
 const url=c.owner+'operator',keys=join(dir,'operator-keys'),old='1:'+Buffer.alloc(32,1).toString('base64'),operator=(args:string[],key=keys)=>run('admin.ts',args,{HOOKTRACE_OWNER_URL:url,HOOKTRACE_KEY_FILE:key})
 const server=new pg.Client(c.owner+'postgres');await server.connect();await server.query('create database operator');await server.end()
 const unknown=await operator(['unknown']);expect(unknown.code).toBe(1);expect(unknown.out).toContain('Usage')
 const none=await run('admin.ts',['status'],{});expect(none.code).toBe(1);expect(none.out).toContain('HOOKTRACE_OWNER_URL')
 const early=await operator(['status']);expect(early.code).toBe(1);expect(early.out).toMatch(/^Database error 42/m);expect(early.out).not.toContain(new URL(url).password)
 expect((await operator(['migrate'])).out).toContain('Schema version')
 const db=new pg.Client(url);await db.connect();await db.query("insert into ht_feedback(message) values('Clear reports')")
 expect(JSON.parse((await operator(['feedback'])).out)).toMatchObject([{message:'Clear reports'}])
 writeFileSync(keys,old+'\n',{mode:0o600});const single=await operator(['rekey']);expect(single.code).toBe(1);expect(single.out).toContain('new key first')
 writeFileSync(keys,'2:'+Buffer.alloc(32,2).toString('base64')+','+old+'\n');const changed=await operator(['rekey']);expect(changed.code,changed.out).toBe(0);expect(changed.out).toContain('Re-encrypted values:')
 const missing=await operator(['restore']);expect(missing.code).toBe(1);expect(missing.out).toContain('Pass the backup file')
 await db.query("insert into ht_space(name) values('Orphan')");const problems=await operator(['check']);expect(problems.code).toBe(1);expect(problems.out).toContain('workspace without an owner');await db.end()
},60000)
it('starts a new local workspace with private files and refuses an open folder',async()=>{
 const data=join(dir,'fresh'),port=await freePort(),origin='http://127.0.0.1:'+port,{p,log}=launch('start.ts',{HOOKTRACE_DATA:data,HOOKTRACE_PORT:String(port)})
 await until(async()=>await status(origin+'/ready')===200,'local start '+log.text);expect(statSync(join(data,'master')).mode&0o777).toBe(0o600);expect(await (await fetch(origin+'/config')).json()).toMatchObject({accounts:'local'})
 p.kill('SIGTERM');await once(p,'exit');expect(p.exitCode).toBe(0)
 const open=join(dir,'open');mkdirSync(open,{mode:0o755});expect((await run('start.ts',[],{HOOKTRACE_DATA:open,HOOKTRACE_PORT:String(await freePort())})).code).not.toBe(0);expect(readdirSync(open)).toEqual([])
},60000)
