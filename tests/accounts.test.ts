import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest'
import {limitedMailer} from '../src/platform/mail.ts'
import {passphrase,service,type Service} from './support/service.ts'

describe.each(['pglite','postgres'] as const)('email accounts on %s',kind=>{
let s:Service,n=0,ip=0
const register=(login:string,password=passphrase,expected=202)=>s.call('/account/register','',{login,password,terms:true},expected,{'x-test-ip':'1.1.1.'+ip++})
const link=(kind:string)=>/#(verify|reset|invite)=([a-f0-9]{64})/.exec(s.mails.at(-1)!.text)?.slice(1).join('=')?.replace(kind+'=','')??''
const post=(path:string,body:object,expected=200,cookie='')=>s.call(path,cookie,body,expected,{'x-test-ip':'1.1.1.'+ip++})
const member=async(login:string)=>{await register(login);return (await post('/account/verify',{token:link('verify'),password:passphrase})).cookie}
const fresh=()=>'user'+n+++'@mail.example'
beforeAll(async()=>{s=await service(kind,{accounts:'email'})},60000)
beforeEach(()=>{s.mails.length=0})
afterAll(()=>s?.close())

it('requires a verified mailbox before the first session',async()=>{
 const login=fresh(),r=await register(login)
 expect(r.cookie).toBe('');expect(s.mails).toHaveLength(1);expect(s.mails[0].to).toBe(login)
 expect((await post('/account/login',{login,password:passphrase},403)).data.code).toBe('unverified')
 const token=link('verify')
 expect((await post('/account/verify',{token,password:passphrase})).cookie).toMatch(/^ht_local_session=[a-f0-9]{64}$/)
 await post('/account/verify',{token,password:passphrase},410)
})
it('does not let someone who registered another address keep its password',async()=>{
 const login=fresh()
 await register(login,'the attacker passphrase')
 await register(login,'the owner passphrase')
 // The mailbox owner holds the link but not the attacker's password.
 await post('/account/verify',{token:link('verify'),password:'the owner passphrase'},401)
 await post('/account/forgot',{login},202)
 await post('/account/reset',{token:link('reset'),password:'the owner passphrase'})
 await post('/account/login',{login,password:'the attacker passphrase'},401)
 expect((await post('/account/login',{login,password:'the owner passphrase'})).cookie).not.toBe('')
})
it('answers the same way for new, existing and unknown addresses',async()=>{
 const login=fresh();await member(login);s.mails.length=0
 const known=await register(login),unknown=await register(fresh())
 expect(known.data).toEqual(unknown.data);expect(s.mails.map(m=>m.subject)).toEqual(['You already have a HookTrace account','Verify your HookTrace email'])
 expect((await post('/account/forgot',{login:fresh()},202)).data).toEqual((await post('/account/forgot',{login},202)).data)
 expect((await post('/account/login',{login:fresh(),password:passphrase},401)).data).toEqual((await post('/account/login',{login,password:'not the passphrase'},401)).data)
})
it('ends every session and link after a password reset',async()=>{
 const login=fresh(),cookie=await member(login)
 await post('/account/forgot',{login},202);const token=link('reset')
 expect(await s.db.sql('select 1 from ht_token where digest=$1',token)).toEqual([])
 await post('/account/reset',{token,password:'a different passphrase'})
 await s.call('/workspace',cookie,undefined,401);await post('/account/reset',{token,password:'a third passphrase'},410)
})
it('expires links',async()=>{
 const login=fresh();await member(login);await post('/account/forgot',{login},202)
 await s.db.sql("update ht_token set expires=now()-interval '1 second'")
 await post('/account/reset',{token:link('reset'),password:'a different passphrase'},410)
})
it('issues a new session at each sign-in and ignores a planted one',async()=>{
 const login=fresh(),first=await member(login),planted='ht_local_session='+'a'.repeat(64)
 const next=(await s.call('/account/login',planted,{login,password:passphrase},200,{'x-test-ip':'2.2.2.2'})).cookie
 expect(next).not.toBe(planted);expect(next).not.toBe(first);await s.call('/workspace',planted,undefined,401)
})
it('limits password guesses for one account across addresses',async()=>{
 const login=fresh();await member(login)
 for(let i=0;i<10;i++)await post('/account/login',{login,password:'wrong passphrase '+i},401)
 await post('/account/login',{login,password:passphrase},429)
},30000)
it('requires accepted terms',async()=>{await post('/account/register',{login:fresh(),password:passphrase},422)})
it('changes the password and signs out other sessions',async()=>{
 const login=fresh(),one=await member(login),two=(await post('/account/login',{login,password:passphrase})).cookie
 await post('/workspace/account/password',{current:'not the passphrase',password:'a different passphrase'},403,one)
 await post('/workspace/account/password',{current:passphrase,password:'a different passphrase'},200,one)
 await s.call('/workspace',one);await s.call('/workspace',two,undefined,401)
})
it('limits how many invitation emails one owner can cause, even across workspaces',async()=>{
 const host=await member('host-limit@mail.example'),first=await s.workspace(host),send=(w:string,n:number,status=200)=>s.call(w+'/invite',host,{login:'guest'+n+'@mail.example',role:'viewer'},status)
 for(let n=0;n<10;n++){const {data}=await send(first,n);await s.call(first+'/uninvite',host,{id:data.id})}
 const before=s.mails.length
 expect((await send(first,10,429)).data.code).toBe('invite_limit')
 expect((await send(await s.workspace(host,'Two'),11,429)).data.code).toBe('invite_limit');expect(s.mails).toHaveLength(before)
})
it('lets only the invited, verified address accept an invitation once',async()=>{
 const owner=await member(fresh()),guest=fresh(),w=await s.workspace(owner)
 const invite=(await s.call(w+'/invite',owner,{login:guest,role:'operator'})).data
 expect(invite.emailed).toBe(true);const token=link('invite')
 const other=await member(fresh()),joined=await member(guest)
 await s.call('/workspace/accept',other,{token},410);await s.call('/workspace/accept',joined,{token});await s.call('/workspace/accept',joined,{token},410)
 expect((await s.call(w,joined)).data.role).toBe('operator')
 await s.call(w+'/invite',owner,{login:guest,role:'viewer'},409)
 await s.call(w+'/leave',owner,{},409);await s.call(w+'/leave',joined,{});await s.call(w,joined,undefined,403)
 // Public accounts cannot be added without their consent, and the reply does not reveal whether they exist.
 const a=await s.call(w+'/member',owner,{login:guest,role:'viewer'},404),b=await s.call(w+'/member',owner,{login:fresh(),role:'viewer'},404)
 expect(a.data).toEqual(b.data)
})
it('deletes an account, its owned workspaces and its identity in shared history',async()=>{
 const login=fresh(),leaving=await member(login),host=await member(fresh()),shared=await s.workspace(host,'Shared'),own=(await s.workspace(leaving,'Mine')).split('/')[2]
 await s.call(shared+'/invite',host,{login,role:'operator'});await s.call('/workspace/accept',leaving,{token:link('invite')})
 await post('/workspace/account/delete',{password:'not the passphrase'},403,leaving);await post('/workspace/account/delete',{password:passphrase},200,leaving)
 expect(await s.db.sql('select 1 from ht_account where login=$1',login)).toEqual([]);expect(await s.db.sql('select 1 from ht_space where id=$1',own)).toEqual([])
 const history=(await s.call(shared,host)).data.history
 expect(history.some((h:{kind:string,actor:null|string})=>h.kind==='invitation accepted'&&h.actor===null)).toBe(true)
})
it('stops sending at the daily email allowance',async()=>{
 await s.db.sql('delete from ht_mail')
 let sent=0
 const mail=limitedMailer(s.db,async()=>{sent++},2),message={to:'x',subject:'',text:''}
 await mail(message);await mail(message);await expect(mail(message)).rejects.toThrow('allowance');expect(sent).toBe(2)
})
})
it('keeps registration closed, or behind a code, when configured',async()=>{
 const closed=await service('pglite',{accounts:'email',signup:'closed'})
 try{expect((await closed.call('/account/register','',{login:'a@mail.example',password:passphrase,terms:true},403)).data.code).toBe('signup_closed')}finally{await closed.close()}
 const coded=await service('pglite',{accounts:'email',accessCode:'invited-people',limits:{accounts:1}})
 try{
  const body={login:'a@mail.example',password:passphrase,terms:true}
  await coded.call('/account/register','',{...body,code:'guess'},403);await coded.call('/account/register','',{...body,code:'invited-people'},202)
  expect((await coded.call('/account/register','',{...body,login:'b@mail.example',code:'invited-people'},503)).data.code).toBe('beta_full')
 }finally{await coded.close()}
},60000)
