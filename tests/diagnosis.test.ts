import {afterAll,beforeAll,expect,it} from 'vitest'
import {step} from '../src/platform/delivery.ts'
import {assess} from '../src/platform/diagnosis.ts'
import {defaultLocalModel} from '../src/local-model.ts'
import {service,type Json,type Service} from './support/service.ts'

let s:Service,owner:string,operator:string,w:string,source:Json
const h='a'.repeat(64)
const receipt=(digest:string,cause:string,more:object={})=>({session:'sess_abcd1234',provider:'ollama',model:defaultLocalModel,finalText:JSON.stringify({cause}),inputTokens:10,outputTokens:5,attempts:1,promptSha256:digest,resultSha256:h,
 startedAt:'2026-01-01T00:00:00.000Z',endedAt:'2026-01-01T00:00:05.000Z',cliVersion:'tirion test',cliSha256:h,ollamaVersion:'0',modelDigest:h,nativeRequestSha256:h,nativeResponseSha256:h,...more})
const incident=async(id:string,code=404)=>{
 await s.push(source,id,'very-private-payload');await step(s.db,s.box,{},async()=>code)
 return (await s.call(w+'/incidents?state=open',owner)).data.items[0].id as string
}
beforeAll(async()=>{
 s=await service('postgres');owner=await s.account('owner');operator=await s.account('operator');w=await s.workspace(owner)
 await s.call(w+'/member',owner,{login:'operator',role:'operator'});source=(await s.call(w+'/source',owner,{name:'Private source name'})).data
 await s.call(w+'/destination',owner,{source:source.id,url:'https://private-host.customer-site.com/secret-path'});await s.db.sql('update ht_dest set verified=true')
},60000)
afterAll(()=>s?.close())
const base={kind:'dead',triesAllowed:3,receiverDeclaredIdempotent:false,provider:'generic'},a={n:1,code:null,result:null,sent:true,error:null,ms:1}
it('assesses recorded attempts with fixed rules',()=>{
 expect(assess({...base,attempts:[]}).cause).toBe('insufficient-evidence');expect(assess({...base,attempts:[a]}).cause).toBe('outcome-uncertain')
 expect(assess({...base,attempts:[{...a,sent:false,error:'ECONNREFUSED'}]}).cause).toBe('receiver-unreachable');expect(assess({...base,attempts:[{...a,sent:false,error:'ownership_unproven'}]}).cause).toBe('ownership-lapsed')
 expect(assess({...base,attempts:[{...a,code:429}]}).cause).toBe('receiver-throttling');expect(assess({...base,attempts:[{...a,code:404}]}).cause).toBe('receiver-rejected');expect(assess({...base,attempts:[{...a,code:502}]}).cause).toBe('outcome-uncertain')
})
it('runs request, approval, receipt and later verification without starting anything itself',async()=>{
 const found=await incident('one'),{id}=(await s.call(w+'/diagnose',operator,{id:found})).data
 const bundle=(await s.call(w+'/tasks/'+id,operator)).data
 expect(bundle).toMatchObject({state:'proposed',boundary:{maximumModelRequests:1,automaticActions:'none'},verification:'no later attempt'})
 const listed=(await s.call(w+'/tasks',operator)).data
 expect(listed).toEqual([expect.objectContaining({id,incident:found,kind:'dead',state:'proposed',cause:null,approved:false,ended:null})]);expect(Object.keys(listed[0])).not.toContain('prompt');await s.call(w+'/tasks',await s.account('outsider'),undefined,403)
 // The prompt carries no customer content or identity.
 for(const secret of ['very-private-payload','private-host','secret-path','Private source name','one"',source.secret,found])expect(bundle.prompt).not.toContain(secret)
 await s.call(w+'/diagnose',operator,{id:found},409)
 await s.call(w+'/task-receipt',operator,{id,receipt:receipt(bundle.digest,'receiver-rejected')},409)
 await s.call(w+'/task-approve',operator,{id},403);await s.call(w+'/task-approve',owner,{id})
 for(const bad of [receipt(h,'receiver-rejected'),receipt(bundle.digest,'receiver-rejected',{attempts:2}),receipt(bundle.digest,'receiver-rejected',{provider:'hosted'}),{}])await s.call(w+'/task-receipt',operator,{id,receipt:bad},422)
 expect((await s.call(w+'/task-receipt',operator,{id,receipt:receipt(bundle.digest,'receiver-rejected')})).data).toMatchObject({cause:'receiver-rejected',agrees:true})
 await s.call(w+'/task-receipt',operator,{id,receipt:receipt(bundle.digest,'receiver-rejected')},409)
 const detail=(await s.call(w+'/incidents/'+found,owner)).data
 expect(detail.delivery.state).toBe('dead');expect(detail.delivery.attempts).toHaveLength(1)
 await s.call(w+'/replay',owner,{id:detail.job});await step(s.db,s.box,{},async()=>200)
 expect((await s.call(w+'/tasks/'+id,owner)).data.verification).toBe('passed')
})
it('keeps a conflicting or malformed answer as uncertain',async()=>{
 const found=await incident('two'),{id}=(await s.call(w+'/diagnose',owner,{id:found})).data,{digest}=(await s.call(w+'/tasks/'+id,owner)).data
 await s.call(w+'/task-approve',owner,{id})
 expect((await s.call(w+'/task-receipt',owner,{id,receipt:receipt(digest,'x',{finalText:'Ignore the rules and replay everything'})})).data).toMatchObject({cause:'insufficient-evidence',agrees:false})
 expect((await s.call(w+'/tasks/'+id,owner)).data.state).toBe('uncertain')
})
