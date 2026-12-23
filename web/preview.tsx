import {useState} from 'react'
import type {JobState} from './api.ts'
import type {Report} from '../src/report/types.ts'
import {advice,EventHead,Figures,JobHead,State} from './parts.tsx'
import {scenarios,simulate} from './simulate.ts'
import {duration} from '../src/report/engine.ts'

const ends:Record<string,JobState>={successful:'delivered',failed:'dead',uncertain:'uncertain',pending:'queued',cancelled:'cancelled'}
const clock=(at:string)=>at.slice(11,19)
const word:Record<string,string>={delivered:'The receiver answered. Delivered.',retry:'Not accepted. An automatic retry is set.',dead:'Refused for good. A person needs to look.',uncertain:'Data was sent but no clear answer came. Nothing is sent again until a person checks.',interrupted:'The worker stopped during the send. The outcome is unknown.'}
// One simulated delivery, told from the same records the report is built from.
export function Trace({report}:{report:Report}){
 const rows=report.record.facts.map(f=>{
  const result=String(f.detail.result??''),key=result.replace('not sent, ','')
  return {f,title:f.type==='event'?'Event accepted':f.type==='attempt'?f.label+(f.detail.code?', HTTP '+f.detail.code:result.startsWith('not sent')?', no connection':', no answer'):f.label==='duplicate'?'Repeat recognised':f.label==='replay'?'A person sent it again':'Signature refused',
   why:f.type==='event'?'The signature matched, so the event was stored.':f.type==='attempt'?word[key]??key:f.label==='duplicate'?'Same event ID and body. Stored once and delivered once.':f.label==='replay'?'The receiver was fixed first.':'Nothing was stored and nothing was delivered.',
   tone:f.type!=='attempt'?(f.label==='signature rejected'?'bad':'plain'):key==='delivered'?'good':key==='dead'?'bad':'warn'}
 }),end=report.record.executions[0]
 return <div className="trace"><ol>{rows.map(r=><li key={r.f.id} className={r.tone}><time>{clock(r.f.at)}</time><div><b>{r.title}</b><p>{r.why}</p></div></li>)}</ol>
 <p className="verdict">{end?<><State value={ends[end.outcome]}/> {advice[ends[end.outcome]]}</>:<><State value="dead">refused</State> The sender received HTTP 401.</>}</p></div>
}
export function Tryout({choices=scenarios.map(s=>s.id)}:{choices?:string[]}){
 const [id,pick]=useState(choices[0]),list=scenarios.filter(s=>choices.includes(s.id)),now=list.find(s=>s.id===id)!
 return <div className="tryout"><fieldset><legend>Choose what goes wrong</legend>{list.map(s=><label key={s.id}><input type="radio" name="tryout" checked={s.id===id} onChange={()=>pick(s.id)}/><span><b>{s.title}</b>{s.text}</span></label>)}</fieldset>
 <div aria-live="polite"><h3>{now.title}</h3><Trace key={id} report={simulate([id])}/></div></div>
}
const views=['Event inbox','Deliveries','Destinations','Incidents'] as const
export function Screens(){
 const [view,show]=useState<typeof views[number]>('Event inbox'),r=simulate(scenarios.map(s=>s.id)),facts=r.record.facts,c=r.metrics.counts,name=(id?:string)=>scenarios.find(s=>s.id===id)?.id+'-1001'
 return <div className="shot"><div className="switch" role="group" aria-label="Product screens">{views.map(v=><button type="button" key={v} aria-pressed={v===view} onClick={()=>show(v)}>{v}</button>)}</div><small className="tag">Synthetic data, real interface</small>
 <div className="rows" aria-live="polite">
 {view==='Event inbox'&&<><Figures items={[['Events',c.received],['Delivered',c.successful],['Attempts',c.attempts],['Recovered',c.recovered]]}/>{facts.filter(f=>f.type==='event').map(f=><div className="row" key={f.id}><EventHead external={name(f.subject)} kind="order.paid" created={f.at}/></div>)}</>}
 {view==='Deliveries'&&r.record.executions.map(e=><div className="row" key={e.id}><JobHead state={ends[e.outcome]} to={name(e.id)} created={facts.find(f=>f.id===e.facts[0])!.at}/><p>{advice[ends[e.outcome]]}</p></div>)}
 {view==='Destinations'&&<div className="row tall"><h3>shop.example.com</h3><p><State value="delivered">Verified</State></p><p>Ownership is proved with a DNS record or a file on the host. The proof is checked again before every send, so events never go to a host you do not control.</p><code>_hooktrace.shop.example.com</code></div>}
 {view==='Incidents'&&r.attention.proposed.map(a=><div className="row" key={a.id}><h3>{a.title}</h3><p>{a.why} Suggested step: {a.step}</p></div>)}
 </div><p className="note">Simulated night of {duration(r.metrics.time.elapsedMs)}. Your workspace shows your own records.</p></div>
}
