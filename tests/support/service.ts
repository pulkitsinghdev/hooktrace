import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHmac,randomBytes} from 'node:crypto'
import {expect} from 'vitest'
import {platform,type Options} from '../../src/platform/server.ts'
import {mac,vault} from '../../src/platform/store.ts'
import type {Mail} from '../../src/platform/mail.ts'
import {open} from './database.ts'

export type Json=any // eslint-disable-line @typescript-eslint/no-explicit-any
export const passphrase='a long test passphrase'
// A real HTTP server on a disposable store. Email is captured, never sent.
export async function service(kind:'pglite'|'postgres',options:Partial<Options>={}){
 const db=await open(kind),box=vault(randomBytes(32)),mails:Mail[]=[],wakes:number[]=[]
 const server=createServer().listen(0,'127.0.0.1')
 await once(server,'listening')
 const address=server.address()
 if(!address||typeof address==='string')throw Error('No port')
 const root='http://127.0.0.1:'+address.port
 server.on('request',platform({db,box,origin:root,policy:{},accounts:'local',mail:async m=>{mails.push(m)},wake:()=>wakes.push(1),clientIp:'x-test-ip',...options}))
 const call=async(path:string,cookie='',body?:object,expected=200,headers:Record<string,string>={})=>{
  const res=await fetch(root+path,{method:body?'POST':'GET',headers:{cookie,origin:root,'X-HookTrace':'workspace','content-type':'application/json',...headers},body:body?JSON.stringify(body):undefined})
  const data:Json=await res.json()
  expect(res.status,path+' '+JSON.stringify(data)).toBe(expected)
  return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]??'',headers:res.headers}
 }
 const account=async(login:string)=>(await call('/account/register','',{login,password:passphrase})).cookie
 const workspace=async(cookie:string,name='One')=>'/workspace/'+(await call('/workspace',cookie,{name})).data.id
 const push=async(source:{id:string,secret:string},id:string,body='private-data',extra:{time?:string,headers?:Record<string,string>,secret?:string}={})=>{
  const time=extra.time??String(Math.floor(Date.now()/1000))
  const res=await fetch(root+'/hooks/'+source.id,{method:'POST',body,headers:{'content-type':'application/json','ht-time':time,'ht-id':id,'ht-signature':mac(extra.secret??source.secret,time,id,Buffer.from(body)),...extra.headers}})
  return {status:res.status,data:await res.json() as Json}
 }
 return {db,box,root,mails,wakes,call,account,workspace,push,close:async()=>{server.close();server.closeAllConnections();await db.close()}}
}
export type Service=Awaited<ReturnType<typeof service>>
export const sign=(secret:string,...parts:string[])=>createHmac('sha256',secret).update(parts.join('')).digest('hex')
