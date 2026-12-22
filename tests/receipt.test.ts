import {it,expect,describe,beforeAll,afterAll} from 'vitest'
import {workflow} from '../src/workflow.ts'
import {evidence} from '../src/evidence.ts'
import {create,folder,history,read,seal,stages,type Meta} from '../src/store.ts'
import {rmSync} from 'node:fs'
import {z} from 'zod'
import {confirmed,grade,names} from '../src/policy.mjs'
import {rows} from '../src/roles.ts'

describe('SQLite credits over real loopback HTTP',()=>{
 let job:Meta
 beforeAll(async()=>{
   job=create('watch','offline-regression')
   await workflow(job)
 },180000)
 afterAll(()=>{if(job)rmSync(folder(job.id),{recursive:true,force:true})})
 it('persists ordered tool results and never repeats a finished workflow',async()=>{
   expect(read(job.id,'checkpoint')).toMatchObject({phase:'finished'})
   expect(read(job.id,'report')).toMatchObject({decision:'reference only',remaining:[],recoveries:0})
   expect(read(job.id,'worker')).toMatchObject({kind:'reference',ok:true})
   expect(read(job.id,'diagnosis-started')).toBeUndefined()
   const events=history(job.id)
   expect(events.filter(e=>e.event==='started').map(e=>e.detail)).toEqual(stages)
   await workflow(job)
   expect(history(job.id)).toEqual(events)
 })
 it('exports the finished job and reports failed checks without changing the original record',()=>{
   const initial=evidence(job)
   expect(initial).toMatchObject({state:'Completed',observedAttempts:0,accountingComplete:true,incomplete:[]})
   const original=read(job.id,'verify') as {gate:object}
   try{
     seal(job.id,'verify',{...original,gate:{...original.gate,status:'ERROR'}})
     expect(evidence(job).state).toBe('Failed')
     seal(job.id,'verify',{...original,passed:false})
     expect(evidence(job).state).toBe('Failed')
   }finally{seal(job.id,'verify',original)}
 })
 it('measures duplicate credits on the red fixture',async()=>{
   const before=rows.parse(read(job.id,'scenarios'))
   expect(confirmed(before)).toBe(true)
   expect(before.filter(x=>!x.pass).map(x=>x.name)).toEqual(['Sequential','Concurrent','Crash and retry'])
 },90000)
 it('preserves independent IDs, raw bytes, freshness and crash safety',async()=>{
   const results=z.object({after:rows,passed:z.literal(true)}).parse(read(job.id,'verify')).after
   expect(results.map(r=>r.name)).toEqual(names)
   expect(results.map(r=>r.effects)).toEqual([1,1,0,1,0,0,1,2])
   expect(results.map(r=>r.codes)).toEqual([[204,204],Array(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]])
   expect(results.every(r=>r.pass)).toBe(true)
 },90000)
 it('requires a missing acknowledgement for crash proof',()=>{
   expect(grade('Crash and retry',1,[204,204]).pass).toBe(false)
 })
})
