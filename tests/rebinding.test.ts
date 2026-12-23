import {expect,it,vi} from 'vitest'
import type {RequestOptions} from 'node:https'
import {EventEmitter} from 'node:events'

const calls=vi.hoisted(()=>[] as RequestOptions[])
vi.mock('node:https',()=>({request:(_url:string,o:RequestOptions)=>{
 calls.push(o)
 const r=new EventEmitter();setImmediate(()=>r.emit('error',Object.assign(Error('stop'),{code:'STOP'})))
 return r
}}))
import {NotStarted,deliver} from '../src/platform/network.ts'

it('dials only the address that was checked, even when DNS changes afterwards',async()=>{
 const answers=[['8.8.8.8'],['127.0.0.1']];let asked=0
 const dns={txt:async()=>['hooktrace=c'],addresses:async()=>answers[asked++]}
 await expect(deliver({url:'https://hooks.customer-site.com/path',challenge:'c',method:'dns',key:'k',id:'1',body:Buffer.from('x')},{},dns)).rejects.toBeInstanceOf(NotStarted)
 expect(asked).toBe(1);expect(calls).toHaveLength(1)
 const dialled=await new Promise(ok=>calls[0].lookup!('ignored.example',{},(_e,address)=>ok(address)))
 expect(dialled).toBe('8.8.8.8')
 expect(calls[0]).toMatchObject({servername:'hooks.customer-site.com',rejectUnauthorized:true,agent:false,minVersion:'TLSv1.2'})
})
