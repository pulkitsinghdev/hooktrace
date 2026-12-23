import {useEffect,useState} from 'react'
import {ShieldCheck,Square,Sunrise,Volume2} from 'lucide-react'
import {duration,publish,shareText,verify} from '../src/report/engine.ts'
import {markdown,page} from '../src/report/export.ts'
import type {PublicReport,Report,Scene} from '../src/report/types.ts'
import './report.css'

export const tagline="Your agents worked through the night. Here's their evidence-backed story."
export function save(name:string,type:string,body:string){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([body],{type}));link.download=name;link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
export const when=(at:string)=>at.replace('T',' ').replace(/\.\d+Z$/,' UTC')
// Reads the briefing with a voice installed on this device. No text is sent to a speech service.
function Listen({lines}:{lines:string[]}){
 const [voice,setVoice]=useState<SpeechSynthesisVoice>()
 useEffect(()=>{
  const synth=window.speechSynthesis
  if(!synth)return
  const refresh=()=>setVoice(synth.getVoices().find(v=>v.localService&&v.lang.startsWith('en')))
  refresh();synth.addEventListener('voiceschanged',refresh)
  return ()=>{synth.removeEventListener('voiceschanged',refresh);synth.cancel()}
 },[])
 if(!voice)return <small>No voice is installed on this device. Read the briefing below.</small>
 return <><button type="button" onClick={()=>{speechSynthesis.cancel();const s=new SpeechSynthesisUtterance(lines.join(' '));s.voice=voice;speechSynthesis.speak(s)}}><Volume2/>Listen</button><button type="button" onClick={()=>speechSynthesis.cancel()}><Square/>Stop</button></>
}
function Robot({n,scene}:{n:number,scene:Scene}){
 const calm=!['uncertain','interrupted','dead-letter','refused'].includes(scene)
 return <svg viewBox="0 0 160 65" aria-hidden="true"><path d="M1 56h158M3 49l21-12 13 6 18-34 30 31 19-12 33 16 22-10" stroke="currentColor" fill="none" strokeWidth="2"/><g transform={'translate('+(23+n%3*32)+' 0) rotate('+(n%2?6:-6)+' 34 30)'}><rect x="10" y="15" width="48" height="34" rx="9" fill="#ffcd53" stroke="currentColor" strokeWidth="3"/><path d="M34 15V6M19 49l-3 9m30-9 6 9M7 36l-6-9m59 7 9-13" stroke="currentColor" strokeWidth="3"/><circle cx="34" cy="5" r="4"/><circle cx="25" cy="29" r="4"/><circle cx="43" cy="29" r="4"/><path d={calm?'M28 38q6 8 12 0':'M30 41l8-3'} fill="none" stroke="currentColor" strokeWidth="2"/></g></svg>
}
const Comic=({panels}:{panels:{n:number,scene:Scene,caption:string,facts?:string[]}[]})=><div className="strip"><h3>Night Shift Comic</h3><div>{panels.map(p=><figure key={p.n} data-scene={p.scene}><Robot n={p.n} scene={p.scene}/><figcaption title={p.facts?.length?'From '+p.facts.join(', '):undefined}>{p.caption}</figcaption></figure>)}</div></div>
const Times=({time:t}:{time:Report['metrics']['time']})=><dl className="report-metrics">{([['Elapsed',t.elapsedMs],['Working',t.activeMs],['Scheduled waits',t.scheduledMs],['Waiting only for a person',t.waitingMs],['Idle',t.idleMs],['Any item waiting for a person',t.unresolvedMs]] as const).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{duration(v)}</dd></div>)}</dl>
const Counts=({counts:c}:{counts:Report['metrics']['counts']})=><dl className="report-metrics">{([['Total',c.executions],['Successful',c.successful],['Failed',c.failed],['Uncertain',c.uncertain],['Recovered',c.recovered],['Still in progress',c.pending]] as const).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
export function Night({report:r}:{report:Report}){
 const [note,say]=useState(''),facts=new Map(r.record.facts.map(f=>[f.id,f])),synthetic=r.record.source.kind==='playground',tag=synthetic?'playground':'private'
 const share=async()=>{try{await navigator.clipboard.writeText(shareText(publish(r)));say('Shareable summary copied. It contains counts only.')}catch{say('Clipboard unavailable.')}}
 const check=()=>{const v=verify(JSON.parse(JSON.stringify(r)));say(v.ok?'Rebuilt from '+v.facts+' records. Every section matches the manifest.':'Check failed: '+v.problems.join('; '))}
 return <article className="handover"><div className="edition">
 <div className="mast"><small><Sunrise/> HOOKTRACE / {r.record.source.label.toUpperCase()} / {synthetic?'SIMULATED':'PRIVATE'}</small><h2>THE MORNING AFTER</h2>
 <p>{r.record.source.kind==='local-archive'?tagline:synthetic?'A synthetic night, reported with the real engine.':'Your delivery record, from acceptance to acknowledgement.'}</p>
 <b>{r.summary.headline}</b><p>{when(r.record.window.from)} to {when(r.record.window.to)}</p>
 <div className="actions"><Listen lines={r.briefing.map(b=>b.text)}/><button type="button" onClick={check}><ShieldCheck/>Check integrity</button><button type="button" onClick={share}>Copy public summary</button>
 <button type="button" onClick={()=>save('hooktrace-public.json','application/json',JSON.stringify(publish(r)))}>Public package</button><button type="button" onClick={()=>save('hooktrace-'+tag+'.html','text/html',page(r))}>HTML</button>
 <button type="button" onClick={()=>save('hooktrace-'+tag+'.md','text/markdown',markdown(r))}>Markdown</button><button type="button" onClick={()=>save('hooktrace-'+tag+'.json','application/json',JSON.stringify(r))}>JSON</button><button type="button" onClick={()=>window.print()}>Print / PDF</button></div>
 <small role="status">{note}</small></div>
 <Comic panels={r.comic}/></div>
 <Times time={r.metrics.time}/><Counts counts={r.metrics.counts}/>
 <section className="attention"><h2>Needs your decision</h2>{!r.attention.proposed.length&&<p>Nothing is waiting for you.</p>}
 {r.attention.proposed.map(a=><div key={a.id}><h3>{a.title}</h3><p>{a.why}</p><p>Suggested step: {a.step}</p></div>)}
 {r.attention.performed.length>0&&<details><summary>Already done by people · {r.attention.performed.length}</summary>{r.attention.performed.map((p,i)=><p key={i}>{when(p.at)} · {p.by} · {p.title}</p>)}</details>}</section>
 <section><h2><ShieldCheck/>Trust Ledger</h2><p>Verified claims rest only on checked records. Derived claims are calculated. Open a claim to see how.</p>
 {r.ledger.map(c=><details key={c.id}><summary><b>{c.trust}</b> {c.statement}</summary><p>Calculated as: {c.calculation}. {c.confidence} confidence, {Math.round(c.completeness*100)}% complete, {c.factCount} records.</p>
 {c.facts.slice(0,20).map(id=>{const f=facts.get(id)!;return <p key={id}><code>{when(f.at)} · {f.label} · {id} · {f.proof??'recorded'} · SHA-256 {f.digest}</code></p>})}</details>)}</section>
 <section><h2>Recovery Replay</h2>{!r.record.recoveries.length&&<p>No recovery in this window.</p>}{r.record.recoveries.map(x=><details key={x.id}><summary><b>{x.outcome}</b> {x.subject}</summary><ol className="report-events">{x.steps.map((s,i)=><li key={i}><time>{when(s.at)}</time><b>{s.text}</b><span>{s.fact}</span></li>)}</ol></details>)}</section>
 <section><h2>Handovers</h2>{!r.record.handovers.length&&<p>No handovers recorded.</p>}{r.record.handovers.map((h,i)=><p key={i}>{when(h.at)} · {h.from} → {h.to} · {h.status}</p>)}</section>
 <section><h2>Briefing</h2>{r.briefing.map((b,i)=><p key={i}>{b.text}</p>)}</section>
 <section><h2>Known gaps and notes</h2>{[...r.record.gaps,...r.record.notes].map((g,i)=><p key={i}>{g}</p>)}</section>
 <section><h2>Timeline</h2><details><summary>{r.timeline.length} records</summary><ol className="report-events">{r.timeline.slice(0,500).map(e=><li key={e.fact}><time>{when(e.at)}</time><b>{e.text}</b><span>{e.fact}</span></li>)}</ol></details></section></article>
}
export function Showcase({report:p}:{report:PublicReport}){
 return <article className="handover"><div className="edition"><div className="mast"><small><Sunrise/> HOOKTRACE / HISTORICAL RUN / PUBLIC SUMMARY</small><h2>THE MORNING AFTER</h2><p>{tagline}</p>
 <b>{p.metrics.counts.successful} of {p.metrics.counts.executions} audits succeeded in {duration(p.metrics.time.elapsedMs)}.</b><p>A real unattended run on one computer on 23 December 2026. Two local agents audited synthetic webhook receivers every 30 minutes. They read and recommended. They changed no code. The private records are not published, so you cannot check them from here.</p></div><Comic panels={p.comic}/></div>
 <Times time={p.metrics.time}/><section><h2><ShieldCheck/>Trust Ledger</h2><p>These labels describe checks made on the private records when this summary was created.</p>{p.ledger.map((c,i)=><details key={i}><summary><b>{c.trust}</b> {c.statement}</summary><p>Calculated as: {c.calculation}. {c.confidence} confidence.</p></details>)}</section>
 <section><h2>Recovery drill</h2><p>Before the measured window, the process was deliberately killed after the first agent finished. A new process reused the saved result and completed the review. The drill is not counted above.</p><code>SHA-256 {p.digest}</code></section></article>
}
