import {useEffect,useRef,useState} from 'react'
import {Pause,Play,ShieldCheck,Square,Volume2} from 'lucide-react'
import {duration,publish,shareText,verify} from '../src/report/engine.ts'
import {markdown,page} from '../src/report/export.ts'
import type {PublicReport,Report,Trust} from '../src/report/types.ts'
import {Comic} from './comic.tsx'
import {when} from './parts.tsx'
import {Sep} from './site.tsx'

export {when}
export const tagline="Your agents worked through the night. Here's their evidence-backed story."
export function save(name:string,type:string,body:string){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([body],{type}));link.download=name;link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
// Reads the briefing with a voice installed on this device. No text is sent to a speech service.
function Listen({lines}:{lines:string[]}){
 const [voice,setVoice]=useState<SpeechSynthesisVoice>(),[state,set]=useState<'off'|'on'|'paused'>('off')
 useEffect(()=>{
  const synth=window.speechSynthesis
  if(!synth)return
  const refresh=()=>setVoice(synth.getVoices().find(v=>v.localService&&v.lang.startsWith('en')))
  refresh();synth.addEventListener('voiceschanged',refresh)
  return ()=>{synth.removeEventListener('voiceschanged',refresh);synth.cancel()}
 },[])
 if(!voice)return <small>No voice is installed on this device. Read the transcript below.</small>
 const speak=()=>{speechSynthesis.cancel();const s=new SpeechSynthesisUtterance(lines.join(' '));s.voice=voice;s.onend=()=>set('off');set('on');speechSynthesis.speak(s)}
 return <div className="actions">{state==='paused'?<button type="button" onClick={()=>{speechSynthesis.resume();set('on')}}><Play aria-hidden="true"/>Resume</button>:<button type="button" onClick={speak}><Volume2 aria-hidden="true"/>Listen</button>}
 {state==='on'&&<button type="button" onClick={()=>{speechSynthesis.pause();set('paused')}}><Pause aria-hidden="true"/>Pause</button>}<button type="button" onClick={()=>{speechSynthesis.cancel();set('off')}}><Square aria-hidden="true"/>Stop</button></div>
}
const Figures=({items}:{items:[string,string|number][]})=><dl className="figures">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
const Mark=({trust}:{trust:Trust})=><b className={'trust '+trust.toLowerCase()}>{trust}</b>
// Where the elapsed time went. The four parts always add up to the window.
const Times=({time:t}:{time:Report['metrics']['time']})=>{
 const parts=[['Working',t.activeMs,'work'],['Scheduled waits',t.scheduledMs,'plan'],['Waiting only for a person',t.waitingMs,'wait'],['Idle',t.idleMs,'idle']] as const
 return <section className="times"><h2>Where the time went</h2><p>Elapsed <b>{duration(t.elapsedMs)}</b>. Only recorded work counts as working.</p><div className="bar" aria-hidden="true">{parts.map(([k,v,c])=><i key={k} className={c} style={{flexGrow:v/(t.elapsedMs||1)}}/>)}</div>
 <dl className="legend">{parts.map(([k,v,c])=><div key={k}><dt><i className={c}/>{k}</dt><dd>{duration(v)}</dd></div>)}<div><dt>Any item waiting for a person</dt><dd>{duration(t.unresolvedMs)}, overlaps included</dd></div></dl></section>
}
const kinds:Record<Trust,string>={VERIFIED:'Every record under it was checked.',DERIVED:'Calculated from records.',UNCERTAIN:'The records leave it open.',UNVERIFIED:'Reported, not checked.'}
const story=[['What happened',['received','executions','duplicates','refused']],['What was accomplished',['successful']],['What failed',['failed']],['What recovered',['recovered']],['What is unresolved',['uncertain','pending','gaps']]] as const
export function Night({report:r}:{report:Report}){
 const [note,say]=useState(''),[claim,open]=useState<string>(),ledger=useRef<HTMLElement>(null),back=useRef<HTMLElement|null>(null),facts=new Map(r.record.facts.map(f=>[f.id,f])),synthetic=r.record.source.kind==='playground',tag=synthetic?'playground':'private'
 const inspect=(id:string)=>{back.current=document.activeElement as HTMLElement;open(id);const el=ledger.current?.querySelector<HTMLElement>('[data-claim="'+id+'"]');el?.scrollIntoView?.({block:'center'});el?.querySelector('summary')?.focus({preventScroll:true})}
 const share=async()=>{try{await navigator.clipboard.writeText(shareText(publish(r)));say('Shareable summary copied. It contains counts only.')}catch{say('Clipboard unavailable.')}}
 const check=()=>{const v=verify(JSON.parse(JSON.stringify(r)));say(v.ok?'Rebuilt from '+v.facts+' records. Every section matches the manifest.':'Check failed: '+v.problems.join('; '))}
 const complete=!r.record.gaps.length&&!r.metrics.counts.uncertain&&!r.metrics.counts.pending
 return <article className="night"><header className="mast"><p className="source">{r.record.source.label.toUpperCase()}<Sep/>{synthetic?'SIMULATED':'PRIVATE'}<Sep/>{complete?'Complete record':'Open questions remain'}</p><h2>THE MORNING AFTER</h2>
 <p>{r.record.source.kind==='local-archive'?tagline:synthetic?'A synthetic night, reported with the real engine.':'Your delivery record, from acceptance to acknowledgement.'}</p>
 <strong>{r.summary.headline}</strong><p><time>{when(r.record.window.from)}</time> to <time>{when(r.record.window.to)}</time></p></header>
 <section className="handover"><h2>Executive handover</h2><dl>{story.map(([title,ids])=>{const said=r.summary.sentences.filter(s=>(ids as readonly string[]).includes(s.claim));return <div key={title}><dt>{title}</dt><dd>{said.length?said.map(s=><p key={s.claim}>{s.text} <button type="button" className="link" onClick={()=>inspect(s.claim)}>Evidence<span className="sr"> for: {s.text}</span></button></p>):<p className="none">Nothing recorded.</p>}</dd></div>})}
 <div><dt>What needs you</dt><dd><p>{r.attention.proposed.length?r.attention.proposed.length+' open below.':'Nothing.'}</p></dd></div></dl></section>
 <section className="attention"><h2>Needs your decision</h2>{!r.attention.proposed.length&&<p>Nothing is waiting for you.</p>}
 {r.attention.proposed.map(a=><div className="row" key={a.id}><h3>{a.title}</h3><p>{a.why}</p><p><b>Recommended, not done:</b> Suggested step: {a.step}</p></div>)}
 {r.attention.performed.length>0&&<details><summary>Already done by people · {r.attention.performed.length}</summary>{r.attention.performed.map((p,i)=><p key={i}>{when(p.at)} · {p.by} · {p.title}</p>)}</details>}</section>
 <Comic panels={r.comic} inspect={inspect}/>
 <Times time={r.metrics.time}/>
 <Figures items={[['Total',r.metrics.counts.executions],['Successful',r.metrics.counts.successful],['Failed',r.metrics.counts.failed],['Uncertain',r.metrics.counts.uncertain],['Recovered',r.metrics.counts.recovered],['Still in progress',r.metrics.counts.pending]]}/>
 <section className="ledger" ref={ledger}><h2>Trust Ledger</h2><p>Verified claims rest only on checked records. Derived claims are calculated. Open a claim to see how.</p>
 {r.ledger.map(c=><details key={c.id} data-claim={c.id} open={claim===c.id||undefined} onToggle={e=>{if(!e.currentTarget.open&&claim===c.id)open(undefined)}}><summary><Mark trust={c.trust}/> {c.statement}</summary><p>{kinds[c.trust]} Calculated as: {c.calculation}. {c.confidence} confidence, {Math.round(c.completeness*100)}% complete, {c.factCount} records.</p>
 <ul className="facts">{c.facts.slice(0,20).map(id=>{const f=facts.get(id)!;return <li key={id}><b>{f.label}</b> <time>{when(f.at)}</time><code>{id} · {f.proof??'recorded'} · SHA-256 {f.digest}</code></li>})}</ul>{c.facts.length>20&&<p>The first 20 of {c.factCount} records are shown. The JSON export has the others.</p>}
 {claim===c.id&&<button type="button" className="quiet" onClick={()=>{open(undefined);back.current?.focus();back.current?.scrollIntoView?.({block:'center'})}}>Back to where you were</button>}</details>)}</section>
 <section className="replay"><h2>Recovery Replay</h2><p>{synthetic?'Simulated steps with a fixed clock.':'Recorded steps only, in order.'}</p>{!r.record.recoveries.length&&<p>No recovery in this window.</p>}{r.record.recoveries.map((x,n)=><details key={x.id} open={!n||undefined}><summary><b>{x.outcome}</b> {x.subject}</summary><ol>{x.steps.map((s,i)=><li key={i}><time>{when(s.at)}</time><b>{s.text}</b><code>{s.fact}</code></li>)}</ol></details>)}</section>
 <section><h2>Handovers</h2>{!r.record.handovers.length&&<p>No handovers recorded.</p>}<ul className="relay">{r.record.handovers.map((h,i)=><li key={i}><time>{when(h.at)}</time><span><b>{h.from}</b> to <b>{h.to}</b></span><span>{h.status}</span></li>)}</ul></section>
 <section><h2>Briefing</h2><Listen lines={r.briefing.map(b=>b.text)}/><h3>Transcript</h3>{r.briefing.map((b,i)=><p key={i}>{b.text}</p>)}</section>
 <section><h2>Known gaps and notes</h2>{!r.record.gaps.length&&!r.record.notes.length&&<p>None recorded.</p>}{[...r.record.gaps,...r.record.notes].map((g,i)=><p key={i}>{g}</p>)}<p>Tests, quality gates and code changes are not part of this record, so the report makes no claim about them.</p></section>
 <section><h2>Timeline</h2><details><summary>{r.timeline.length} records</summary><ol className="events">{r.timeline.slice(0,500).map(e=><li key={e.fact}><time>{when(e.at)}</time><b>{e.text}</b><code>{e.fact}</code></li>)}</ol>{r.timeline.length>500&&<p>The first 500 are shown. The JSON export has all of them.</p>}</details></section>
 <section className="exports"><h2>Check and export</h2><p role="status">{note}</p><div className="pair"><div><h3>{synthetic?'Playground files':'Private files'}</h3><p>{synthetic?'Simulated records.':'These contain IDs, names and times. Share them only with people who may see this workspace.'}</p><div className="actions"><button type="button" onClick={()=>save('hooktrace-'+tag+'.html','text/html',page(r))}>HTML</button>
 <button type="button" onClick={()=>save('hooktrace-'+tag+'.md','text/markdown',markdown(r))}>Markdown</button><button type="button" onClick={()=>save('hooktrace-'+tag+'.json','application/json',JSON.stringify(r))}>JSON</button><button type="button" onClick={()=>save('hooktrace-'+tag+'-manifest.json','application/json',JSON.stringify(r.manifest))}>Hash manifest</button><button type="button" onClick={()=>window.print()}>Print / PDF</button></div></div>
 <div><h3>Safe to share</h3><p>Counts, durations and fixed sentences only.</p><div className="actions"><button type="button" onClick={()=>save('hooktrace-public.json','application/json',JSON.stringify(publish(r)))}>Public package</button><button type="button" onClick={share}>Copy public summary</button></div></div></div>
 <div className="actions"><button type="button" onClick={check}><ShieldCheck aria-hidden="true"/>Check integrity</button><small>Rebuilds the report and compares SHA-256 <code>{r.manifest.report.slice(0,16)}…</code></small></div></section></article>
}
export function Showcase({report:p}:{report:PublicReport}){
 return <article className="night"><header className="mast"><p className="source">HISTORICAL RUN<Sep/>PUBLIC SUMMARY</p><h2>THE MORNING AFTER</h2><p>{tagline}</p>
 <strong>{p.metrics.counts.successful} of {p.metrics.counts.executions} audits succeeded in {duration(p.metrics.time.elapsedMs)}.</strong><p>A real unattended run on one computer on 23 December 2026. Two local agents audited synthetic webhook receivers every 30 minutes. They read and recommended. They changed no code. The private records are not published, so you cannot check them from here.</p></header><Comic panels={p.comic}/>
 <Times time={p.metrics.time}/><section className="ledger"><h2>Trust Ledger</h2><p>These labels describe checks made on the private records when this summary was created.</p>{p.ledger.map((c,i)=><details key={i}><summary><Mark trust={c.trust}/> {c.statement}</summary><p>Calculated as: {c.calculation}. {c.confidence} confidence.</p></details>)}</section>
 <section><h2>Recovery drill</h2><p>Before the measured window, the process was deliberately killed after the first agent finished. A new process reused the saved result and completed the review. The drill is not counted above.</p><code>SHA-256 {p.digest}</code></section></article>
}
