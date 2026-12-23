// @vitest-environment jsdom
import {act} from 'react'
import {afterEach,expect,it,vi} from 'vitest'
import type {Overview} from '../web/api.ts'
import {Composer,interpret,type Step} from '../web/composer.tsx'
import {click,fill,has,leave,settle,show,text} from './support/page.tsx'

const at='2026-12-23T10:00:00.000Z'
const data=(more:object={})=>({role:'owner',workspace:{id:'w',name:'W',retention:7,alerts:true},members:[],invitations:[],sources:[],destinations:[],jobs:[],attempts:[],history:[],
 events:[{id:'e',source:'s',external:'order-1001',digest:'',created:at,kind:null,media:'',bytes:1,retained:true}],incidents:[{id:'n1',job:'j',kind:'dead',state:'open',opened:at,resolved:null,note:null}],...more}) as unknown as Overview
class Fake{static last:Fake;lang='';continuous=false;interimResults=false;processLocally?:boolean
 onresult:((e:object)=>void)|null=null;onerror:((e:object)=>void)|null=null;onend:(()=>void)|null=null;onspeechstart:(()=>void)|null=null;onspeechend:(()=>void)|null=null
 start=vi.fn();stop=vi.fn(()=>this.onend?.());abort=vi.fn(()=>this.onend?.());constructor(){Fake.last=this}}
const said=(...t:string[])=>act(async()=>Fake.last.onresult!({results:t.map(x=>Object.assign([{transcript:x}],{isFinal:true}))}))
const box=()=>document.querySelector<HTMLTextAreaElement>('textarea')!
afterEach(async()=>{await leave();for(const k of ['SpeechRecognition','webkitSpeechRecognition'])delete (window as unknown as Record<string,unknown>)[k];vi.unstubAllGlobals()})
it('matches a request to pages with fixed rules',()=>{
 const tabs=(t:string,d=data())=>interpret(t,d).map(s=>'href' in s.go?s.go.href:s.go.tab+(s.go.filter?':'+s.go.filter:''))
 expect(tabs('why did order-1001 fail?')).toEqual(['inbox','deliveries:dead','agents','incidents'])
 expect(tabs('it timed out, can I replay it',data({incidents:[]}))).toEqual(['deliveries:uncertain','deliveries:approval'])
 expect(tabs('github secret, or try a scenario',data({incidents:[]}))).toEqual(['sources','#play'])
 expect(interpret('morning report for 2 days',data())[0]).toMatchObject({go:{tab:'morning',hours:72}});expect(interpret('summary',data())[0]).toMatchObject({go:{hours:12}})
 expect(interpret('send to https://api.example.com/in',data())[0].go).toEqual({tab:'destinations',url:'https://api.example.com/in'})
 expect(tabs('send to https://api.example.com/in',data({role:'viewer'}))).toEqual([]);expect(tabs('hello',data({incidents:[]}))).toEqual([])
})
it('suggests steps only after a person submits, and opens one only when chosen',async()=>{
 const open=vi.fn<(s:Step)=>void>();await show(<Composer data={data()} open={open}/>);await fill(document,{request:'the delivery failed'})
 expect(text()).not.toContain('Suggested next steps');await click('Find next steps');expect(text()).toContain('Nothing runs by itself');expect(open).not.toHaveBeenCalled()
 await act(async()=>document.querySelector<HTMLButtonElement>('.steps button')!.click());expect(open.mock.calls[0][0].go).toEqual({tab:'deliveries',filter:'dead'})
 await click('Clear');expect(box().value).toBe('');expect(text()).not.toContain('Suggested next steps')
})
it('explains what happens to speech before the first recording, then leaves the text for a person to check',async()=>{
 Object.assign(window,{SpeechRecognition:Fake});const open=vi.fn(),listening=vi.fn();await show(<Composer data={data()} open={open} listening={listening}/>)
 await click('Speak');expect(text()).toContain('It may send the audio to its own speech provider');expect(listening).not.toHaveBeenCalled();await click('Not now');expect(has('Turn on the microphone')).toBe(false)
 await click('Speak');await click('Turn on the microphone');expect(Fake.last.start).toHaveBeenCalledTimes(1);expect(text()).toContain('Microphone on');expect(listening).toHaveBeenLastCalledWith(true)
 await act(async()=>Fake.last.onspeechstart!());await said('the delivery','failed');await act(async()=>Fake.last.onspeechend!());expect(text()).toContain('the delivery failed')
 await click('Stop');expect(listening).toHaveBeenLastCalledWith(false);expect(box().value).toBe('the delivery failed');expect(text()).toContain('Check the text');expect(text()).not.toContain('Suggested next steps');expect(open).not.toHaveBeenCalled()
 await click('Speak');expect(has('Turn on the microphone')).toBe(false);await said('secret words');await click('Cancel recording');expect(box().value).toBe('the delivery failed');expect(text()).toContain('Nothing was kept')
})
it('explains a blocked microphone, silence, a lost connection and a browser without speech',async()=>{
 await show(<Composer data={data()} open={vi.fn()}/>);await click('Speak');expect(text()).toContain('no speech recognition')
 Object.assign(window,{webkitSpeechRecognition:Fake});await click('Speak');await click('Turn on the microphone')
 const end=async(error?:string)=>{await act(async()=>{if(error)Fake.last.onerror!({error});Fake.last.onend!()});await settle()}
 await end('not-allowed');expect(text()).toContain('The microphone is blocked');await click('Speak');await end('network');expect(text()).toContain('could not be reached')
 await click('Speak');await end();expect(text()).toContain('Nothing was heard');await click('Speak');await said('kept words');await end('strange');expect(box().value).toBe('kept words');expect(text()).toContain('What was heard is kept')
})
it('asks for on-device recognition only when the browser reports it, and survives a refused start',async()=>{
 class Local extends Fake{static available=vi.fn(async()=>'available')}
 Object.assign(window,{SpeechRecognition:Local});await show(<Composer data={data()} open={vi.fn()}/>);await click('Speak');expect(text()).toContain('on your device');await click('Turn on the microphone');expect(Fake.last.processLocally).toBe(true)
 await leave();expect(Fake.last.abort).toHaveBeenCalled()
 Object.assign(window,{SpeechRecognition:class extends Fake{override start=vi.fn(()=>{throw Error('busy')})}});await show(<Composer data={data()} open={vi.fn()}/>);await click('Speak');await click('Turn on the microphone');expect(text()).toContain('could not start')
})
