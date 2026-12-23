import {expect,it} from 'vitest'
import {verify} from '../src/report/engine.ts'
import {scenarios,simulate} from '../web/simulate.ts'

const ids=scenarios.map(s=>s.id),outcome=(id:string)=>simulate([id]).record.executions[0]?.outcome
it('covers the eight scenarios with the outcomes the service rules give',()=>{
 expect(ids).toHaveLength(8)
 expect(Object.fromEntries(ids.map(i=>[i,outcome(i)]))).toEqual({success:'successful',duplicate:'successful',forged:undefined,timeout:'uncertain',retry:'successful',dead:'failed',recovery:'uncertain',replay:'successful'})
})
it('labels everything as synthetic, never as verified, and builds the same report each time',()=>{
 const r=simulate(ids)
 expect(r.record.source).toEqual({kind:'playground',label:'Synthetic playground data'});expect(r.ledger.some(c=>c.trust==='VERIFIED')).toBe(false)
 expect(r.metrics.counts).toMatchObject({executions:7,successful:4,failed:1,uncertain:2,recovered:2,duplicates:1,refused:1});expect(verify(r).ok).toBe(true)
 expect(simulate(ids).manifest.report).toBe(r.manifest.report);expect(simulate([]).metrics.counts.executions).toBe(0)
})
