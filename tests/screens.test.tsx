import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {Activity,Audit,Overview,Repair,Report,Repository,Scenarios} from '../web/views.tsx'
import type {Run} from '../web/data.ts'
import {randomUUID} from 'node:crypto'
import {sample} from '../src/store.ts'
import {runWorker} from '../src/worker.ts'

const at='2026-12-22T10:00:00.000Z'
const meta={id:randomUUID(),mode:'demo' as const,workspace:sample,start:at,revision:'test'}
const empty:Run={meta,history:[],state:'Pending'}
const row={name:'Sequential',effects:2,expected:1,pass:false,codes:[204,204],timeline:['Received','Committed credit'],
 deliveries:[{at,id:'msg_one',bytes:28,status:204},{at,id:'msg_one',bytes:28,status:204}]}
const measured:Run={meta,history:[{event:'started',at,detail:'map'},{event:'completed',at,detail:'map'}],
 map:[{label:'Route',file:'sample/receiver.ts',line:1}],contract:{route:'/webhook',profile:'sample',assumptions:['Stable IDs']},
 scenarios:[row],worker:runWorker(meta.id,false),verify:{after:[{...row,pass:true,effects:1}],passed:true,checks:{types:true},
 gate:{status:'pending',analysis:'',revision:'test',reason:'Reference'}},report:{decision:'reference only',ended:at,findings:['Sequential'],
 remaining:[],failedChecks:[],action:'Review locally',limit:'SQLite',recoveries:0},observedAttempts:0,invocationIntents:0,accountingComplete:true}
it('renders empty and interrupted screens without creating a live success',()=>{
 for(const View of [Activity,Audit,Overview,Repair,Report,Repository,Scenarios]){
   const page=renderToStaticMarkup(<View run={empty}/>)
   expect(page).not.toContain('all scenarios passed')
   expect(page).not.toContain('duplicate-credit')
 }
 expect(renderToStaticMarkup(<Report run={empty}/>)).toContain('No completed report')
})
it('shows reference deliveries, comparison, source, gate and private export',()=>{
 expect(renderToStaticMarkup(<Overview run={measured}/>)).toContain('reference only')
 expect(renderToStaticMarkup(<Repository run={measured}/>)).toContain('sample/receiver.ts')
 expect(renderToStaticMarkup(<Scenarios run={measured}/>)).toContain('msg_one')
 expect(renderToStaticMarkup(<Repair run={measured}/>)).toContain('DO NOTHING')
 expect(renderToStaticMarkup(<Activity run={measured}/>)).toContain('No agent receipts')
 expect(renderToStaticMarkup(<Audit run={measured}/>)).toContain(meta.id)
 expect(renderToStaticMarkup(<Report run={measured}/>)).toContain('/api/jobs/'+meta.id+'/report')
})
it('shows a recorded block without presenting it as a patch',()=>{
 const run:Run={...empty,agents:[{name:'remediation',state:'Recorded',target:'worker',answer:{decision:'block'}}]}
 const page=renderToStaticMarkup(<Activity run={run}/>)
 expect(page).toContain('block')
 expect(page).not.toContain('ignore-id-conflict')
})
