import {Edition,localStory,storyMarkdown} from './edition.tsx'
import {useState} from 'react'
import {Activity,ArrowRight,ClipboardList,FileDown,FileJson,History,Printer,ShieldCheck,Sunrise,Users} from 'lucide-react'
import type {Run,useEvidence} from './data.ts'
import {handover,reportMarkdown} from './handover.ts'
import './report.css'

function Fields({items}:{items:[string,string][]}){
 return <dl className="report-fields">{items.map(([k,v],i)=><div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}
function download(run:Run){
 const url=URL.createObjectURL(new Blob([storyMarkdown(localStory(run))+'\n\n'+reportMarkdown(run)],{type:'text/markdown;charset=utf-8'}))
 const link=document.createElement('a')
 link.href=url
 link.download='hooktrace-'+run.meta.id+'-private.md'
 link.click()
 window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function Timeline({entries}:{entries:ReturnType<typeof handover>['timeline']}){
 const [only,setOnly]=useState(false)
 const visible=entries.filter(e=>!only||e.recovery)
 return <section><div className="handover-bar"><h2><Activity/>Event timeline</h2>
 <label><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/> Recovery events only</label></div>
 {!visible.length&&<p>{only?'No recovery events recorded.':'No recorded events.'}</p>}
 <ol className="report-events">{entries.map((e,i)=><li key={i} className={only&&!e.recovery?'screen-hidden':''}>
 <time>{e.at}</time><b>{e.event}</b><span>{e.detail}</span></li>)}</ol></section>
}
export function Report({run,controls}:{run:Run,controls?:ReturnType<typeof useEvidence>}){
 const h=handover(run)
 const tone=/fail|cancel|interrupt|uncertain|unverified/i.test(h.state)?'bad':h.partial||h.state!=='Completed'?'wait':'good'
 return <article className="handover"><Edition story={localStory(run)}/>
 <section className="report-intro">
 <div className="handover-bar"><small><Sunrise/> {h.partial?'Preliminary handover':'Run handover'} · Private</small>
 <b className={'run-status '+tone}>{h.state}</b></div>
 <h2>{h.meta.join(' · ')}</h2>
 <p>{h.summary}</p>
 <div className="report-decision">Recorded decision <b>{h.decision}</b></div>
 <Fields items={h.identity}/>
 <div className="exports"><button type="button" onClick={()=>download(run)}><FileDown/>Private Markdown</button>
 <button type="button" onClick={()=>window.print()}><Printer/>Print / Save PDF</button>
 {!controls?.snapshot&&<a download href={'/api/jobs/'+encodeURIComponent(run.meta.id)+'/report'}><FileJson/>Export private JSON report</a>}</div>
 </section>
 <dl className="report-metrics">{h.metrics.map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
 <section className="attention"><h2><ClipboardList/>Human attention</h2>
 {h.attention.length?<ul>{h.attention.map(line=><li key={line}><ArrowRight/>{line}</li>)}</ul>:<p>No additional actions recorded.</p>}</section>
 <section><h2><Activity/>What happened</h2><p>{h.context} · Credits shown as observed / expected</p>
 {h.scenarios.length?<div className="scroll"><table aria-label="Measured scenario comparisons"><thead><tr>
 <th>Scenario</th><th>Baseline</th><th>Baseline check</th><th>After verification</th><th>After check</th></tr></thead>
 <tbody>{h.scenarios.map((s,i)=><tr key={i}><td>{s.name}</td><td>{s.before}</td><td className={color(s.baseline)}>{s.baseline}</td>
 <td>{s.after}</td><td className={color(s.result)}>{s.result}</td></tr>)}</tbody></table></div>:<p>No scenario records.</p>}</section>
 <section><h2><Users/>Agent handover</h2>
 {!h.receipts&&<p>No agent receipts were recorded.</p>}
 <div className="pair">{h.handoffs.map((agent,i)=><div className="report-agent" key={i}>
 <h3>{agent.title}</h3><Fields items={agent.fields}/></div>)}</div></section>
 <div className="pair"><section><h2><ShieldCheck/>Verification</h2><Fields items={h.verification}/></section>
 <section><h2><History/>Recovery and checkpoints</h2><Fields items={h.reliability}/></section></div>
 <Timeline entries={h.timeline}/>
 </article>
}
function color(value:string){return value==='Failed'?'bad':value==='Passed'?'good':''}
