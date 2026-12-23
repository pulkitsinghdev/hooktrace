import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {AlertTriangle,Bot,Inbox,LayoutDashboard,LogOut,Radio,RefreshCw,Send,Settings,Sunrise,Truck} from 'lucide-react'
import {causes} from '../src/platform/causes.ts'
import type {Report} from '../src/report/types.ts'
import {api,ApiError,type Account,type Config,type Destination,type EventDetail,type EventRow,type Incident,type IncidentDetail,type Job,type JobState,type Attempt,type Metrics,type Overview,type Page,type Source,type Usage} from './api.ts'
import {Agents} from './agents.tsx'
import {Composer,type Step} from './composer.tsx'
import {ask} from './confirm.ts'
import {Entry,LoginField,Password,values} from './entry.tsx'
import {Night,save} from './night.tsx'
import {isPublic,Public} from './pages.tsx'
import {advice,Attempts,EventHead,Figures,JobHead,kb,Line,Payload,State,states,when} from './parts.tsx'
import {Drawer,Footer,Mark,Sep,SiteHeader} from './site.tsx'
import {ThemeControl} from './theme.tsx'

const pages=[['overview','Overview',LayoutDashboard],['inbox','Event inbox',Inbox],['deliveries','Deliveries',Truck],['incidents','Incidents',AlertTriangle],['agents','Agent activity',Bot],['morning','The Morning After',Sunrise],['sources','Sources',Radio],['destinations','Destinations',Send],['settings','Settings',Settings]] as const
type Tab=typeof pages[number][0]
const replayable=(s:JobState)=>['dead','uncertain','delivered','cancelled'].includes(s)
const hashParts=()=>{const [name,token='']=location.hash.slice(1).split('=');return {name,token}}
const oneTime=['verify','reset','invite','forgot'],door=['sign-in','register']
const tabOf=(name:string):Tab|undefined=>pages.find(([id])=>id===name)?.[0]
// Fetches detail only after the reader asks for it, because opening a payload is recorded in the activity history.
function Lazy<T>({path,label,children}:{path:string,label:string,children:(v:T)=>ReactNode}){
 const [value,set]=useState<T>(),[note,say]=useState('')
 if(value)return children(value)
 return <div className="actions"><button type="button" onClick={()=>{say('Loading…');api<T>(path).then(v=>{set(v);say('')}).catch((e:ApiError)=>say(e.message))}}>{label}</button><span role="status">{note}</span></div>
}
function Paged<T extends {id:string}>({path,empty,children}:{path:string,empty:ReactNode,children:(v:T)=>ReactNode}){
 const [rows,set]=useState<T[]>(),[next,more]=useState<string|null>(null),[note,say]=useState('')
 const load=useCallback((before:string|null,live:()=>boolean=()=>true)=>api<Page<T>>(path+(path.includes('?')?'&':'?')+'limit=25'+(before?'&before='+encodeURIComponent(before):'')).then(p=>{
  if(!live())return
  set(old=>before?[...old??[],...p.items]:p.items);more(p.next);say('')
 }).catch((e:ApiError)=>{if(live())say(e.message)}),[path])
 useEffect(()=>{let on=true;void load(null,()=>on);return ()=>{on=false}},[load])
 return <div className="rows">{!rows&&!note&&<p role="status">Loading…</p>}{note&&<p role="alert">{note}</p>}{rows&&!rows.length&&empty}{rows?.map(children)}{next&&<button type="button" onClick={()=>void load(next)}>Load older</button>}</div>
}
function Morning({path,first=12}:{path:string,first?:number}){
 const [hours,choose]=useState(first),[state,set]=useState<{report?:Report,note:string}>({note:'Building the report…'}),[round,again]=useState(0)
 useEffect(()=>{
  let on=true
  api<Report>(path+'/report?hours='+hours).then(report=>{if(on)set({report,note:''})}).catch((e:ApiError)=>{if(on)set({note:e.message})})
  return ()=>{on=false}
 },[path,hours,round])
 return <><section className="toolbar"><div className="actions"><label>Window <select value={hours} onChange={e=>{set({note:'Building the report…'});choose(Number(e.target.value))}}>{[1,6,8,12,24,72,168].map(h=><option key={h} value={h}>{h<48?'Last '+h+(h===1?' hour':' hours'):'Last '+h/24+' days'}</option>)}</select></label>
 <button type="button" onClick={()=>{set({note:'Building the report…'});again(n=>n+1)}}>Build again</button></div><p role="status">{state.note}</p><small>Reports are built from your records each time and are not stored. Export one to keep it.</small></section>{state.report&&<Night report={state.report}/>}</>
}
type Secret={title:string,lines:[string,string][]}
type Aim={filter?:JobState|'',hours?:number,url?:string,note?:string,incident?:string}
export function Workspaces(){
 const [config,configure]=useState<Config>(),[user,setUser]=useState<Account>(),[space,setSpace]=useState(''),[data,setData]=useState<Overview>()
 const [tab,setTab]=useState<Tab>(()=>tabOf(hashParts().name)??'overview'),[busy,setBusy]=useState(false),[loading,wait]=useState(true),[notice,note]=useState(''),[secret,show]=useState<Secret>(),[version,bump]=useState(0)
 const [shown,display]=useState(()=>hashParts().name),[aim,target]=useState<Aim>({}),[ended,end]=useState(false),gen=useRef(0),title=useRef<HTMLHeadingElement>(null)
 // One-time links arrive in the fragment, which browsers never send to a server. The address bar is cleared at once.
 const [link]=useState(()=>{const {name,token}=hashParts();return oneTime.includes(name)?{kind:name as 'verify'|'reset'|'invite'|'forgot',token}:undefined}),[invite,setInvite]=useState(link?.kind==='invite'?link.token:'')
 const path='workspace/'+space,owner=data?.role==='owner',operator=owner||data?.role==='operator'
 const go=(to:Tab,next:Aim={})=>{setTab(to);target(next);show(undefined);note('');display(to);if(hashParts().name!==to)history.pushState(null,'','#'+to);scrollTo(0,0);title.current?.focus({preventScroll:true})}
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
  const moved=()=>{const {name}=hashParts();if(oneTime.includes(name)){location.reload();return}display(name);const to=tabOf(name);if(to){setTab(to);target({})}scrollTo(0,0)}
  addEventListener('hashchange',moved);addEventListener('popstate',moved)
  void reload('');return ()=>{gen.current++;removeEventListener('hashchange',moved);removeEventListener('popstate',moved)}
 },[reload,link])
 type Result={id?:string,secret?:string,endpoint?:string,challenge?:string,link?:string,emailed?:boolean,next?:string}
 async function act(route:string,body:object={},heading='Save this now. It is shown once.'){
  if(busy)return false
  setBusy(true);note('');show(undefined);gen.current++
  try{
   const r=await api<Result>(route,body)
   if(r.secret||r.link)show({title:heading,lines:[...(r.endpoint?[['Endpoint',r.endpoint] as [string,string]]:[]),...(r.secret?[['Signing secret',r.secret] as [string,string]]:[]),...(r.link?[['Invitation link, valid for three days',r.link] as [string,string]]:[])]})
   if(/logout$|account\/delete$/.test(route)){end(true);setUser(undefined);setData(undefined);setSpace('');setTab('overview');history.replaceState(null,'','#sign-in');display('sign-in');return true}
   await reload(route==='workspace'||route==='workspace/accept'?r.id!:space)
   if(route==='workspace')setTab('sources')
   if(route==='workspace/accept')setInvite('')
   note(r.next==='secret'?'Source added. Create the endpoint at the provider, then save its signing secret below.':r.link&&!r.emailed?'Invitation created. No email was sent, so share the link yourself.':'Saved.')
   return true
  }catch(e){
   note((e as ApiError).message)
   if((e as ApiError).status===401){end(true);setUser(undefined)}
   return false
  }finally{setBusy(false)}
 }
 const submit=(route:string,extra:object={})=>(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;void act(route,{...values(form),...extra})}
 if(isPublic(shown)&&!(shown===''&&(loading||user||link||ended||!config)))return <Public page={shown||'home'} contact={config?.contact??null} signedIn={!!user}/>
 if(loading)return <><SiteHeader/><main id="main" tabIndex={-1} className="plain"><section role="status" className="waking"><h1>Opening HookTrace…</h1><p>If the service was idle, this can take a minute. The <a href="#play">playground</a> works right away.</p></section></main><Footer/></>
 if(!config)return <><SiteHeader/><main id="main" tabIndex={-1} className="plain"><section><h1>HookTrace is not reachable</h1><p role="alert">{notice}</p><button type="button" onClick={()=>{wait(true);note('');void reload('')}}>Try again</button><p>The <a href="#play">playground</a> works without the service.</p></section></main><Footer/></>
 if(!user)return door.includes(shown)||!shown||link||tabOf(shown)?<Entry key={shown==='register'?'register':'sign-in'} config={config} start={shown==='register'?'register':'login'} link={link&&link.kind!=='invite'?link as {kind:'verify'|'reset'|'forgot',token:string}:undefined} invited={!!invite} entered={()=>{end(false);if(door.includes(hashParts().name)){history.replaceState(null,'','#overview');display('overview');setTab('overview')}void reload('')}}/>:<Public page={shown} contact={config.contact} signedIn={false}/>
 const action=(kind:string,id:string,label:string,body:object={},warn='')=><button type="button" key={kind+id+label} disabled={busy} className={/delete|erase|revoke/.test(kind)?'danger':undefined} onClick={()=>void ask(warn||label+'?',label).then(yes=>{if(yes)void act(path+'/'+kind,{id,...body})})}>{label}</button>
 const replay=(j:Job)=>operator&&replayable(j.state)&&action('replay',j.id,owner?'Replay':'Request replay',{acknowledge:true},['uncertain','delivered'].includes(j.state)?'The receiver may already have processed this event. Have you checked its records, and do you want to send it again?':'Send this event again?')
 const steps=(j:Job)=><div className="actions">{replay(j)}{operator&&['queued','retry','approval'].includes(j.state)&&action('cancel',j.id,'Cancel delivery')}{owner&&j.state==='approval'&&<>{action('approve',j.id,'Approve replay')}{action('reject',j.id,'Reject')}</>}</div>
 const urlOf=(id:string)=>{const d=data?.destinations.find(d=>d.id===id);return d?d.name??d.url:'a deleted destination'}
 const create=<form onSubmit={submit('workspace')}><label>New workspace<input required name="name" maxLength={60} placeholder="Payments staging"/></label><button type="submit" disabled={busy}>Create workspace</button></form>
 const eventRow=(e:EventRow)=><details key={e.id}><summary><EventHead external={e.external} kind={e.kind} created={e.created}/></summary><p>{data!.sources.find(s=>s.id===e.source)?.name??'Deleted source'} · {e.kind??'no type'} · {e.media} · {e.bytes===null?'size unknown':kb(e.bytes)} · payload {e.retained?'retained':'deleted'}</p><p><code>SHA-256 {e.digest}</code></p>
  <Lazy<EventDetail> path={path+'/events/'+e.id} label={operator&&e.retained?'View payload and deliveries':'View deliveries'}>{d=><>{d.payload&&<Payload data={d.payload.data}/>}<h3>Deliveries</h3>{!d.jobs.length&&<p>No delivery for this event.</p>}{d.jobs.map(j=><p key={j.id}><State value={j.state}/><Sep/>{urlOf(j.dest)} · {j.attempt} attempts</p>)}
  {owner&&d.retained&&data!.destinations.filter(x=>x.source===d.source&&x.verified&&!d.jobs.some(j=>j.dest===x.id)).map(x=><button type="button" key={x.id} disabled={busy} onClick={()=>void act(path+'/deliver',{event:d.id,destination:x.id})}>Send to {x.name??x.url}</button>)}</>}</Lazy>
  {owner&&e.retained&&action('erase',e.id,'Delete payload')}</details>
 const jobRow=(j:Job)=><details key={j.id}><summary><JobHead state={j.state} to={urlOf(j.dest)} created={j.created}/></summary><p>{advice[j.state]} {j.state==='retry'&&'Next attempt '+when(j.due)+'.'}</p><Lazy<Job&{attempts:Attempt[]}> path={path+'/jobs/'+j.id} label="View attempts">{d=><Attempts rows={d.attempts}/>}</Lazy>{steps(j)}</details>
 const sourceRow=(s:Source)=><div className="item" key={s.id}><h3>{s.name}<Sep/><span>{s.provider}</span><Sep/><span className={s.enabled&&!s.suspended?'state good':'state warn'}>{s.suspended?'Suspended':s.enabled?'Enabled':'No secret'}</span></h3><Line label="Endpoint" value={location.origin+'/hooks/'+s.id}/>
  {s.previousUntil&&<p>The previous secret also works until {when(s.previousUntil)}.</p>}
  {s.provider==='github'&&<p>In the repository’s webhook settings, use this endpoint and secret with content type application/json.</p>}
  {s.provider==='generic'&&<p><a href="#guide">Send a signed test event</a> with the example in the guide.</p>}
  {owner&&<>{s.provider==='stripe'&&<form onSubmit={submit(path+'/secret',{id:s.id})}><label>Signing secret from Stripe<input required type="password" name="secret" pattern="whsec_.+" autoComplete="off" placeholder="whsec_…"/></label><label className="check"><input type="checkbox" name="grace"/> Keep the old secret for 24 hours</label><button type="submit" disabled={busy}>Save secret</button></form>}
  <div className="actions">{s.provider!=='stripe'&&<>{action('rotate',s.id,'New secret, keep old for 24 hours',{grace:true})}{action('rotate',s.id,'New secret, stop old now')}</>}{action('source-edit',s.id,s.suspended?'Resume':'Suspend',{suspended:!s.suspended})}{s.enabled&&action('revoke',s.id,'Revoke secret')}{action('source-delete',s.id,'Delete source',{},'Delete this source and its destinations, and cancel waiting deliveries?')}</div></>}</div>
 const destinationRow=(d:Destination)=>{
  const host=new URL(d.url).hostname
  return <div className="item" key={d.id}><h3>{d.name??host}<Sep/><span className={d.verified?'state good':'state warn'}>{d.verified?'Verified':'Paused until verified'}</span></h3><p><code>{d.url}</code></p><p>Up to {d.tries} attempts{d.idempotent?' · receiver handles repeats':''}{d.checked?' · checked '+when(d.checked):''}</p>
  {d.method==='dns'?<><Line label="DNS TXT record name" value={'_hooktrace.'+host}/><Line label="TXT value" value={'hooktrace='+d.challenge}/></>:<><Line label="Serve this file" value={new URL(d.url).origin+'/.well-known/hooktrace.txt'}/><Line label="File content" value={'hooktrace='+d.challenge}/></>}
  {owner&&<div className="actions">{d.verified?action('pause',d.id,'Pause'):<button type="button" className="main" disabled={busy} onClick={()=>void act(path+'/verify',{id:d.id})}>Check ownership and enable</button>}{action('destination-edit',d.id,d.method==='dns'?'Prove with a file instead':'Prove with DNS instead',{method:d.method==='dns'?'https':'dns'})}{action('destination-rotate',d.id,'New signing secret')}{action('destination-delete',d.id,'Delete destination')}</div>}</div>
 }
 const incidentRow=(i:Incident)=><details key={i.id}><summary><State value={i.kind}>{i.kind==='approval'?'waiting for approval':i.kind}</State> {i.state}<Sep/><time>{when(i.opened)}</time></summary>
  <Lazy<IncidentDetail> path={path+'/incidents/'+i.id} label="Open incident">{d=><><p>{advice[d.delivery.state]}</p><Attempts rows={d.delivery.attempts}/>{steps(d.delivery)}<h3>Timeline</h3><ol className="events">{d.timeline.map((x,n)=><li key={n}><time>{when(x.at)}</time><Sep/>{x.kind}</li>)}</ol>
  <h3>Diagnosis</h3><p>Optional. A local model on your own computer picks one of {causes.length} fixed causes. It cannot act, and nothing is sent to a hosted model.</p>{d.tasks.map(x=><div key={x.id}><p>{x.state}{x.receipts?.[0]&&' · '+x.receipts[0].cause+(x.receipts[0].agrees?' · agrees with the rules':' · disagrees with the rules')}</p><div className="actions">{owner&&x.state==='proposed'&&action('task-approve',x.id,'Approve diagnosis')}{owner&&['proposed','approved'].includes(x.state)&&action('task-reject',x.id,'Reject diagnosis')}
  {operator&&x.state==='approved'&&<><button type="button" onClick={()=>void api<object>(path+'/tasks/'+x.id).then(b=>save('hooktrace-task.json','application/json',JSON.stringify(b))).catch((e:ApiError)=>note(e.message))}>Download task</button><label className="file">Upload receipt <input type="file" accept="application/json" onChange={e=>void e.target.files?.[0]?.text().then(v=>act(path+'/task-receipt',{id:x.id,receipt:JSON.parse(v)})).catch(()=>note('That file is not a receipt.'))}/></label></>}</div></div>)}
  {operator&&d.state==='open'&&<>{!d.tasks.length&&action('diagnose',d.id,'Ask for a diagnosis')}<form onSubmit={submit(path+'/resolve',{id:d.id})}><label>Resolution note<input required name="note" minLength={3} maxLength={300} defaultValue={aim.incident===d.id?aim.note:undefined}/></label><button type="submit" disabled={busy}>Mark resolved</button></form></>}{d.note&&<p>{d.note}</p>}</>}</Lazy></details>
 const open=(s:Step)=>{if('href' in s.go)location.hash=s.go.href;else go(s.go.tab as Tab,s.go)}
 const todo=data?[['Add a source',!!data.sources.length,'sources'],['Send a signed event',!!data.events.length,'sources'],['Verify a destination',data.destinations.some(d=>d.verified),'destinations'],['Deliver an event',data.jobs.some(j=>j.state==='delivered'),'inbox']] as const:[]
 const issues=data?.incidents.filter(i=>i.state==='open')??[],heading=pages.find(([id])=>id===tab)![1]
 return <div className="shell platform"><aside><a className="brand" href="#home"><Mark/>HookTrace</a><Drawer label="Workspace">{pages.map(([id,label,Icon])=><button type="button" key={id} aria-current={tab===id?'page':undefined} onClick={()=>go(id)}><Icon aria-hidden="true"/>{label}</button>)}
 <a href="#play">Synthetic playground</a><a href="#guide">Guide</a><button type="button" disabled={busy} onClick={()=>void act('workspace/logout')}><LogOut aria-hidden="true"/>Sign out · {user.login}</button></Drawer><ThemeControl/></aside>
 <div className="page"><main id="main" tabIndex={-1}><header className="top"><div><p className="where">{data?<>Real events<Sep/>{data.role}</>:'No workspace'}</p><h1 ref={title} tabIndex={-1}>{heading}</h1></div><div className="actions">
 {!!user.spaces.length&&<select aria-label="Workspace" disabled={busy} value={space} onChange={e=>{setData(undefined);show(undefined);note('');void reload(e.target.value)}}>{user.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
 <button type="button" disabled={busy} onClick={()=>{note('Refreshing…');void reload(space).then(()=>note(''))}}><RefreshCw aria-hidden="true"/>Refresh</button></div></header>
 <div role="status" className="toast">{busy?'Working…':notice}</div>{invite&&<section className="callout"><h2>You have an invitation</h2><div className="actions"><button type="button" className="main" disabled={busy} onClick={()=>void act('workspace/accept',{token:invite})}>Join workspace</button><button type="button" className="quiet" onClick={()=>setInvite('')}>Ignore</button></div></section>}
 {secret&&<section className="callout"><h2>{secret.title}</h2>{secret.lines.map(([k,v])=><Line key={k} label={k} value={v}/>)}<button type="button" className="main" onClick={()=>show(undefined)}>I saved it</button></section>}
 {!data?<section><h2>Create your first workspace</h2><p>A workspace keeps its own sources, events, destinations and members.</p>{create}</section>:<div key={space+version} className="views">
 {tab==='overview'&&<><Health path={path}/>{todo.some(([,done])=>!done)&&<section><h2>Set up this workspace</h2><ol className="todo">{todo.map(([label,done,to])=><li key={label} className={done?'done':''}><button type="button" className="link" onClick={()=>go(to)}>{label}</button><span>{done?'Done':'To do'}</span></li>)}</ol></section>}
 <section><h2>Needs attention</h2>{issues.length?<>{issues.slice(0,5).map(i=><div className="row" key={i.id}><p><State value={i.kind}>{i.kind==='approval'?'waiting for approval':i.kind}</State> since <time>{when(i.opened)}</time></p></div>)}<button type="button" onClick={()=>go('incidents')}>Review incidents</button></>:<p>No open incidents.</p>}</section>
 <Composer data={data} open={open}/>
 <section><h2>Latest events</h2>{data.events.slice(0,5).map(e=><div className="row" key={e.id}><EventHead external={e.external} kind={e.kind} created={e.created}/></div>)}{data.events.length?<button type="button" onClick={()=>go('inbox')}>Open the inbox</button>:<p>Nothing has arrived yet.</p>}</section></>}
 {tab==='inbox'&&<section><h2>Accepted events</h2><Paged<EventRow> path={path+'/events'} empty={<><p>Ready for your first signed event. Add a source, store its secret in the sender and send a request.</p><button type="button" onClick={()=>go('sources')}>Open sources</button></>}>{eventRow}</Paged></section>}
 {tab==='deliveries'&&<section><h2>Delivery history</h2><label className="inline">Show <select value={aim.filter??''} onChange={e=>target({filter:states.find(s=>s===e.target.value)??''})}><option value="">all</option>{states.map(s=><option key={s}>{s}</option>)}</select></label><Paged<Job> key={aim.filter??''} path={path+'/jobs'+(aim.filter?'?state='+aim.filter:'')} empty={<p>No deliveries here.</p>}>{jobRow}</Paged></section>}
 {tab==='incidents'&&<section><h2>Failed, uncertain and waiting</h2>{aim.note&&<p>Your note is ready in the newest open incident. Open it to check and save.</p>}<Paged<Incident> path={path+'/incidents'} empty={<p>No incidents. Failed and uncertain deliveries appear here.</p>}>{incidentRow}</Paged></section>}
 {tab==='agents'&&<Agents path={path} data={data} busy={busy} act={act}/>}
 {tab==='morning'&&<Morning path={path} first={aim.hours}/>}
 {tab==='sources'&&<><section><h2>Signed sources</h2>{!data.sources.length&&<p>No source yet.</p>}{data.sources.map(sourceRow)}</section>{owner&&<section><h2>Add a source</h2><form onSubmit={submit(path+'/source')}><label>Name<input name="name" required maxLength={60}/></label><label>Type <select name="provider"><option value="generic">Generic HMAC</option><option value="github">GitHub</option><option value="stripe">Stripe</option></select></label><button type="submit" disabled={busy}>Add source</button></form><p><a href="#guide">How to sign a request</a></p></section>}</>}
 {tab==='destinations'&&<><section><h2>Destinations</h2><p>HookTrace sends only to HTTPS hosts you prove you own. The proof is checked again before every send, so leave it in place.</p>{!data.destinations.length&&<p>No destination yet.</p>}{data.destinations.map(destinationRow)}</section>
 {owner&&<section><h2>Add a destination</h2>{data.sources.length?<form onSubmit={submit(path+'/destination')}><label>Source <select name="source">{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Name (optional)<input name="name" maxLength={60}/></label><label>HTTPS endpoint<input required name="url" type="url" pattern="https://.+" placeholder="https://api.example.com/webhooks" defaultValue={aim.url}/></label><label>Prove ownership with <select name="method"><option value="dns">DNS record</option><option value="https">File on the host</option></select></label><label>Attempts<input name="tries" type="number" min={1} max={8} defaultValue={5}/></label><label className="check"><input type="checkbox" name="idempotent"/> My receiver ignores a repeated Idempotency-Key, so uncertain sends can be retried</label><button type="submit" disabled={busy}>Add destination</button></form>:<p>Add a source first.</p>}</section>}</>}
 {tab==='settings'&&<><UsagePanel path={path}/>
 {owner&&<section><h2>Workspace settings</h2><form onSubmit={submit(path+'/settings')}><label>Name<input required name="name" maxLength={60} defaultValue={data.workspace.name}/></label><label>Keep payloads for (days)<input required type="number" name="retention" min={1} max={30} defaultValue={data.workspace.retention}/></label><label className="check"><input type="checkbox" name="alerts" defaultChecked={data.workspace.alerts}/> Email owners about new incidents</label><button type="submit" disabled={busy}>Save settings</button></form></section>}
 <section><h2>Members</h2>{data.members.map(m=><div className="row" key={m.id}><p>{m.login} · {m.role}</p>{owner&&m.role!=='owner'&&<div className="actions">{(['viewer','operator','remove'] as const).filter(r=>r!==m.role).map(r=><button type="button" key={r} disabled={busy} onClick={()=>void ask((r==='remove'?'Remove ':'Change ')+m.login+'?',r==='remove'?'Remove':'Make '+r).then(yes=>{if(yes)void act(path+'/member',{login:m.login,role:r})})}>{r==='remove'?'Remove':'Make '+r}</button>)}</div>}</div>)}
 {data.invitations.map(i=><div className="row" key={i.id}><p>{i.login} · invited as {i.role} until {when(i.expires)}</p>{action('uninvite',i.id,'Withdraw invitation')}</div>)}
 {owner&&<form onSubmit={submit(path+'/invite')}><LoginField email={config.accounts==='email'}/><label>Access <select name="role"><option>viewer</option><option>operator</option></select></label><button type="submit" disabled={busy}>Invite</button></form>}
 {!owner&&<button type="button" disabled={busy} onClick={()=>void ask('Leave this workspace?','Leave').then(yes=>{if(yes)void act(path+'/leave')})}>Leave workspace</button>}</section>
 <section><h2>Another workspace</h2>{create}</section>
 <section><h2>Workspace activity</h2>{data.history.slice(0,50).map(h=><p className="log" key={h.seq}><time>{when(h.at)}</time> · {h.actor?data.members.find(m=>m.id===h.actor)?.login??'Former member':'HookTrace'} · {h.kind}</p>)}</section>
 {owner&&<section><h2>Delete workspace</h2><p>This removes its events, payloads, deliveries and history at once. It cannot be undone.</p><form onSubmit={submit(path+'/delete')}><label>Type {data.workspace.name} to confirm<input required name="name" autoComplete="off"/></label><button type="submit" className="danger" disabled={busy}>Delete workspace</button></form></section>}</>}</div>}
 {tab==='settings'&&<><section><h2>Send feedback</h2><form onSubmit={submit('workspace/feedback')}><label>What should we know?<textarea required name="message" minLength={5} maxLength={2000} rows={4}/></label><button type="submit" disabled={busy}>Send</button></form></section>
 <section><h2>Your account</h2><p><a href="/workspace/account/export" download>Download account data</a></p><form onSubmit={submit('workspace/account/password')}><Password name="current" label="Current password"/><Password fresh label="New password"/><button type="submit" disabled={busy}>Change password</button></form>
 <h3>Delete account</h3><p>This also deletes every workspace you own. It cannot be undone.</p><form onSubmit={e=>{e.preventDefault();const body=values(e.currentTarget);void ask('Delete your account and every workspace you own?','Delete account').then(yes=>{if(yes)void act('workspace/account/delete',body)})}}><Password/><button type="submit" className="danger" disabled={busy}>Delete account</button></form></section></>}</main><Footer compact/></div></div>
}
function Health({path}:{path:string}){
 const [m,set]=useState<Metrics>()
 useEffect(()=>{let on=true;api<Metrics>(path+'/metrics').then(v=>{if(on)set(v)}).catch(()=>{});return ()=>{on=false}},[path])
 return m?<Figures items={[['Events, 24 h',m.events],['Delivered',m.delivered],['Attempts',m.attempts],['Waiting in queue',m.queue.waiting],['Open incidents',m.openIncidents],['Median response',m.p50Ms===null?'none yet':Math.round(m.p50Ms)+' ms']]}/>:null
}
function UsagePanel({path}:{path:string}){
 const [u,set]=useState<Usage>()
 useEffect(()=>{let on=true;api<Usage>(path+'/usage').then(v=>{if(on)set(v)}).catch(()=>{});return ()=>{on=false}},[path])
 return <section><h2>Usage today</h2>{u?<><p>{u.today.events} of {u.limits.eventsPerDay} events · {kb(u.today.bytes)} of {kb(u.limits.bytesPerDay)} · {u.today.sends} sends</p><p>{u.retained.n} payloads stored, {kb(u.retained.bytes)}</p><p>At a limit, new events are refused until the next day (UTC). Nothing is charged.</p></>:<p>Loading…</p>}</section>
}
