import {useEffect,useState} from 'react'
import {Sunrise,ShieldCheck,Volume2,Square} from 'lucide-react'
import type {Run} from './data.ts'
import {handover} from './handover.ts'

type Entry={label:string,proof:string,trust:'Verified'|'Derived'|'Uncertain'|'Unverified'}
export type Story={summary:string,entries:Entry[],panels:string[],actions:string[],replay:string[],timing:string,scope:string}
const fixed=(x:number)=>Math.round(x/100)/10+' s'
export function localStory(run:Run):Story{
 const h=handover(run)
 const entries:Entry[]=[],panels:string[]=[]
 const rows=run.scenarios??[],failed=rows.filter(r=>!r.pass)
 const hash=run.native?.measurementHash
 if(rows.length){
  entries.push({label:rows.length+' scenarios measured · '+failed.length+' mismatches',proof:(hash?'Journal measurements · SHA-256 '+hash:'scenarios.json')+' · '+h.summary,trust:hash?'Verified':'Derived'})
  panels.push('Roll call. '+rows.length+' scenarios checked in.')
  if(failed.length)panels.push('Plot twist. '+failed.length+' missed the contract.')
 }
 let active=0
 for(const [i,a] of (run.agents??[]).entries()){
  const agent=h.handoffs[i]
  const receipt=a.state==='Recorded'
  entries.push({label:agent.title+' · '+a.state,proof:agent.fields.map(([k,v])=>k+' '+v).join(' · ')+(a.receiptDigest?' · SHA-256 '+a.receiptDigest:''),
   trust:receipt&&a.receiptDigest?'Verified':receipt?'Derived':'Uncertain'})
  if(receipt&&a.started&&a.ended)active+=Math.max(0,Date.parse(a.ended)-Date.parse(a.started))
  if(receipt&&a.priorReceiptDigest&&a.priorReceiptDigest===run.agents?.[i-1]?.receiptDigest)panels.push('Baton received. Review is linked to the prior receipt.')
 }
 if(run.checkpoint)entries.push({label:'Checkpoint · '+run.checkpoint.phase,proof:'Completed '+run.checkpoint.completed.join(', ')+' · Next '+(run.checkpoint.next.join(', ')||'none listed'),trust:'Derived'})
 if(run.verify){
  entries.push({label:'Verification · '+(run.verify.passed?'passed':'failed'),proof:'verify.json · '+h.context+' · gate '+run.verify.gate.status,trust:'Derived'})
  if(run.verify.passed&&run.verify.after.length&&run.verify.after.every(r=>r.pass))panels.push('Second take. All recorded comparisons passed.')
 }
 const replay=h.timeline.filter(e=>e.recovery||e.event==='checkpoint').map(e=>[e.at,e.event,e.detail].join(' · '))
 if(h.timeline.some(e=>e.event==='resume')&&run.reused?.length)panels.push('Back on shift. Prior work was retained.')
 if(h.partial)panels.push('To be continued. A final outcome is missing.')
 entries.push({label:h.state,proof:h.identity.map(f=>f.join(' · ')).join(' / '),trust:h.partial?'Uncertain':'Derived'})
 const schedule=run.native?.schedule
 if(schedule)entries.push({label:'Scheduled audit '+schedule.cycle,trust:'Derived',proof:'window.json and finished.json · '+schedule.scheduled+' seconds planned · '+schedule.interval+' seconds between audits · '+schedule.elapsed+' seconds elapsed for the entire window. Idle time was not independently measured.'})
 const elapsed=h.identity.find(([k])=>k.includes('elapsed')||k==='Elapsed')?.[1]
 return {scope:run.native?'Local Omega audit':'Playground',summary:h.summary+' · '+(h.partial?'Preliminary record.':'Recorded decision · '+h.decision+'.'),
  entries,panels,replay,actions:h.attention,timing:'Recorded span '+elapsed+' · '+(active?'Measured model turns '+fixed(active):'Model time unknown')+(schedule?' · Scheduled interval '+schedule.interval/60+' min · Idle time unknown':' · Schedule and idle time unknown for this job')}
}
export async function publicPackage(story:Story){
 // A closed set of counts only. No free text, identifiers, paths, timestamps or customer data.
 const summary={version:1,claims:story.entries.length,verified:story.entries.filter(e=>e.trust==='Verified').length,
  uncertain:story.entries.filter(e=>e.trust==='Uncertain').length,actions:story.actions.length}
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(summary)))
 return {summary,manifest:{algorithm:'SHA-256',encoding:'UTF-8 compact JSON of summary',digest:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')}}
}
function save(value:string,ext:string,mime:string){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([value],{type:mime}))
 link.download='hooktrace-'+(ext==='public.json'?'':'private.')+ext
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
export function storyMarkdown(s:Story){
 return ['# The Morning After · Private',s.scope,s.summary,s.timing,'## Trust Ledger',...s.entries.map(e=>e.trust+' · '+e.label+' — '+e.proof),
 '## Night Shift Comic',...s.panels,'## Recovery Replay',...s.replay,'## Human attention',...s.actions].join('\n\n')
}
export function interactive(s:Story){
 const escape=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Private handover</title><style>body{max-width:760px;margin:auto;padding:6%;font:17px/1.6 system-ui;color:#13263a;background:#fffdf4}h1{font: bold 48px Georgia}details{padding:14px;border-top:1px solid;overflow-wrap:anywhere}summary{cursor:pointer}</style><h1>The Morning After</h1><p>Private · '+escape(s.scope)+'</p><p>'+escape(s.summary)+'</p><p>'+escape(s.timing)+'</p><h2>Trust Ledger</h2>'+
 s.entries.map(e=>'<details><summary>'+escape(e.trust+' · '+e.label)+'</summary>'+escape(e.proof)+'</details>').join('')+
 [['Night Shift Comic',...s.panels],['Recovery Replay',...s.replay],['Attention',...s.actions]].map(([k,...items])=>'<h2>'+k+'</h2>'+items.map(x=>'<p>'+escape(x)+'</p>').join('')).join('')+'</html>'
}
export function Edition({story:s,workspace=false}:{story:Story,workspace?:boolean}){
 const [message,setMessage]=useState('')
 const [voice,setVoice]=useState<SpeechSynthesisVoice>()
 useEffect(()=>{
  if(!window.speechSynthesis)return
  const synth=window.speechSynthesis
  const refresh=()=>setVoice(synth.getVoices().find(v=>v.localService&&v.lang.startsWith('en')))
  refresh();synth.addEventListener('voiceschanged',refresh)
  return ()=>{synth.removeEventListener('voiceschanged',refresh);synth.cancel()}
 },[])
 const read=()=>{
  if(!voice)return
  speechSynthesis.cancel()
  const speech=new SpeechSynthesisUtterance([s.summary,s.timing,...s.actions].join('. '))
  speech.voice=voice;speech.onerror=()=>setMessage('Local narration unavailable.')
  speechSynthesis.speak(speech)
 }
 return <div className="edition">
 <div className="mast"><small><Sunrise/> HOOKTRACE / {s.scope} / PRIVATE EDITION</small>
 <h2>THE MORNING AFTER</h2>
 <p>{workspace?'Your delivery record, from acceptance to acknowledgement.':!s.entries.some(e=>e.label.includes('→')&&e.label.includes('Recorded'))?'A handover from recorded evidence.':"Your agents worked through the night. Here's their evidence-backed story."}</p>
 <b>{s.summary}</b><p>{s.timing}</p>
 <div className="actions">{voice?<><button type="button" onClick={read}><Volume2/>Listen</button><button type="button" onClick={()=>speechSynthesis.cancel()}><Square/>Stop</button></>:<small>Local voice unavailable</small>}
 <button type="button" onClick={()=>save(interactive(s),'html','text/html')}>Interactive HTML</button>
 <button type="button" onClick={async()=>{try{save(JSON.stringify(await publicPackage(s)),'public.json','application/json')}catch{setMessage('Export unavailable.')}}}>Public counts + manifest</button>
 <button type="button" onClick={async()=>{try{const p=await publicPackage(s);await navigator.clipboard.writeText('HookTrace · '+p.summary.claims+' ledger entries · '+p.summary.uncertain+' uncertain · '+p.summary.actions+' attention items');setMessage('Public summary copied.')}catch{setMessage('Clipboard unavailable.')}}}>Copy summary</button>
 {workspace&&<><button type="button" onClick={()=>save(storyMarkdown(s),'md','text/markdown')}>Markdown</button><button type="button" onClick={()=>save(JSON.stringify(s),'json','application/json')}>Private JSON</button><button type="button" onClick={()=>window.print()}>Print / PDF</button></>}
 </div><small role="status">{message}</small></div>
 {s.panels.length>0&&<div className="strip"><h3>Night Shift Comic</h3><div>{s.panels.map((line,i)=><figure key={i}><svg viewBox="0 0 160 65" aria-hidden="true"><path d="M1 56h158M3 49l21-12 13 6 18-34 30 31 19-12 33 16 22-10" stroke="currentColor" fill="none" strokeWidth="2"/><g transform={'translate('+(23+i%3*32)+' 0) rotate('+(i%2?6:-6)+' 34 30)'}><rect x="10" y="15" width="48" height="34" rx="9" fill="#ffcd53" stroke="currentColor" strokeWidth="3"/><path d="M34 15V6M19 49l-3 9m30-9 6 9M7 36l-6-9m59 7 9-13" stroke="currentColor" strokeWidth="3"/><circle cx="34" cy="5" r="4"/><circle cx="25" cy="29" r="4"/><circle cx="43" cy="29" r="4"/><path d={i%2?'M30 41l8-3':'M28 38q6 8 12 0'} fill="none" stroke="currentColor" strokeWidth="2"/></g></svg><figcaption>{line}</figcaption></figure>)}</div></div>}
 <section><h2><ShieldCheck/>Trust Ledger</h2><p>Expand a claim to inspect its supporting record.</p>
 {s.entries.map((e,i)=><details key={i}><summary><b>{e.trust}</b> {e.label}</summary><code>{e.proof}</code></details>)}
 {!s.entries.length&&<p>No evidence recorded yet.</p>}</section>
 {s.replay.length>0&&<section><h2>Recovery Replay</h2><ol>{s.replay.map((line,i)=><li key={i}>{line}</li>)}</ol></section>}
 {workspace&&<section><h2>Human attention</h2>{s.actions.length?s.actions.map((x,i)=><p key={i}>{x}</p>):<p>No unresolved deliveries in this view.</p>}</section>}
 </div>
}
