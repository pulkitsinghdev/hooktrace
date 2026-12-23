import {useEffect,useRef,useState} from 'react'
import {Mic,Square} from 'lucide-react'
import type {JobState,Overview} from './api.ts'
import {GlyphMound} from './vendor/glyph-mound.tsx'

type Heard={results:ArrayLike<ArrayLike<{transcript:string}>&{isFinal:boolean}>}
type Recogniser={lang:string,continuous:boolean,interimResults:boolean,processLocally?:boolean,start():void,stop():void,abort():void,onresult:((e:Heard)=>void)|null,onerror:((e:{error:string})=>void)|null,onend:(()=>void)|null,onspeechstart:(()=>void)|null,onspeechend:(()=>void)|null}
type Maker={new():Recogniser,available?:(o:{langs:string[],processLocally:boolean})=>Promise<string>}
const maker=()=>{const w=window as unknown as {SpeechRecognition?:Maker,webkitSpeechRecognition?:Maker};return w.SpeechRecognition??w.webkitSpeechRecognition}
export type Step={title:string,why:string,go:{tab:string,filter?:JobState,hours?:number,url?:string,note?:string,incident?:string}|{href:string}}
// Fixed rules in this browser, not a model. They only suggest a page to open. Nothing runs until a person chooses it.
export function interpret(text:string,data:Overview):Step[]{
 const out:Step[]=[],has=(r:RegExp)=>r.test(text),add=(title:string,why:string,go:Step['go'])=>out.push({title,why,go}),change=data.role!=='viewer'
 const known=data.events.find(e=>e.external.length>3&&text.toLowerCase().includes(e.external.toLowerCase()))
 if(known)add('Find event '+known.external,'You mentioned its ID.',{tab:'inbox'})
 const url=/https:\/\/[^\s"'<>]+/i.exec(text)?.[0]
 if(url&&data.role==='owner')add('Add a destination for this address','The form opens with the address filled in.',{tab:'destinations',url})
 const range=/(\d{1,3})\s*(hour|day)/i.exec(text),asked=range?Number(range[1])*(range[2].toLowerCase()==='day'?24:1):12
 if(has(/\b(report|morning|overnight|last night|handover|summary)\b/i))add('Build The Morning After','For the last '+[1,6,8,12,24,72,168].find(h=>h>=asked||h===168)+' hours.',{tab:'morning',hours:[1,6,8,12,24,72,168].find(h=>h>=asked||h===168)})
 if(has(/\b(uncertain|timed? ?out|timeout|twice|unknown|no answer)\b/i))add('Show uncertain deliveries','These may have arrived already.',{tab:'deliveries',filter:'uncertain'})
 if(has(/\b(fail\w*|dead|stopped|refused|error|broken|down|lost)\b/i))add('Show stopped deliveries','They need a fix before a replay.',{tab:'deliveries',filter:'dead'})
 if(has(/\b(approv\w*|replay)\b/i))add('Show replays waiting for approval','An owner decides on each one.',{tab:'deliveries',filter:'approval'})
 if(has(/\b(investigat\w*|diagnos\w*|why|agent)\b/i))add('Open Agent activity','Ask for a diagnosis of an incident there.',{tab:'agents'})
 if(has(/\b(source|secret|signature|github|stripe|endpoint)\b/i))add('Open Sources','Endpoints and signing secrets are there.',{tab:'sources'})
 if(has(/\b(test|scenario|simulat\w*|try)\b/i))add('Open the playground','Synthetic scenarios, kept apart from your data.',{href:'#play'})
 const open=data.incidents.find(i=>i.state==='open')
 if(open&&change)add('Use this as a resolution note','For the newest open incident. You still press Mark resolved.',{tab:'incidents',note:text.slice(0,300),incident:open.id})
 return out
}
export function Composer({data,open,listening=()=>{}}:{data:Overview,open:(s:Step)=>void,listening?:(on:boolean)=>void}){
 const [text,write]=useState(''),[mode,turn]=useState<'type'|'explain'|'listen'>('type'),[words,hear]=useState<string[]>([]),[speaking,speak]=useState(false),[note,say]=useState(''),[found,suggest]=useState<Step[]>(),[local,know]=useState(false),rec=useRef<Recogniser|null>(null),spoken=useRef(''),keep=useRef(true),told=useRef(false)
 useEffect(()=>()=>{if(rec.current){rec.current.onend=null;rec.current.abort()}},[])
 const lang=navigator.language||'en-US'
 const explain=async()=>{
  const Rec=maker()
  if(!Rec)return say('This browser has no speech recognition. Type your note instead.')
  let on=false;try{on=await Rec.available?.({langs:[lang],processLocally:true})==='available'}catch{/* unknown means not local */}
  know(on);say('');if(told.current)start(on);else turn('explain')
 }
 const start=(onDevice:boolean)=>{
  const Rec=maker()!,r=new Rec();told.current=true;rec.current=r;spoken.current='';keep.current=true;hear([]);say('');speak(false)
  r.lang=lang;r.continuous=true;r.interimResults=true;if(onDevice)r.processLocally=true
  let problem=''
  r.onresult=e=>{let all='';for(const x of Array.from(e.results))all+=x[0].transcript+' ';spoken.current=all.trim();hear(spoken.current.split(/\s+/).filter(Boolean))}
  r.onspeechstart=()=>speak(true);r.onspeechend=()=>speak(false)
  r.onerror=e=>{problem=({'not-allowed':'The microphone is blocked. Allow it in your browser’s site settings, or type instead.','service-not-allowed':'Speech recognition is blocked in this browser. Type your note instead.','audio-capture':'No microphone was found. Connect one, or type instead.',network:'Speech recognition could not be reached. Try again, or type instead.','no-speech':'No speech was heard. Try again, or type instead.'} as Record<string,string>)[e.error]??(e.error==='aborted'?'':'Listening was interrupted. What was heard is kept.')}
  r.onend=()=>{rec.current=null;turn('type');listening(false);speak(false);if(keep.current&&spoken.current){const heard=spoken.current;write(t=>(t?t.trimEnd()+' ':'')+heard);say(problem||'Check the text, change what you need, then press Find next steps.')}else say(keep.current?problem||'Nothing was heard. Try again, or type instead.':'Recording cancelled. Nothing was kept.')}
  try{r.start();turn('listen');listening(true)}catch{rec.current=null;turn('type');say('The microphone could not start. Try again, or type instead.')}
 }
 return <section className="composer"><h2>What do you need to sort out?</h2>
 {mode==='listen'?<><GlyphMound words={words} active speaking={speaking}/><div className="actions"><span className="recording" role="status">Microphone on</span><button type="button" onClick={()=>rec.current?.stop()}><Square aria-hidden="true"/>Stop</button><button type="button" className="quiet" onClick={()=>{keep.current=false;rec.current?.abort()}}>Cancel recording</button></div></>:
 <form onSubmit={e=>{e.preventDefault();if(text.trim())suggest(interpret(text,data))}}><label><span className="sr">Describe a failed delivery, a question or a note</span><textarea name="request" rows={3} maxLength={2000} value={text} onChange={e=>{write(e.target.value);suggest(undefined)}} placeholder="Describe a failed delivery, a question or an incident note"/></label>
 <div className="actions"><button type="submit" disabled={!text.trim()}>Find next steps</button><button type="button" onClick={()=>void explain()}><Mic aria-hidden="true"/>Speak</button>{text&&<button type="button" className="quiet" onClick={()=>{write('');suggest(undefined);say('')}}>Clear</button>}</div></form>}
 {mode==='explain'&&<div className="consent"><h3>Before you speak</h3><p>{local?'Your browser reports that it can recognise this language on your device, and HookTrace will ask it to stay there.':'Your browser turns speech into text. It may send the audio to its own speech provider, such as Google for Chrome or Microsoft for Edge.'} HookTrace never receives or stores the audio. The text stays on this page until you use it.</p><div className="actions"><button type="button" onClick={()=>start(local)}>Turn on the microphone</button><button type="button" className="quiet" onClick={()=>turn('type')}>Not now</button></div></div>}
 <p role="status">{note}</p>
 {found&&<div className="steps">{found.length?<><h3>Suggested next steps</h3><p>Matched with fixed rules in your browser. Choose one to open it. Nothing runs by itself.</p>{found.map(s=><button type="button" key={s.title} onClick={()=>open(s)}><b>{s.title}</b><span>{s.why}</span></button>)}</>:<p>No match. Try words such as failed, timeout, report or source, or use the menu.</p>}</div>}</section>
}
