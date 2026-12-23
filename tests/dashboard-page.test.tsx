// @vitest-environment jsdom
import {act} from 'react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import type {Run,Settings} from '../web/data.ts'
import {simulate,scenarios} from '../web/simulate.ts'
import {Edition,type Story} from '../web/edition.tsx'
import {Night} from '../web/night.tsx'
import {click,fill,has,leave,network,Refusal,set,settle,show,text} from './support/page.tsx'

const start='2026-12-23T10:00:00.000Z',one='11111111-1111-4111-8111-111111111111',two='22222222-2222-4222-8222-222222222222'
const sample={id:'sample',name:'Credit ledger',retryDelayMs:0,review:false,archived:false},draft={...sample,id:two,name:'Draft'}
const run=(id=one,more:Partial<Run>={}):Run=>({meta:{id,mode:'demo',start,revision:'test'},history:[],state:'Completed',...more})
const settings=(more:Partial<Settings>={}):Settings=>({spaces:[sample,draft,{...sample,id:'33333333-3333-4333-8333-333333333333',name:'Previous',archived:true}],integrations:{transport:'Live dispatch locked',provider:'local',auth:'not checked',cloud:'not configured'},...more})
let answers:string[],agree:boolean,saved:Blob[],clip:string[]
beforeEach(()=>{
 answers=[];agree=true;saved=[];clip=[];history.replaceState(null,'','/')
 vi.stubGlobal('confirm',(q:string)=>{answers.push(q);return agree});vi.stubGlobal('print',vi.fn())
 Object.assign(URL,{createObjectURL:(b:Blob)=>{saved.push(b);return 'blob:x'},revokeObjectURL:vi.fn()});vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{})
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t:string)=>{clip.push(t)}},configurable:true})
})
afterEach(async()=>{await leave();vi.unstubAllGlobals();vi.restoreAllMocks();delete (window as {speechSynthesis?:unknown}).speechSynthesis})
const read=(b:Blob)=>new Promise<string>(done=>{const r=new FileReader();r.onload=()=>done(String(r.result));r.readAsText(b)})
function voices(list:{localService:boolean,lang:string}[]){
 const spoken:string[]=[],synth={getVoices:()=>list,addEventListener:vi.fn(),removeEventListener:vi.fn(),cancel:vi.fn(),speak:(s:{text:string,onerror?:()=>void})=>{spoken.push(s.text);s.onerror?.()}}
 Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});vi.stubGlobal('SpeechSynthesisUtterance',class{constructor(readonly text:string){}});return {spoken,synth}
}
it('starts the local dashboard, follows runs and works through its controls',async()=>{
 const holder=document.body.appendChild(document.createElement('div'));holder.id='root'
 const done=run(),waiting=run(two,{state:'Awaiting approval',owned:true,canResume:true})
 const n=network({'GET /api/settings':settings(),'GET /api/jobs':[done.meta,waiting.meta],'POST /api/evidence':(c:{body:{id:string}})=>c.body.id===two?waiting:done,'POST /api/jobs':{id:two},'POST /api/spaces':{id:'sample'},'GET /api/night/report':new Refusal(404,{error:'No archive on this computer'})})
 let App!:typeof import('../web/main.tsx').App
 await act(async()=>{({App}=await import('../web/main.tsx'))});await settle();expect(holder.textContent).toContain('HookTrace');holder.remove()
 await show(<App/>);expect(text()).toContain('2 jobs');expect(document.querySelector('footer p')?.textContent).toBe('Made with ❤️ by Pulkit Singh');expect([...document.querySelectorAll('footer nav a')].map(a=>a.textContent)).toEqual(['Source on GitHub'])
 await click('Run sample');expect(n.sent('/api/jobs')).toEqual([{action:'start',workspace:'sample'}]);expect(has('Review proposal')).toBe(true)
 agree=false;await click('Cancel run');expect(n.sent('/api/jobs').length).toBe(1);agree=true;await click('Cancel run');await click('Resume');expect(n.sent('/api/jobs').slice(1)).toEqual([{action:'cancel',id:two},{action:'resume',id:two}])
 await click('Review proposal');expect(document.querySelector('h1')?.textContent).toBe('Repair review')
 await set(document.querySelector('[aria-label="Select run"]')!,one);expect(has('Review proposal')).toBe(false)
 await click('Workspace');await fill(document,{name:'Ledger two',delay:'250',review:true});await click('Save settings');expect(n.sent('/api/spaces')).toEqual([{action:'configure',id:'sample',name:'Ledger two',retryDelayMs:250,review:true}])
 await click('New workspace');await fill(document,{name:'Third'});await click('Create workspace');expect(n.sent('/api/spaces')[1]).toMatchObject({action:'create',name:'Third'})
 await click('Restore Previous');expect(n.sent('/api/spaces')[2]).toMatchObject({action:'archive',archived:false})
 n.routes['GET /api/jobs']=[];await set(document.querySelector('[aria-label=Workspace]')!,two);expect(text()).toContain('Start a sample to compare eight scenarios')
 agree=false;await click('Archive');agree=true;await click('Archive');expect(answers.at(-1)).toContain('entire history');expect(n.sent('/api/spaces')[3]).toEqual({action:'archive',id:two,archived:true})
 n.routes['POST /api/jobs']=new Refusal(409,{error:'Another job is running'});await click('Run sample');expect(document.querySelector('[role=alert]')?.textContent).toBe('Another job is running')
 await click('Morning report');expect(location.hash).toBe('#morning-report');await click('Overview');expect(location.hash).toBe('')
})
it('shows the archived night when this computer has one, and says when it does not',async()=>{
 const n=network({'GET /api/settings':settings(),'GET /api/jobs':[run().meta],'POST /api/evidence':run(),'GET /api/night/report':new Refusal(404,{error:'No archive on this computer'})}),{App}=await import('../web/main.tsx')
 await show(<App/>);await click('Unattended night');expect(text()).toContain('No archive on this computer')
 n.routes['GET /api/night/report']=simulate(scenarios.map(s=>s.id));await click('Overview');await click('Unattended night');expect(text()).toContain('THE MORNING AFTER')
 n.routes['GET /api/settings']=new Refusal(500,{});history.replaceState(null,'','/#morning-report');await show(<App/>);expect(text()).toContain('Evidence unavailable')
})
it('exports a report, copies only counts, detects a change and reads aloud with a local voice',async()=>{
 const report=simulate(scenarios.map(s=>s.id)),{spoken,synth}=voices([{localService:false,lang:'en-GB'},{localService:true,lang:'en-US'}])
 await show(<Night report={report}/>);for(const b of ['Public package','HTML','Markdown','JSON','Print / PDF'])await click(b)
 expect(saved.map(b=>b.type)).toEqual(['application/json','text/html','text/markdown','application/json']);expect(JSON.parse(await read(saved[0]))).toMatchObject({kind:'public'});expect(JSON.parse(await read(saved[3]))).toEqual(JSON.parse(JSON.stringify(report)));expect(window.print).toHaveBeenCalled()
 await click('Copy public summary');expect(clip[0]).toContain('The Morning After');expect(text()).toContain('It contains counts only')
 await click('Listen');expect(spoken[0]).toContain(report.briefing[0].text);await click('Stop');expect(synth.cancel).toHaveBeenCalled()
 Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});await click('Copy public summary');expect(text()).toContain('Clipboard unavailable')
 const changed=structuredClone(report);changed.metrics.counts.successful++;await show(<Night report={changed}/>);await click('Check integrity');expect(text()).toContain('Check failed')
})
it('exports the private edition and keeps the public one free of details',async()=>{
 const story:Story={scope:'Workspace',summary:'Two <b>delivered</b>',timing:'8 h',panels:['Roll call','Plot twist'],replay:['resume'],actions:['Check order-77'],entries:[{label:'Delivery order-77',proof:'digest',trust:'Verified'},{label:'Other',proof:'none',trust:'Uncertain'}]}
 const {spoken}=voices([{localService:true,lang:'en-US'}])
 await show(<Edition story={story} workspace/>);for(const b of ['Interactive HTML','Public counts + manifest','Markdown','Private JSON','Print / PDF','Copy summary','Listen','Stop'])await click(b)
 const [html,open,md,json]=await Promise.all(saved.map(read));expect(html).toContain('Two &lt;b&gt;delivered');expect(html).not.toContain('<b>delivered')
 expect(JSON.parse(open).summary).toEqual({version:1,claims:2,verified:1,uncertain:1,actions:1});expect(open).not.toContain('order-77');expect(md).toContain('Check order-77');expect(JSON.parse(json)).toEqual(story)
 expect(clip).toEqual(['HookTrace · 2 ledger entries · 1 uncertain · 1 attention items']);expect(spoken[0]).toContain('Check order-77');expect(text()).toContain('Local narration unavailable.')
 Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});await click('Copy summary');expect(text()).toContain('Clipboard unavailable.')
 await show(<Edition story={{...story,entries:[],panels:[],replay:[],actions:[]}} workspace/>);expect(text()).toContain('No evidence recorded yet.');expect(text()).toContain('No unresolved deliveries in this view.')
})
