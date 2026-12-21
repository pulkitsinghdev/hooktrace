import {it,expect,describe} from 'vitest'
import {exercise} from '../src/scenarios.ts'
import {confirmed,grade,names} from '../src/policy.mjs'
import {write as baseline} from '../fixtures/red.ts'
import {write as fixed} from '../sample/write.ts'
import {rows} from '../src/roles.ts'

describe('SQLite credits over real loopback HTTP',()=>{
 it('measures duplicate credits on the red fixture',async()=>{
   const before=rows.parse(await exercise(baseline))
   expect(confirmed(before)).toBe(true)
   expect(before.filter(x=>!x.pass).map(x=>x.name)).toEqual(['Sequential','Concurrent','Crash and retry'])
 },90000)
 it('preserves independent IDs, raw bytes, freshness and crash safety',async()=>{
   const results=rows.parse(await exercise(fixed))
   expect(results.map(r=>r.name)).toEqual(names)
   expect(results.map(r=>r.effects)).toEqual([1,1,0,1,0,0,1,2])
   expect(results.map(r=>r.codes)).toEqual([[204,204],Array(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]])
   expect(results.every(r=>r.pass)).toBe(true)
 },90000)
 it('requires a missing acknowledgement for crash proof',()=>{
   expect(grade('Crash and retry',1,[204,204]).pass).toBe(false)
 })
})
