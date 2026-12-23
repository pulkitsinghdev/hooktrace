import {useEffect,useState} from 'react'
import {api,type ApiError,type Incident,type Overview} from './api.ts'
import {AgentFigure,poses,type Pose} from './figure.tsx'
import {when} from './parts.tsx'
import {save} from './night.tsx'

export type TaskRow={id:string,incident:string,kind:Incident['kind'],state:'proposed'|'approved'|'completed'|'uncertain'|'rejected'|'cancelled',cause:string|null,agrees:boolean|null,created:string,approved:boolean,ended:string|null}
export type Bundle={id:string,digest:string,suggestion:string,created:string,ended:string|null,evidence:{facts:{kind:string,provider:string,triesAllowed:number,receiverDeclaredIdempotent:boolean,attempts:{n:number,code:number|null,result:string|null,sent:boolean|null,error:string|null,ms:number|null}[]},assessment:{cause:string,basis:string}},boundary:{runs:string,model:string,maximumModelRequests:number,tools:string,automaticActions:string},verification:string}
const said:Record<TaskRow['state'],string>={proposed:'Waiting for an owner to approve the task.',approved:'Approved. Someone needs to run it on their own computer and upload the receipt. HookTrace cannot see that run while it happens.',completed:'Finished. The answer agrees with the fixed rules.',uncertain:'Finished, but the answer does not agree with the fixed rules. Review it.',rejected:'Rejected by an owner.',cancelled:'Cancelled.'}
const label=(x:string)=>x.replaceAll('-',' ')
export function Agents({path,data,busy,act}:{path:string,data:Overview,busy:boolean,act:(route:string,body:object)=>Promise<boolean>}){
 const [tasks,set]=useState<TaskRow[]>(),[note,say]=useState(''),[live,work]=useState<Pose>(),[detail,show]=useState<Bundle>(),[at,checked]=useState('')
 const owner=data.role==='owner',operator=data.role!=='viewer'
 useEffect(()=>{let on=true;api<TaskRow[]>(path+'/tasks').then(t=>{if(on){set(t);checked(new Date().toISOString())}}).catch((e:ApiError)=>{if(on){say(e.message);work('error')}});return ()=>{on=false}},[path])
 // The pose comes from a request that is running now, or from the stored state of the newest open task.
 const open=tasks?.find(t=>t.state==='proposed'||t.state==='approved'),pose:Pose=live??(open?'asleep':'idle'),newest=tasks?.[0]
 const waiting=data.incidents.filter(i=>i.state==='open'&&!tasks?.some(t=>t.incident===i.id))
 const run=async(during:Pose,route:string,body:object)=>{work(during);say('');if(!await act(path+'/'+route,body))work('error')}
 const read=(id:string)=>{work('reading');say('');void api<Bundle>(path+'/tasks/'+id).then(b=>{show(b);work(undefined)}).catch((e:ApiError)=>{say(e.message);work('error')})}
 const upload=(id:string,file?:File)=>void file?.text().then(v=>run('review','task-receipt',{id,receipt:JSON.parse(v)})).catch(()=>{say('That file is not a receipt.');work('error')})
 return <><section className="activity"><AgentFigure pose={pose} label={'Agent status: '+poses[pose].label}/><div><h2>{poses[pose].label}</h2><p role="status">{poses[pose].means} {open&&!live&&said[open.state]}</p>
 <dl className="facts-list"><div><dt>Role</dt><dd>Failure diagnosis, on request</dd></div><div><dt>Runs on</dt><dd>An operator’s own computer, offline</dd></div><div><dt>Can use</dt><dd>One model request and no tools</dd></div><div><dt>Can act</dt><dd>No. People approve, replay and resolve.</dd></div><div><dt>Last checked</dt><dd>{at?when(at):'not yet'}</dd></div></dl>{note&&<p role="alert">{note}</p>}</div></section>
 {!!waiting.length&&<section><h2>Incidents without a diagnosis</h2>{waiting.slice(0,10).map(i=><div className="row" key={i.id}><p><b>{i.kind==='approval'?'waiting for approval':i.kind}</b> since {when(i.opened)}</p>{operator&&<button type="button" disabled={busy} onClick={()=>void run('research','diagnose',{id:i.id})}>Collect evidence and ask</button>}</div>)}</section>}
 <section><h2>Tasks and handovers</h2>{!tasks&&!note&&<p role="status">Loading…</p>}{tasks&&!tasks.length&&<p>No agent task yet. When a delivery fails, you can ask for a diagnosis here.</p>}
 {tasks?.map(t=><div className="row task" key={t.id}><h3>{t.cause?'Suggested cause: '+label(t.cause):'Diagnosis of a delivery that is '+(t.kind==='approval'?'waiting for approval':t.kind)}</h3><p>{said[t.state]}</p>
 <ol className="stages"><li className="done">Evidence collected<time>{when(t.created)}</time></li><li className={t.approved?'done':''}>Approved by an owner<time>{t.approved?'yes':t.state==='proposed'?'waiting':'no'}</time></li><li className={t.ended&&t.cause?'done':''}>Receipt checked<time>{t.ended&&t.cause?when(t.ended):'not received'}</time></li></ol>
 <div className="actions"><button type="button" onClick={()=>read(t.id)}>View evidence</button>{owner&&t.state==='proposed'&&<button type="button" disabled={busy} onClick={()=>void act(path+'/task-approve',{id:t.id})}>Approve task</button>}{owner&&(t.state==='proposed'||t.state==='approved')&&<button type="button" className="quiet" disabled={busy} onClick={()=>void act(path+'/task-reject',{id:t.id})}>Reject task</button>}
 {operator&&t.state==='approved'&&<><button type="button" onClick={()=>void api<object>(path+'/tasks/'+t.id).then(b=>save('hooktrace-task.json','application/json',JSON.stringify(b))).catch((e:ApiError)=>say(e.message))}>Download task file</button><label className="file">Upload receipt file<input type="file" accept="application/json" onChange={e=>upload(t.id,e.target.files?.[0])}/></label></>}</div>
 {detail?.id===t.id&&<div className="evidence"><h4>Evidence examined</h4><p>{detail.evidence.assessment.basis} Fixed rules say: {label(detail.evidence.assessment.cause)}.</p><ul>{detail.evidence.facts.attempts.map(a=><li key={a.n}>Attempt {a.n}: {a.result??'no result'}, HTTP {a.code??'none'}, {a.sent===false?'nothing sent':'data sent'}{a.ms===null?'':', '+a.ms+' ms'}</li>)}</ul>
 <p>Suggested step: {detail.suggestion}</p><p>Later attempt: {detail.verification}.</p><p>Model: <code>{detail.boundary.model}</code></p><p>Task SHA-256 <code>{detail.digest}</code></p></div>}</div>)}</section>
 {newest&&<p className="note">Payloads, addresses and names are never part of a task.</p>}</>
}
