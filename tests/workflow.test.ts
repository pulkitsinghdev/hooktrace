import {it,expect} from 'vitest'
import {rmSync} from 'node:fs'
import {onceOnly,read,create,folder,save,history} from '../src/store.ts'
import {decide,reconcile,redact} from '../src/policy.mjs'
import {receipt} from '../src/worker.ts'
it('rejects incomplete worker data',()=>expect(receipt.safeParse({ok:true}).success).toBe(false))
it('never accepts partial evidence',()=>{
 expect(decide('tirion',true,'OK')).toBe('accepted')
 expect(decide('reference',true,'OK')).toBe('reference only')
 expect(decide('tirion',true,'pending')).toBe('human review')
 expect(decide('tirion',false,'OK')).toBe('rejected')
 expect(decide('tirion',true,'ERROR')).toBe('rejected')
})
it('disallows a blind worker retry',()=>expect(reconcile('worker',true,false)).toBe('review'))
it('removes sensitive fields',()=>{
 for(const value of ['Authorization: Bearer example','token=example','api_key: example','whsec_example','signature: example'])
   expect(redact(value)).not.toContain('example')
})
it('reuses durable results after a checkpoint gap',async()=>{
 const {id}=create('demo','unit-test')
 try{
   let calls=0
   const fn=async()=>({value:++calls})
   save(id,'checkpoint',{nextNodeIds:['map']})
   await onceOnly(id,'map',fn)
   await onceOnly(id,'map',fn)
   expect(calls).toBe(1)
   expect(read(id,'map')).toEqual({value:1})
   expect(read(id,'checkpoint')).toEqual({nextNodeIds:['map']})
   expect(history(id).at(-1)?.event).toBe('skipped')
   save(id,'worker-started',{operation:id+'/worker'})
   await expect(onceOnly(id,'worker',fn)).rejects.toThrow('Uncertain')
   expect(calls).toBe(1)
 }finally{rmSync(folder(id),{recursive:true,force:true})}
})
