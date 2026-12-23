import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest'
import {alerts} from '../src/platform/alerts.ts'
import {limitedMailer,providerMailer,type Mail} from '../src/platform/mail.ts'
import {service,type Service} from './support/service.ts'

// Providers are never called. These tests read the request that would be sent.
let s:Service,space:string
const sent:Mail[]=[],mail:Mail={to:'owner@example.com',subject:'Hello',text:'Body'}
beforeAll(async()=>{s=await service('postgres');const owner=await s.account('mail-owner');space=(await s.workspace(owner,'Payments')).split('/').at(-1)!;await s.db.sql("update ht_account set login='owner@example.com',verified=now()")},60000)
afterAll(()=>s?.close())
beforeEach(()=>{sent.length=0})
it('builds the request of each provider and reports only the status of a failure',async()=>{
 const post=vi.fn<(url:string,o:RequestInit)=>Promise<Response>>(async()=>new Response('{}')),from={HOOKTRACE_MAIL_FROM:'beta@example.com'}
 expect(providerMailer({})).toBeUndefined();expect(providerMailer(from)).toBeUndefined()
 await providerMailer({...from,BREVO_API_KEY:'key-b'},post as never)!(mail);await providerMailer({...from,RESEND_API_KEY:'key-r'},post as never)!(mail)
 const [brevo,resend]=post.mock.calls.map(([url,o])=>({url,redirect:o.redirect,headers:o.headers as Record<string,string>,body:JSON.parse(String(o.body))}))
 expect(brevo).toMatchObject({url:'https://api.brevo.com/v3/smtp/email',redirect:'error',headers:{'api-key':'key-b'},body:{to:[{email:mail.to}],subject:'Hello',textContent:'Body'}})
 expect(resend).toMatchObject({url:'https://api.resend.com/emails',redirect:'error',headers:{authorization:'Bearer key-r'},body:{to:[mail.to],text:'Body'}})
 post.mockImplementation(async()=>new Response('owner@example.com is blocked',{status:403}));await expect(providerMailer({...from,BREVO_API_KEY:'key-b'},post as never)!(mail)).rejects.toThrow(/^Email provider returned 403$/)
})
it('stops at the free daily allowance and counts again the next day',async()=>{
 await s.db.sql('delete from ht_mail');const send=limitedMailer(s.db,async m=>{sent.push(m)},2)
 await send(mail);await send(mail);await expect(send(mail)).rejects.toThrow('Daily email allowance reached');expect(sent.length).toBe(2)
 await s.db.sql("update ht_mail set day=current_date-1");await send(mail);expect(sent.length).toBe(3)
})
it('alerts the owner at most once an hour, without customer data, and only when wanted',async()=>{
 const failed=vi.fn(),notify=alerts(s.db,async m=>{sent.push(m)},'https://hooktrace.example.com',failed),settled=async(n:number)=>{await vi.waitFor(()=>expect(sent.length).toBe(n));await new Promise(r=>setTimeout(r,150));expect(sent.length).toBe(n)}
 notify({space,kind:'dead'} as never);await settled(1);expect(sent[0].to).toBe('owner@example.com');expect(sent[0].text).toContain('A delivery in "Payments" stopped after its last attempt');expect(sent[0].text).toContain('https://hooktrace.example.com')
 notify({space,kind:'uncertain'} as never);await settled(1)
 await s.db.sql("update ht_space set alerted=now()-interval '2 hours'");notify({space,kind:'uncertain'} as never);await settled(2);expect(sent[1].text).toContain('uncertain outcome and was not retried')
 await s.db.sql('update ht_space set alerted=null,alerts=false');notify({space,kind:'dead'} as never);await settled(2)
 await s.db.sql('update ht_space set alerts=true');alerts(s.db,async()=>{throw Error('provider down')},'https://hooktrace.example.com',failed)({space,kind:'dead'} as never);await vi.waitFor(()=>expect(failed).toHaveBeenCalledTimes(1))
})
