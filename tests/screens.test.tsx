import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {Activity,Audit,Overview,Repair,Report,Repository,Scenarios} from '../web/views.tsx'
import {handover,reportMarkdown} from '../web/handover.ts'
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

const completed:Run={...measured,state:'Completed',checkpoint:{phase:'finished',next:[],completed:['input','diagnosis','remediation','final']},
 history:[...measured.history,{event:'interrupt',detail:'Stopped during verification',at},
 {event:'resume',detail:'verify',at},{event:'retained',detail:'diagnosis',at}],
 agents:[{name:'diagnosis',target:'remediation',state:'Recorded',started:at,completed:at,
 answer:{finding:'duplicate-credit'},usage:{provider_request_attempts:1}},
 {name:'remediation',target:'worker',state:'Recorded',started:at,completed:at,
 answer:{decision:'ignore-id-conflict',reason:'retry-overcredit-distinct-preserved'},usage:{provider_request_attempts:1}}],
 observedAttempts:2,invocationIntents:2,reused:['diagnosis'],
 report:{...measured.report!,ended:'2026-12-22T10:01:35.000Z',recoveries:1}}
const screen=(run:Run)=>renderToStaticMarkup(<Report run={run}/>)
it('renders a private, evidence-backed handover including checkpoint and actual receipts',()=>{
 const page=screen(completed)
 for(const word of [meta.id,'Credit ledger','1m 35s','Completed','Sequential','2 / 1','1 / 1','reference only',
  'diagnosis → remediation','retry-overcredit-distinct-preserved','Stopped during verification','resume','retained',
  'Review locally','SonarQube gate','pending','Private Markdown','Print / Save PDF','Export private JSON report'])
  expect(page).toContain(word)
 expect(handover(completed).metrics).toContainEqual(['Agent receipts','2'])
 expect(handover(completed).metrics).toContainEqual(['Resumes','1'])
})
it('treats only recorded endpoints as elapsed time and never fills gaps with current time',()=>{
 const h=handover({...empty,history:[{at:'2026-12-22T10:02:01.000Z',event:'started',detail:'map'}]})
 expect(h.identity).toContainEqual(['Current elapsed span','2m 1s'])
 expect(h.identity).toContainEqual(['Ended','Not recorded'])
 expect(handover(empty).identity).toContainEqual(['Current elapsed span','Unknown'])
 expect(screen(empty)).toContain('Preliminary handover')
 expect(handover(empty).metrics).toContainEqual(['Verified passes','Not recorded'])
})
it.each(['Running','Interrupted','Cancelled','Failed','Awaiting approval','Uncertain · review required','Unverified · inspect local journal'])('shows status and outstanding work for %s',(state)=>{
 const run={...empty,state,incomplete:['worker','verify'],checkpoint:{phase:'after_superstep',next:['worker'],completed:['plan']}}
 expect(screen(run)).toContain(state)
 expect(reportMarkdown(run)).toContain('Outstanding stages · worker, verify')
 expect(reportMarkdown(run)).not.toContain('all scenarios passed')
})
it('distinguishes an uncertain intent from an actual handoff and incomplete accounting from zero calls',()=>{
 const run={...empty,state:'Uncertain · review required',agents:[{name:'diagnosis',state:'No completed receipt',started:at}],
  observedAttempts:0,accountingComplete:false}
 expect(screen(run)).toContain('No agent receipts were recorded')
 expect(handover(run).metrics).toContainEqual(['Provider attempts','Unknown'])
 expect(reportMarkdown(run)).toContain('Do not redispatch')
 expect(handover(run).receipts).toBe(0)
})
it('does not turn deterministic stages or a missing agent into agent work',()=>{
 expect(screen(measured)).toContain('No agent receipts were recorded')
 expect(reportMarkdown(measured)).not.toContain('diagnosis →')
 expect(handover(measured).metrics).toContainEqual(['Provider attempts','0'])
})
it('matches comparisons by scenario and keeps unmatched measurements incomplete',()=>{
 const run={...measured,scenarios:[row,{...row,name:'Missing'}],
  verify:{...measured.verify!,after:[{...row,name:'Other',effects:7},...measured.verify!.after]}}
 expect(handover(run).scenarios[0].after).toBe('1 / 1')
 expect(handover(run).scenarios[1].result).toBe('Not recorded')
 expect(reportMarkdown(run)).toContain('| Sequential | 2 / 1 | Failed | 1 / 1 | Passed |')
 expect(reportMarkdown(run)).toContain('Some baseline scenarios have no comparison')
})
it('preserves failure, gate evidence and unresolved actions even when a report exists',()=>{
 const run={...completed,state:'Failed',verify:{...measured.verify!,passed:false,checks:{lint:false},gate:{...measured.verify!.gate,status:'ERROR'}},
 report:{...completed.report!,decision:'rejected',remaining:['Concurrent'],failedChecks:['lint']}}
 for(const word of ['Failed check · lint','Unresolved scenario · Concurrent','ERROR','Independent verification','rejected'])
  expect(reportMarkdown(run)).toContain(word)
})
it('limits human exports to report fields and masks unsafe text',()=>{
 const run={...completed,history:[{at,event:'failed',detail:'Authorization: Bearer SECRET_VALUE'}],
  scenarios:[{...row,timeline:['PRIVATE_TRACE'],deliveries:[{...row.deliveries[0],id:'PRIVATE_EVENT'}]}],
  agents:[{name:'diagnosis',state:'Recorded',answer:{reason:'raw payload: NEVER_EXPORT'},raw:'FULL_PROVIDER_OUTPUT'}]}
 const md=reportMarkdown(run)
 expect(md).toContain('Private morning report')
 expect(md).toContain('Baseline')
 expect(md).toContain('After verification')
 for(const value of ['SECRET_VALUE','NEVER_EXPORT','PRIVATE_TRACE','PRIVATE_EVENT','FULL_PROVIDER_OUTPUT']){
  expect(md).not.toContain(value)
  expect(screen(run)).not.toContain(value)
 }
})
it('shows the timestamp of a terminal cancellation without implying a completed report',()=>{
 const cancelled:Run={...empty,state:'Cancelled',history:[{event:'cancelled',at:'2026-12-22T10:00:08Z',detail:'Stopped'}]}
 expect(handover(cancelled).identity).toContainEqual(['Elapsed','8s'])
 expect(handover(cancelled).partial).toBe(true)
})
it('describes a completed native audit without inventing a repair, approval or gate',()=>{
 const run:Run={...empty,state:'Completed',native:{ended:at,fixture:'faulty',model:'gemma3:1b',issues:[]},
  agents:[{state:'Recorded',name:'remediation',answer:{decision:'recommend-idempotency',count:9}}]}
 expect(screen(run)).toContain('Read-only local audit')
 expect(reportMarkdown(run)).toContain('The audit made no code changes')
 expect(handover(run).partial).toBe(false)
 expect(handover(run).verification).toContainEqual(['SonarQube gate','Not recorded'])
})
