import {it,expect,vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {randomUUID} from 'node:crypto'
import {Controls} from '../web/controls.tsx'
import {App} from '../web/main.tsx'
import * as data from '../web/data.ts'
import {sample} from '../src/store.ts'
import {integrations} from '../src/evidence.ts'
import {Repair,Report,Scenarios,Activity} from '../web/views.tsx'

function record(mode:data.Run['meta']['mode']='demo'):data.Run{
 const at=new Date().toISOString()
 return {meta:{id:randomUUID(),mode,start:at,revision:'sample',workspace:sample},history:[],
   state:'Awaiting approval',requiresApproval:true,proposal:{before:'update',after:'ignore',file:'write.ts',digest:'test'},
   agents:[{name:'diagnosis',state:'Recorded',started:at,completed:at,target:'remediation',answer:{finding:'duplicate-credit'},usage:{provider_request_attempts:1}}],
   scenarios:[{name:'Crash and retry',effects:2,expected:1,pass:false,codes:[0,204],timeline:['Committed credit'],
     deliveries:[{id:'msg_one',at,bytes:28,status:0}]}]}
}
function settings(run=record()){
 const draft={...sample,id:randomUUID(),name:'Draft'}
 return {settings:{spaces:[sample,draft,{...sample,id:randomUUID(),archived:true,name:'Previous'}],integrations:integrations()},
   open:vi.fn(),choose:vi.fn(),perform:vi.fn(),space:draft.id,configure:true,review:vi.fn(),pending:false,error:'',run,state:'',jobs:[run.meta],snapshot:false}
}
it('renders a usable local workspace, review action, archived samples and failure feedback',()=>{
 const props=settings()
 const form=renderToStaticMarkup(<Controls {...props}/>)
 for(const text of ['Draft','Review proposal','Save settings','Archive','Restore Previous','New workspace','Integrations','Live dispatch locked']){
   expect(form).toContain(text)
 }
 const active=renderToStaticMarkup(<Controls {...props} configure={false} error="Conflict" pending run={{...props.run,owned:true,state:'Running'}}/>)
 expect(active).toContain('Cancel run')
 expect(active).toContain('Saving')
 expect(active).toContain('Conflict')
 expect(active).not.toContain('Archive')
 expect(renderToStaticMarkup(<Controls {...props} settings={undefined}/>)).toBe('')
 const paused=renderToStaticMarkup(<Controls {...props} space="sample" run={{...props.run,canResume:true}}/>)
 expect(paused).toContain('Resume')
 expect(paused).not.toContain('>Archive<')
})
it('keeps approval specific to sample proposals and shows actual recorded delivery and gate states',()=>{
 const controls=settings()
 const run=controls.run
 expect(renderToStaticMarkup(<Repair run={run} controls={controls}/>)).toContain('Approve reference comparison')
 expect(renderToStaticMarkup(<Repair run={run} controls={{...controls,snapshot:true}}/>)).not.toContain('Approve reference comparison')
 expect(renderToStaticMarkup(<Scenarios run={run}/>)).toContain('ACK lost')
 expect(renderToStaticMarkup(<Activity run={run}/>)).toContain('duplicate-credit')
 expect(renderToStaticMarkup(<Report run={run} controls={{...controls,snapshot:true}}/>)).not.toContain('Export private')
 const verified:data.Run={...run,state:'Failed',approval:{at:run.meta.start},verify:{passed:false,after:[],checks:{tests:false},
   gate:{analysis:'analysis-ref',revision:'target',project:'sample',analyzedAt:run.meta.start,status:'ERROR',reason:'Failed'}}}
 const page=renderToStaticMarkup(<Repair run={verified} controls={controls}/>)
 expect(page).toContain('analysis-ref')
 expect(page).toContain('ERROR')
 expect(page).not.toContain('Approve reference comparison')
})
it('renders navigation with real mode distinctions, pending first load and read-only snapshots',()=>{
 const hook=vi.spyOn(data,'useEvidence')
 try{
   for(const [mode,label] of [['demo','Deterministic sample'],['audit','Live review / reference'],['repair','Live repair job']] as const){
     const props=settings(record(mode))
     hook.mockReturnValue(props)
     const page=renderToStaticMarkup(<App/>)
     expect(page).toContain(label)
     expect(page).toContain('Recovery &amp; audit')
     hook.mockReturnValue({...props,snapshot:true})
     expect(renderToStaticMarkup(<App/>)).not.toContain('Run sample')
   }
   hook.mockReturnValue({...settings(),run:undefined,state:'Loading'})
   expect(renderToStaticMarkup(<App/>)).toContain('Loading')
 }finally{hook.mockRestore()}
})
