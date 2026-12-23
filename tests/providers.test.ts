import {afterAll,beforeAll,describe,expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
import Stripe from 'stripe'
import {sign as githubSign} from '@octokit/webhooks-methods'
import {service,sign,type Json,type Service} from './support/service.ts'

const fixture=(name:string)=>readFileSync('fixtures/providers/'+name,'utf8')
let s:Service,cookie:string,w:string
const post=async(id:string,body:string,headers:Record<string,string>)=>{
 const r=await fetch(s.root+'/hooks/'+id,{method:'POST',body,headers:{'content-type':'application/json',...headers}})
 return {status:r.status,data:await r.json() as Json}
}
beforeAll(async()=>{s=await service('pglite');cookie=await s.account('owner');w=await s.workspace(cookie)},60000)
afterAll(()=>s?.close())

describe('GitHub',()=>{
 let source:Json
 const body=fixture('github-push.json')
 beforeAll(async()=>{source=(await s.call(w+'/source',cookie,{name:'GitHub',provider:'github'})).data})
 const headers=async(id:string,secret=source.secret,text=body)=>({'x-github-event':'push','x-github-delivery':id,'x-hub-signature-256':await githubSign(secret,text)})
 it('accepts a delivery signed by the official library',async()=>{
  const r=await post(source.id,body,await headers('72d3162e-cc78-11e3-81ab-4c9367dc0958'))
  expect(r.status).toBe(202)
  expect((await s.call(w+'/events/'+r.data.id,cookie)).data).toMatchObject({kind:'push',external:'72d3162e-cc78-11e3-81ab-4c9367dc0958'})
 })
 it('treats a replayed body under a new, unsigned delivery ID as a duplicate',async()=>{
  expect(await post(source.id,body,await headers('00000000-cc78-11e3-81ab-4c9367dc0958'))).toMatchObject({status:200,data:{message:'duplicate'}})
 })
 it('rejects a wrong secret, a changed body and the old SHA-1 header',async()=>{
  expect((await post(source.id,body,await headers('a1','wrong'))).status).toBe(401)
  expect((await post(source.id,body+' ',await headers('a2'))).status).toBe(401)
  expect((await post(source.id,body,{'x-github-delivery':'a3','x-hub-signature':'sha1=abc'})).status).toBe(400)
 })
 it('matches the signature example published by GitHub',()=>{
  expect(sign("It's a Secret to Everybody",'Hello, World!')).toBe('757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17')
 })
})
describe('Stripe',()=>{
 let source:Json
 const secret='whsec_'+'a1B2'.repeat(8),body=fixture('stripe-payment.json')
 const header=(o:{timestamp?:number,secret?:string,payload?:string}={})=>new Stripe('sk_test_unused').webhooks.generateTestHeaderString({payload:body,secret,...o})
 beforeAll(async()=>{
  source=(await s.call(w+'/source',cookie,{name:'Stripe',provider:'stripe'})).data
  expect(source).toMatchObject({next:'secret'});expect(source.secret).toBeUndefined()
 })
 it('stays closed until the provider secret is saved',async()=>{
  expect((await post(source.id,body,{'stripe-signature':header()})).status).toBe(401)
  await s.call(w+'/secret',cookie,{id:source.id,secret:'not-a-secret'},422);await s.call(w+'/secret',cookie,{id:source.id,secret})
 })
 it('accepts a delivery signed by the official library once',async()=>{
  const r=await post(source.id,body,{'stripe-signature':header()})
  expect(r.status).toBe(202)
  expect((await s.call(w+'/events/'+r.data.id,cookie)).data).toMatchObject({kind:'payment_intent.succeeded',external:'evt_test_0001'})
  expect((await post(source.id,body,{'stripe-signature':header()})).status).toBe(200)
 })
 it('rejects old timestamps, wrong secrets and changed bodies',async()=>{
  for(const bad of [header({timestamp:Math.floor(Date.now()/1000)-600}),header({secret:'whsec_'+'z'.repeat(32)}),header({payload:body+' '})])
   expect((await post(source.id,body,{'stripe-signature':bad})).status).toBe(401)
  expect((await post(source.id,body,{'stripe-signature':'v1=abc'})).status).toBe(400)
 })
 it('refuses to generate a secret that only the provider can issue',async()=>{await s.call(w+'/rotate',cookie,{id:source.id},409)})
})
