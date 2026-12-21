import {useState,type ReactNode} from 'react'
import {CheckCircle2,CircleDashed,ArrowRight,TriangleAlert} from 'lucide-react'
import {clock,type Run} from './data.ts'
type Props={run:Run}
const roles={map:'Repository mapper',contract:'Contract analyst',scenarios:'Scenario engineer',plan:'Repair planner',worker:'Coding worker',verify:'Verification',report:'Reporter'}
function Panel({title,children}:{title:string,children:ReactNode}){
 return <section><h2>{title}</h2>{children}</section>
}
function Badge({value}:{value?:string}){
 const good=['OK','accepted','passed','complete'].includes(value??'')
 const bad=['ERROR','rejected','failed'].includes(value??'')
 const Icon=good?CheckCircle2:bad?TriangleAlert:CircleDashed
 return <span className={'badge '+(good?'good':bad?'bad':'wait')}><Icon size={14}/>{value??'pending'}</span>
}
function Metrics({items}:{items:[string,ReactNode][]}){
 return <div className="metrics">{items.map(([k,v])=><div className="metric" key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
}
function Comparison({run}:Props){
 return <Panel title="Business effects per scenario"><div className="scroll"><table><thead><tr><th>Scenario</th><th>Expected</th><th>Baseline</th><th>After</th><th>Check</th></tr></thead>
 <tbody>{run.scenarios?.map((row,i)=>{
   const next=run.verify?.after[i]
   return <tr key={row.name}><td>{row.name}</td><td>{row.expected}</td><td className={row.pass?'':'bad'}>{row.effects}</td>
    <td>{next?.effects??'—'}</td><td><Badge value={next?(next.pass?'passed':'failed'):undefined}/></td></tr>
 })}</tbody></table></div>{!run.scenarios&&<p>Waiting for the receiver measurements.</p>}</Panel>
}
export function Overview({run}:Props){
 const report=run.report,log=run.history
 const end=report?.ended??log.at(-1)?.at??run.meta.start
 const seconds=Math.max(0,Math.floor((Date.parse(end)-Date.parse(run.meta.start))/1000))
 const n=run.scenarios?.filter(x=>!x.pass).length
 const repairs=run.worker?.kind==='tirion'?1:0
 return <>
 <div className="hero"><div><small>SQLite · credit ledger</small><h2>{report?.decision??log.at(-1)?.event??'Starting'}</h2><p>{report?.action??'Waiting for a verified result'}</p></div>
 <div><small>SonarQube Cloud</small><Badge value={run.verify?.gate.status}/></div></div>
 <Metrics items={[[report?'Runtime':'Recorded span',seconds+'s'],['Scenarios',run.scenarios?.length??'—'],['High · failed checks',n??'—'],['Recoveries',log.filter(e=>e.event==='resume').length]]}/>
 <Comparison run={run}/>
 <div className="pair"><Panel title="Last checkpoint"><code>{log.filter(e=>e.event==='checkpoint').at(-1)?.detail??'Waiting'}</code></Panel>
 <Panel title="Tirion repairs"><p>{repairs} attempted · {Number(report?.decision==='accepted')} accepted · {Number(repairs>0&&report?.decision==='rejected')} rejected</p></Panel></div>
 <Activity run={run}/></>
}
export function Repository({run}:Props){
 return <><Panel title="Included sample · Express"><code>{run.meta.revision}</code><p>POST {run.contract?.route??'…'} · {run.contract?.profile}</p>
 {run.map?.map(x=><div className="line" key={x.label}><b>{x.label}</b><code>{x.file}:{x.line}</code></div>)}</Panel>
 <Panel title="Contract scope">{run.contract?.assumptions.map(x=><p key={x}>{x}</p>)}</Panel>
 <Panel title="Observed baseline mismatches">{run.scenarios?.filter(x=>!x.pass).map(x=><p key={x.name}>{x.name} · expected {x.expected}, measured {x.effects} · fixtures/red.ts:1</p>)}</Panel></>
}
export function Scenarios({run}:Props){
 const [index,select]=useState(0)
 const first=run.scenarios?.[index],next=run.verify?.after[index]
 return <><Comparison run={run}/>{first&&<><label>Inspect scenario <select value={index} onChange={e=>select(Number(e.target.value))}>{run.scenarios?.map((r,i)=><option key={r.name} value={i}>{r.name}</option>)}</select></label>
 <div className="pair">{[first,next].map((row,i)=><Panel key={i} title={i?'After · '+(run.worker?.kind??'pending'):'Baseline'}>
 {row?<><p>{row.effects} observed / {row.expected} expected</p><ol>{row.timeline.map((item,j)=><li key={j}>{item}</li>)}</ol></>:<p>No result recorded.</p>}</Panel>)}</div></>}</>
}
export function Activity({run}:Props){
 return <Panel title="Agent handoffs">{Object.entries(roles).map(([id,name])=>{
 const events=run.history.filter(e=>e.detail===id)
 const start=events.find(e=>e.event==='started'),done=events.find(e=>e.event==='completed')
 return <div key={id} className="line"><b>{name}</b><code>{clock(start?.at)} → {clock(done?.at)}</code><code>{done?id+'.json':'—'}</code>
 <Badge value={done?'complete':start?'started':undefined}/></div>
 })}</Panel>
}
export function Repair({run}:Props){
 const w=run.worker,v=run.verify,g=v?.gate
 return <><Panel title="Repair brief"><p>{run.plan?.brief??'Awaiting baseline'}</p><Badge value={run.report?.decision}/></Panel>
 <Panel title={'Worker · '+(w?.kind??'pending')}><p>{w?.reason}</p><p>Session {w?.session??'—'} · exit {w?.exit??'—'}</p>
 <code>Base {w?.base||'—'}<br/>SHA-256 {w?.digest||'—'}</code><p>Files changed · {w?.files.join(', ')||'none recorded'}</p>
 {w?.diff.split('\n').map(line=><pre className={line.startsWith('+')?'good':'bad'} key={line}>{line}</pre>)}</Panel>
 <Panel title="Independent checks">{Object.entries(v?.checks??{}).map(([key,pass])=><div className="line" key={key}><code>npm run {key==='tests'?'test':key}</code><Badge value={pass?'passed':'failed'}/></div>)}
 <p>SonarQube <Badge value={g?.status}/></p><p>{g?.reason}</p><code>{g?.analysis} {g?.revision}</code></Panel><Comparison run={run}/></>
}
export function Audit({run}:Props){
 const [all,toggle]=useState(false)
 return <Panel title="Recovery and audit"><label><input type="checkbox" checked={all} onChange={e=>toggle(e.target.checked)}/> Recovery events only</label>
 {run.history.filter(e=>!all||['interrupt','resume','retained','checkpoint','skipped'].includes(e.event)).map((e,i)=><div className="line" key={i}><code>{e.at}</code><b>{e.event}</b><span>{e.detail}</span></div>)}</Panel>
}
export function Report({run}:Props){
 const r=run.report
 if(!r)return <Panel title="Morning report">No completed report for this run.</Panel>
 return <><Panel title="Morning report"><Badge value={r.decision}/><p>{r.ended} · {r.recoveries} recoveries</p>
 <p>Baseline failures · {r.findings.join(', ')||'none'}</p>
 <p>After verification · {run.verify?.after.length?r.remaining.join(', ')||'all scenarios passed':'no results'}</p>
 <p>Failed checks · {r.failedChecks.join(', ')||'none recorded'}</p>
 <p>Worker · {run.worker?.kind} · gate {run.verify?.gate.status}</p><p>{r.limit}</p></Panel>
 <Panel title="Human action"><p className="flex items-center gap-3"><ArrowRight size={18}/>{r.action}</p></Panel></>
}
