import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {Webhook,Inbox,Radio,Send,AlertTriangle,Sunrise,Settings} from 'lucide-react'
import {causes} from '../src/platform/causes.ts'
import type {Report} from '../src/report/types.ts'
import {api,ApiError,type Account,type Config,type Destination,type EventDetail,type EventRow,type Incident,type IncidentDetail,type Job,type Attempt,type Metrics,type Overview,type Page,type Source,type Usage} from './api.ts'
import {Entry,LoginField,Password,values} from './entry.tsx'
import {Night,save,when} from './night.tsx'
import {Footer,links,Public,type PublicPage} from './pages.tsx'

const pages=[['Event inbox',Inbox],['Sources',Radio],['Destinations',Send],['Incidents',AlertTriangle],['The Morning After',Sunrise],['Settings',Settings]] as const
const advice:Record<Job['state'],string>={queued:'Waiting to be sent.',sending:'A send is in progress.',retry:'Waiting for the next automatic attempt.',delivered:'The receiver confirmed it.',cancelled:'Cancelled by a person.',
 dead:'Delivery stopped. Check the response, fix the receiver, then replay.',uncertain:'The receiver may have processed this. Check its records before you send it again.',approval:'An owner needs to approve this replay.'}
const states=Object.keys(advice) as Job['state'][]
const replayable=(s:Job['state'])=>['dead','uncertain','delivered','cancelled'].includes(s)
const kb=(n:number)=>n<1024?n+' B':n<1048576?Math.round(n/1024)+' KB':(n/1048576).toFixed(1)+' MB'
const hashParts=()=>{const [name,token='']=location.hash.slice(1).split('=');return {name,token}}
const oneTime=['verify','reset','invite','forgot']
const publicPage=()=>links.find(([id])=>id===hashParts().name)?.[0]
function Copy({text}:{text:string}){
 const [done,set]=useState(false)
 return <button type="button" onClick={()=>void navigator.clipboard?.writeText(text).then(()=>set(true),()=>set(false))}>{done?'Copied':'Copy'}</button>
}
const Line=({label,value}:{label:string,value:string})=><div><small>{label}</small><div className="actions"><code>{value}</code><Copy text={value}/></div></div>
// Fetches detail only after the reader asks for it, because opening a payload is recorded in the activity history.
function Lazy<T>({path,label,children}:{path:string,label:string,children:(v:T)=>ReactNode}){
 const [value,set]=useState<T>(),[note,say]=useState('')
 if(value)return children(value)
 return <><button type="button" onClick={()=>{say('Loading…');api<T>(path).then(v=>{set(v);say('')}).catch((e:ApiError)=>say(e.message))}}>{label}</button><span role="status">{note}</span></>
}
function Paged<T extends {id:string}>({path,empty,children}:{path:string,empty:ReactNode,children:(v:T)=>ReactNode}){
 const [rows,set]=useState<T[]>(),[next,more]=useState<string|null>(null),[note,say]=useState('')
 const load=useCallback((before:string|null,live:()=>boolean=()=>true)=>api<Page<T>>(path+(path.includes('?')?'&':'?')+'limit=25'+(before?'&before='+encodeURIComponent(before):'')).then(p=>{
  if(!live())return
  set(old=>before?[...old??[],...p.items]:p.items);more(p.next);say('')
 }).catch((e:ApiError)=>{if(live())say(e.message)}),[path])
 useEffect(()=>{let on=true;void load(null,()=>on);return ()=>{on=false}},[load])
 return <>{!rows&&!note&&<p role="status">Loading…</p>}{note&&<p role="alert">{note}</p>}{rows&&!rows.length&&empty}{rows?.map(children)}{next&&<button type="button" onClick={()=>void load(next)}>Load older</button>}</>
}
const Attempts=({rows}:{rows:Attempt[]})=>rows.length?<div className="scroll"><table><thead><tr><th>Attempt</th><th>Started</th><th>Result</th><th>HTTP</th><th>Time</th></tr></thead><tbody>{rows.map(a=><tr key={a.n}><td>{a.n}</td><td>{when(a.started)}</td><td>{a.result??'in progress'}{a.sent===false?', nothing sent':''}{a.error?' ('+a.error+')':''}</td><td>{a.code??'none'}</td><td>{a.ms===null?'unknown':a.ms+' ms'}</td></tr>)}</tbody></table></div>:<p>No attempt yet.</p>
function Morning({path}:{path:string}){
 const [hours,choose]=useState(12),[state,set]=useState<{report?:Report,note:string}>({note:'Building the report…'}),[round,again]=useState(0)
 useEffect(()=>{
  let on=true
  api<Report>(path+'/report?hours='+hours).then(report=>{if(on)set({report,note:''})}).catch((e:ApiError)=>{if(on)set({note:e.message})})
  return ()=>{on=false}
 },[path,hours,round])
 return <><section><div className="actions"><label>Window <select value={hours} onChange={e=>{set({note:'Building the report…'});choose(Number(e.target.value))}}>{[1,6,8,12,24,72,168].map(h=><option key={h} value={h}>{h<48?'Last '+h+(h===1?' hour':' hours'):'Last '+h/24+' days'}</option>)}</select></label>
 <button type="button" onClick={()=>{set({note:'Building the report…'});again(n=>n+1)}}>Build again</button></div><div role="status">{state.note}</div></section>{state.report&&<Night report={state.report}/>}</>
}
type Secret={title:string,lines:[string,string][]}
export function Workspaces(){
 const [config,configure]=useState<Config>(),[user,setUser]=useState<Account>(),[space,setSpace]=useState(''),[data,setData]=useState<Overview>()
 const [tab,go]=useState(0),[busy,setBusy]=useState(false),[loading,wait]=useState(true),[notice,note]=useState(''),[secret,show]=useState<Secret>(),[version,bump]=useState(0)
 const [shown,display]=useState<PublicPage|undefined>(publicPage),[filter,setFilter]=useState(''),gen=useRef(0)
 // One-time links arrive in the fragment, which browsers never send to a server. The address bar is cleared at once.
 const [link]=useState(()=>{const {name,token}=hashParts();return oneTime.includes(name)?{kind:name as 'verify'|'reset'|'invite'|'forgot',token}:undefined}),[invite,setInvite]=useState(link?.kind==='invite'?link.token:'')
 const path='workspace/'+space,owner=data?.role==='owner',operator=owner||data?.role==='operator'
 const reload=useCallback(async(selected:string)=>{
  const id=++gen.current
  try{
   const settings=await api<Config>('config'),account=await api<Account>('workspace').catch((e:ApiError)=>{if(e.status===401)return undefined;throw e})
   const current=account?.spaces.find(s=>s.id===selected)?.id??account?.spaces[0]?.id??'',value=current?await api<Overview>('workspace/'+current):undefined
   if(id!==gen.current)return
   configure(settings);setUser(account);setSpace(current);setData(value);bump(n=>n+1)
  }catch(e){if(id===gen.current)note((e as ApiError).message)}
  finally{if(id===gen.current)wait(false)}
 },[])
 useEffect(()=>{
  if(link)history.replaceState(null,'',location.pathname)
  // A one-time link opened in this same tab changes only the fragment, so the page starts again to read it.
  const moved=()=>{if(oneTime.includes(hashParts().name))location.reload();else{display(publicPage());scrollTo(0,0)}}
  addEventListener('hashchange',moved)
  void reload('');return ()=>{gen.current++;removeEventListener('hashchange',moved)}
 },[reload,link])
 type Result={id?:string,secret?:string,endpoint?:string,challenge?:string,link?:string,emailed?:boolean,next?:string}
 async function act(route:string,body:object={},title='Save this now. It is shown once.'){
  if(busy)return
  setBusy(true);note('');show(undefined);gen.current++
  try{
   const r=await api<Result>(route,body)
   if(r.secret||r.link)show({title,lines:[...(r.endpoint?[['Endpoint',r.endpoint] as [string,string]]:[]),...(r.secret?[['Signing secret',r.secret] as [string,string]]:[]),...(r.link?[['Invitation link, valid for three days',r.link] as [string,string]]:[])]})
   if(/logout$|account\/delete$/.test(route)){setUser(undefined);setData(undefined);setSpace('');go(0);return}
   await reload(route==='workspace'||route==='workspace/accept'?r.id!:space)
   if(route==='workspace')go(1)
   if(route==='workspace/accept')setInvite('')
   note(r.next==='secret'?'Source added. Create the endpoint at the provider, then save its signing secret below.':r.link&&!r.emailed?'Invitation created. No email was sent, so share the link yourself.':'Saved.')
  }catch(e){
   note((e as ApiError).message)
   if((e as ApiError).status===401)setUser(undefined)
  }finally{setBusy(false)}
 }
 const submit=(route:string,extra:object={})=>(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;void act(route,{...values(form),...extra})}
 if(shown)return <Public page={shown} contact={config?.contact??null}/>
 if(loading)return <main role="status">Opening HookTrace… If the service was idle, this can take a minute.</main>
 if(!config)return <main><section><h1>HookTrace is not reachable</h1><p role="alert">{notice}</p><button type="button" onClick={()=>{wait(true);note('');void reload('')}}>Try again</button><p>The <a href="#play">playground</a> works without the service.</p></section><Footer/></main>
 if(!user)return <Entry config={config} link={link&&link.kind!=='invite'?link as {kind:'verify'|'reset'|'forgot',token:string}:undefined} invited={!!invite} entered={()=>void reload('')}/>
 const action=(kind:string,id:string,label:string,body:object={},warn='')=><button type="button" key={kind+id+label} disabled={busy} onClick={()=>{if(confirm(warn||label+'?'))void act(path+'/'+kind,{id,...body})}}>{label}</button>
 const replay=(j:Job)=>operator&&replayable(j.state)&&action('replay',j.id,owner?'Replay':'Request replay',{acknowledge:true},['uncertain','delivered'].includes(j.state)?'The receiver may already have processed this event. Have you checked its records, and do you want to send it again?':'Send this event again?')
 const steps=(j:Job)=><div className="actions">{replay(j)}{operator&&['queued','retry','approval'].includes(j.state)&&action('cancel',j.id,'Cancel delivery')}{owner&&j.state==='approval'&&<>{action('approve',j.id,'Approve replay')}{action('reject',j.id,'Reject')}</>}</div>
 const urlOf=(id:string)=>{const d=data?.destinations.find(d=>d.id===id);return d?d.name??d.url:'a deleted destination'}
 const create=<form onSubmit={submit('workspace')}><label>New workspace<input required name="name" maxLength={60} placeholder="Payments staging"/></label><button type="submit" disabled={busy}>Create workspace</button></form>
 const eventRow=(e:EventRow)=><details key={e.id}><summary>{e.external} · {when(e.created)}</summary><p>{data!.sources.find(s=>s.id===e.source)?.name??'Deleted source'} · {e.kind??'no type'} · {e.media} · {e.bytes===null?'size unknown':kb(e.bytes)} · payload {e.retained?'retained':'deleted'}</p><code>SHA-256 {e.digest}</code>
  <Lazy<EventDetail> path={path+'/events/'+e.id} label={operator&&e.retained?'View payload and deliveries':'View deliveries'}>{d=><>{d.payload&&<pre className="scroll"><code>{d.payload.data}</code></pre>}{!d.jobs.length&&<p>No delivery for this event.</p>}{d.jobs.map(j=><p key={j.id}>{j.state} · {urlOf(j.dest)} · {j.attempt} attempts</p>)}
  {owner&&d.retained&&data!.destinations.filter(x=>x.source===d.source&&x.verified&&!d.jobs.some(j=>j.dest===x.id)).map(x=><button type="button" key={x.id} disabled={busy} onClick={()=>void act(path+'/deliver',{event:d.id,destination:x.id})}>Send to {x.name??x.url}</button>)}</>}</Lazy>
  {owner&&e.retained&&action('erase',e.id,'Delete payload')}</details>
 const jobRow=(j:Job)=><details key={j.id}><summary><b>{j.state}</b> {urlOf(j.dest)} · {when(j.created)}</summary><p>{advice[j.state]} {j.state==='retry'&&'Next attempt '+when(j.due)+'.'}</p><Lazy<Job&{attempts:Attempt[]}> path={path+'/jobs/'+j.id} label="View attempts">{d=><Attempts rows={d.attempts}/>}</Lazy>{steps(j)}</details>
 const sourceRow=(s:Source)=><div key={s.id}><h3>{s.name} · {s.provider} · {s.suspended?'Suspended':s.enabled?'Enabled':'No secret'}</h3><Line label="Endpoint" value={location.origin+'/hooks/'+s.id}/>
  {s.previousUntil&&<p>The previous secret also works until {when(s.previousUntil)}.</p>}
  {s.provider==='github'&&<p>In the repository’s webhook settings, use this endpoint and secret with content type application/json.</p>}
  {owner&&<>{s.provider==='stripe'&&<form onSubmit={submit(path+'/secret',{id:s.id})}><label>Signing secret from Stripe<input required type="password" name="secret" pattern="whsec_.+" autoComplete="off" placeholder="whsec_…"/></label><label><input type="checkbox" name="grace"/> Keep the old secret for 24 hours</label><button type="submit" disabled={busy}>Save secret</button></form>}
  <div className="actions">{s.provider!=='stripe'&&<>{action('rotate',s.id,'New secret, keep old for 24 hours',{grace:true})}{action('rotate',s.id,'New secret, stop old now')}</>}{s.enabled&&action('revoke',s.id,'Revoke secret')}{action('source-edit',s.id,s.suspended?'Resume':'Suspend',{suspended:!s.suspended})}{action('source-delete',s.id,'Delete source',{},'Delete this source and its destinations, and cancel waiting deliveries?')}</div></>}</div>
 const destinationRow=(d:Destination)=>{
  const host=new URL(d.url).hostname
  return <div key={d.id}><h3>{d.name??host} · {d.verified?'Verified':'Paused until verified'}</h3><p>{d.url} · up to {d.tries} attempts{d.idempotent?' · receiver handles repeats':''}{d.checked?' · checked '+when(d.checked):''}</p>
  {d.method==='dns'?<><Line label="DNS TXT record name" value={'_hooktrace.'+host}/><Line label="TXT value" value={'hooktrace='+d.challenge}/></>:<><Line label="Serve this file" value={new URL(d.url).origin+'/.well-known/hooktrace.txt'}/><Line label="File content" value={'hooktrace='+d.challenge}/></>}
  {owner&&<div className="actions">{d.verified?action('pause',d.id,'Pause'):<button type="button" disabled={busy} onClick={()=>void act(path+'/verify',{id:d.id})}>Check ownership and enable</button>}{action('destination-edit',d.id,d.method==='dns'?'Prove with a file instead':'Prove with DNS instead',{method:d.method==='dns'?'https':'dns'})}{action('destination-rotate',d.id,'New signing secret')}{action('destination-delete',d.id,'Delete destination')}</div>}</div>
 }
 const incidentRow=(i:Incident)=><details key={i.id}><summary><b>{i.kind==='approval'?'waiting for approval':i.kind}</b> {i.state} · {when(i.opened)}</summary>
  <Lazy<IncidentDetail> path={path+'/incidents/'+i.id} label="Open incident">{d=><><p>{advice[d.delivery.state]}</p><Attempts rows={d.delivery.attempts}/>{steps(d.delivery)}<h3>Timeline</h3><ol>{d.timeline.map((x,n)=><li key={n}>{when(x.at)} · {x.kind}</li>)}</ol>
  <h3>Diagnosis</h3><p>Optional. A local model on your own computer picks one of {causes.length} fixed causes. It cannot act, and nothing is sent to a hosted model.</p>{d.tasks.map(x=><div key={x.id}><p>{x.state}{x.receipts?.[0]&&' · '+x.receipts[0].cause+(x.receipts[0].agrees?' · agrees with the rules':' · disagrees with the rules')}</p><div className="actions">{owner&&x.state==='proposed'&&action('task-approve',x.id,'Approve diagnosis')}{owner&&['proposed','approved'].includes(x.state)&&action('task-reject',x.id,'Reject diagnosis')}
  {operator&&x.state==='approved'&&<><button type="button" onClick={()=>void api<object>(path+'/tasks/'+x.id).then(b=>save('hooktrace-task.json','application/json',JSON.stringify(b))).catch((e:ApiError)=>note(e.message))}>Download task</button><label>Upload receipt <input type="file" accept="application/json" onChange={e=>void e.target.files?.[0]?.text().then(v=>act(path+'/task-receipt',{id:x.id,receipt:JSON.parse(v)})).catch(()=>note('That file is not a receipt.'))}/></label></>}</div></div>)}
  {operator&&d.state==='open'&&<>{!d.tasks.length&&action('diagnose',d.id,'Ask for a diagnosis')}<form onSubmit={submit(path+'/resolve',{id:d.id})}><label>Resolution note<input required name="note" minLength={3} maxLength={300}/></label><button type="submit" disabled={busy}>Mark resolved</button></form></>}{d.note&&<p>{d.note}</p>}</>}</Lazy></details>
 return <div className="shell platform"><aside><div className="brand"><Webhook/>HookTrace</div><nav aria-label="Workspace">{pages.map(([title,Icon],i)=><button type="button" key={title} aria-current={tab===i?'page':undefined} onClick={()=>{go(i);show(undefined);note('')}}><Icon size={17}/>{title}</button>)}</nav><a href="#play">Synthetic playground</a>
 <button type="button" disabled={busy} onClick={()=>void act('workspace/logout')}>Sign out · {user.login}</button></aside>
 <main><header><div><small>REAL EVENTS / {data?.role??'NO WORKSPACE'}</small><h1>{pages[tab][0]}</h1></div><div className="actions">
 {!!user.spaces.length&&<select aria-label="Workspace" disabled={busy} value={space} onChange={e=>{setData(undefined);show(undefined);note('');void reload(e.target.value)}}>{user.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
 <button type="button" disabled={busy} onClick={()=>{note('Refreshing…');void reload(space).then(()=>note(''))}}>Refresh</button></div></header>
 <div role="status">{busy?'Working…':notice}</div>{invite&&<section><h2>You have an invitation</h2><button type="button" disabled={busy} onClick={()=>void act('workspace/accept',{token:invite})}>Join workspace</button><button type="button" onClick={()=>setInvite('')}>Ignore</button></section>}
 {secret&&<section><h2>{secret.title}</h2>{secret.lines.map(([k,v])=><Line key={k} label={k} value={v}/>)}<button type="button" onClick={()=>show(undefined)}>I saved it</button></section>}
 {!data?<section><h2>Create your first workspace</h2>{create}</section>:<div key={space+version} style={{display:'contents'}}>
 {tab===0&&<><Health path={path}/><section><h2>Accepted events</h2><Paged<EventRow> path={path+'/events'} empty={<><p>Ready for your first signed event. Add a source, store its secret in the sender and send a request.</p><button type="button" onClick={()=>go(1)}>Open sources</button></>}>{eventRow}</Paged></section></>}
 {tab===1&&<><section><h2>Signed sources</h2>{!data.sources.length&&<p>No source yet.</p>}{data.sources.map(sourceRow)}</section>{owner&&<section><h2>Add a source</h2><form onSubmit={submit(path+'/source')}><label>Name<input name="name" required maxLength={60}/></label><label>Type <select name="provider"><option value="generic">Generic HMAC</option><option value="github">GitHub</option><option value="stripe">Stripe</option></select></label><button type="submit" disabled={busy}>Add source</button></form><p><a href="#docs">How to sign a request</a></p></section>}</>}
 {tab===2&&<><section><h2>Destinations</h2><p>HookTrace sends only to HTTPS hosts you prove you own. The proof is checked again before every send, so leave it in place.</p>{!data.destinations.length&&<p>No destination yet.</p>}{data.destinations.map(destinationRow)}</section>
 {owner&&<section><h2>Add a destination</h2>{data.sources.length?<form onSubmit={submit(path+'/destination')}><label>Source <select name="source">{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Name (optional)<input name="name" maxLength={60}/></label><label>HTTPS endpoint<input required name="url" type="url" pattern="https://.+" placeholder="https://api.example.com/webhooks"/></label><label>Prove ownership with <select name="method"><option value="dns">DNS record</option><option value="https">File on the host</option></select></label><label>Attempts<input name="tries" type="number" min={1} max={8} defaultValue={5}/></label><label><input type="checkbox" name="idempotent"/> My receiver ignores a repeated Idempotency-Key, so uncertain sends can be retried</label><button type="submit" disabled={busy}>Add destination</button></form>:<p>Add a source first.</p>}</section>}</>}
 {tab===3&&<><section><h2>Incidents</h2><Paged<Incident> path={path+'/incidents'} empty={<p>No incidents. Failed and uncertain deliveries appear here.</p>}>{incidentRow}</Paged></section>
 <section><h2>Deliveries</h2><label>Show <select value={filter} onChange={e=>setFilter(states.find(s=>s===e.target.value)??'')}><option value="">all</option>{states.map(s=><option key={s}>{s}</option>)}</select></label><Paged<Job> key={filter} path={path+'/jobs'+(filter?'?state='+filter:'')} empty={<p>No deliveries here.</p>}>{jobRow}</Paged></section></>}
 {tab===4&&<Morning path={path}/>}
 {tab===5&&<><UsagePanel path={path}/>
 {owner&&<section><h2>Workspace settings</h2><form onSubmit={submit(path+'/settings')}><label>Name<input required name="name" maxLength={60} defaultValue={data.workspace.name}/></label><label>Keep payloads for (days)<input required type="number" name="retention" min={1} max={30} defaultValue={data.workspace.retention}/></label><label><input type="checkbox" name="alerts" defaultChecked={data.workspace.alerts}/> Email owners about new incidents</label><button type="submit" disabled={busy}>Save settings</button></form></section>}
 <section><h2>Members</h2>{data.members.map(m=><div key={m.id}><p>{m.login} · {m.role}</p>{owner&&m.role!=='owner'&&<div className="actions">{(['viewer','operator','remove'] as const).filter(r=>r!==m.role).map(r=><button type="button" key={r} disabled={busy} onClick={()=>{if(confirm((r==='remove'?'Remove ':'Change ')+m.login+'?'))void act(path+'/member',{login:m.login,role:r})}}>{r==='remove'?'Remove':'Make '+r}</button>)}</div>}</div>)}
 {data.invitations.map(i=><div key={i.id}><p>{i.login} · invited as {i.role} until {when(i.expires)}</p>{action('uninvite',i.id,'Withdraw invitation')}</div>)}
 {owner&&<form onSubmit={submit(path+'/invite')}><LoginField email={config.accounts==='email'}/><label>Access <select name="role"><option>viewer</option><option>operator</option></select></label><button type="submit" disabled={busy}>Invite</button></form>}
 {!owner&&<button type="button" disabled={busy} onClick={()=>{if(confirm('Leave this workspace?'))void act(path+'/leave')}}>Leave workspace</button>}</section>
 <section>{create}</section>
 <section><h2>Workspace activity</h2>{data.history.slice(0,50).map(h=><p key={h.seq}>{when(h.at)} · {h.actor?data.members.find(m=>m.id===h.actor)?.login??'Former member':'HookTrace'} · {h.kind}</p>)}</section>
 {owner&&<section><h2>Delete workspace</h2><p>This removes its events, payloads, deliveries and history at once. It cannot be undone.</p><form onSubmit={submit(path+'/delete')}><label>Type {data.workspace.name} to confirm<input required name="name" autoComplete="off"/></label><button type="submit" disabled={busy}>Delete workspace</button></form></section>}</>}</div>}
 {tab===5&&<><section><h2>Send feedback</h2><form onSubmit={submit('workspace/feedback')}><label>What should we know?<textarea required name="message" minLength={5} maxLength={2000} rows={4} style={{display:'block',width:'100%',background:'var(--bg)',border:'1px solid var(--edge)',padding:8}}/></label><button type="submit" disabled={busy}>Send</button></form></section>
 <section><h2>Your account</h2><p><a href="/workspace/account/export" download>Download account data</a></p><form onSubmit={submit('workspace/account/password')}><Password name="current" label="Current password"/><Password fresh label="New password"/><button type="submit" disabled={busy}>Change password</button></form>
 <h3>Delete account</h3><p>This also deletes every workspace you own. It cannot be undone.</p><form onSubmit={e=>{if(confirm('Delete your account and every workspace you own?'))submit('workspace/account/delete')(e);else e.preventDefault()}}><Password/><button type="submit" disabled={busy}>Delete account</button></form></section></>}
 <Footer/></main></div>
}
function Health({path}:{path:string}){
 const [m,set]=useState<Metrics>()
 useEffect(()=>{let on=true;api<Metrics>(path+'/metrics').then(v=>{if(on)set(v)}).catch(()=>{});return ()=>{on=false}},[path])
 return m?<dl className="report-metrics">{([['Events, 24 h',m.events],['Delivered',m.delivered],['Attempts',m.attempts],['Waiting in queue',m.queue.waiting],['Open incidents',m.openIncidents],['Median response',m.p50Ms===null?'none yet':Math.round(m.p50Ms)+' ms']] as const).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>:null
}
function UsagePanel({path}:{path:string}){
 const [u,set]=useState<Usage>()
 useEffect(()=>{let on=true;api<Usage>(path+'/usage').then(v=>{if(on)set(v)}).catch(()=>{});return ()=>{on=false}},[path])
 return <section><h2>Usage today</h2>{u?<><p>{u.today.events} of {u.limits.eventsPerDay} events · {kb(u.today.bytes)} of {kb(u.limits.bytesPerDay)} · {u.today.sends} sends</p><p>{u.retained.n} payloads stored, {kb(u.retained.bytes)}</p><p>At a limit, new events are refused until the next day (UTC). Nothing is charged.</p></>:<p>Loading…</p>}</section>
}
