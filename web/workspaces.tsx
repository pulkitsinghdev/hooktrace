import {useState,useEffect,useRef,type FormEvent} from 'react'
import {Webhook,Inbox,Radio,Send,AlertTriangle,Sunrise,Settings} from 'lucide-react'
import {Edition,type Story} from './edition.tsx'
import {loginPattern} from '../src/platform/login.ts'
type Space={name:string,id:string}
type Account={login:string,spaces:Space[]}
type Data={
 role:string,members:{login:string,role:string}[],sources:(Space&{enabled:boolean})[],
 events:{id:string,external:string,digest:string,source:string,created:string,retained:boolean}[],
 destinations:{id:string,url:string,challenge:string,source:string,verified:boolean,tries:number}[],
 jobs:{id:string,dest:string,event:string,state:string,due:string,attempt:number}[],
 attempts:{job:string,n:number,code:number|null,result:string,started:string,ms:number|null}[],
 history:{seq:number,kind:string,ref:string,at:string}[]
}
const pages=[['Event inbox',Inbox],['Sources',Radio],['Destinations',Send],['Incidents',AlertTriangle],['The Morning After',Sunrise],['Settings',Settings]] as const
const unresolved=(j:Data['jobs'][number])=>['uncertain','dead','approval'].includes(j.state)
const next:Record<string,string>={uncertain:'Reconcile the remote effect before replay.',dead:'Check the response code and destination before redrive.',approval:'An independent owner must review this request.'}
export function incidentStory(d:Data):Story{
 const issues=d.jobs.filter(unresolved),delivered=d.jobs.filter(j=>j.state==='delivered')
 const recovered=delivered.filter(j=>j.attempt>1)
 const summary=d.events.length+(d.events.length===1?' recent event · ':' recent events · ')+delivered.length+' deliveries confirmed · '+issues.length+' need attention · '+recovered.length+' delivered on a later attempt.'
 const stamps=d.history.map(e=>Date.parse(e.at))
 const span=stamps.length>1?Math.round((stamps[0]-stamps.at(-1)!)/1000)+' s':'unknown'
 return {scope:'Workspace · recent activity',summary,
 timing:'Audit span '+span+' · Recorded request time '+d.attempts.reduce((n,a)=>n+(a.ms??0),0)+' ms summed across attempts. Idle time unknown. No scheduled agent time attributed.',
 actions:issues.map(j=>j.id+' · '+next[j.state]),replay:d.history.filter(e=>/replay|interrupted|approve|retry|uncertain|reject/.test(e.kind)).reverse().map(e=>e.at+' · '+e.kind+' · '+e.ref),
 entries:[...d.events.map(e=>({label:'Accepted event · '+e.id,proof:e.created+' · stored body digest '+e.digest,trust:'Derived' as const})),
 ...d.jobs.map(j=>({label:j.state+' · '+j.id,proof:'Event '+j.event+' · Destination '+j.dest+' · Attempts '+j.attempt,trust:j.state==='uncertain'?'Uncertain' as const:'Derived' as const})),
 ...d.attempts.map(a=>({label:'Attempt '+a.n+' · '+(a.result??'No outcome'),proof:a.started+' · '+a.job+' · HTTP '+(a.code??'unknown')+' · '+(a.ms??'unknown')+' ms',trust:a.code?'Derived' as const:'Unverified' as const}))],
 panels:[d.events.length?'Incoming. The inbox has receipts.':'',issues.length?'Delivery drama. A human check is due.':'',recovered.length?'Second act. A later attempt delivered.':'',delivered.length?'Acknowledged. The receiver answered with success.':''].filter(Boolean)}
}
async function api(path:string,body?:object){
 const r=await fetch('/'+path,{cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-HookTrace':'workspace'},
  method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})
 const doc=await r.json()
 if(!r.ok)throw Error(doc.error)
 return doc
}
export function LoginField(){
 return <label>Username<input required name="login" autoComplete="username" pattern={loginPattern} placeholder="3–48 letters, digits or . _ -"/></label>
}
export function Workspaces(){
 const [user,setUser]=useState<Account>(),[space,setSpace]=useState(''),[data,setData]=useState<Data>()
 const [page,go]=useState(0),[busy,setBusy]=useState(false),[loading,wait]=useState(true),[register,signup]=useState(false)
 const [notice,note]=useState(''),[secret,show]=useState(''),gen=useRef(0)
 const owner=data?.role==='owner',path='workspace/'+space
 async function reload(selected:string){
  const id=++gen.current
  try{
   const account:Account=await api('workspace')
   const current=account.spaces.find(s=>s.id===selected)?.id??account.spaces[0]?.id??''
   const value=current?await api('workspace/'+current):undefined
   if(id===gen.current){setUser(account);setSpace(current);setData(value)}
  }catch(e){
   if(id===gen.current){
    setData(undefined);show('')
    if((e as Error).message==='Sign in required')setUser(undefined)
    else note('Could not load workspace. Refresh to try again.')
   }
  }finally{if(id===gen.current)wait(false)}
 }
 useEffect(()=>{void reload('');return ()=>{gen.current++}},[])
 async function act(route:string,body:object={}){
  if(busy)return
  setBusy(true);note('');show('');gen.current++
  try{
   const result=await api(route,body)
   if(result.secret)show(result.secret)
   if(route==='workspace/logout'){signup(false);setUser(undefined);setData(undefined);setSpace('');go(0);return}
   await reload(route==='workspace'?result.id:space)
   if(route==='workspace')go(1)
   note('Saved.')
  }catch(e){note((e as Error).message)}finally{setBusy(false)}
 }
 const submit=(route:string)=>(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();void act(route,Object.fromEntries(new FormData(e.currentTarget)))
 }
 const create=<form onSubmit={submit('workspace')}><label>New workspace<input required name="name" maxLength={60} placeholder="Payments staging"/></label><button disabled={busy}>Create workspace</button></form>
 const brand=<div className="brand"><Webhook/>HookTrace</div>
 const feedback=(busy||notice)?<div role="status">{busy?'Saving…':notice}</div>:null
 const play=<a href="http://127.0.0.1:4173/">Explore the synthetic playground ↗</a>
 if(loading)return <main role="status">Opening HookTrace…</main>
 if(!user)return <main className="welcome">{brand}<div><small>WEBHOOK RELIABILITY / LOCAL EDITION</small>
 <h1>Follow every delivery.<br/>Understand every retry.</h1><p>Connect a signed source, inspect receipts and take the next action with evidence.</p>{play}</div>
 <section><h2>{register?'Create a local account':'Welcome back'}</h2><form onSubmit={submit('account/'+(register?'register':'login'))}>
 <LoginField/>
 <label>Password<input type="password" required minLength={12} name="password" autoComplete={register?'new-password':'current-password'} placeholder="12 characters minimum"/></label>
 <button disabled={busy}>{register?'Register':'Sign in'}</button></form>{feedback}
 <button disabled={busy} onClick={()=>{signup(!register);note('')}}>{register?'Already registered? Sign in':'Create an account'}</button></section></main>
 const action=(kind:string,id:string,label:string)=> <button disabled={busy} onClick={()=>{
  if(confirm(label+' for '+id+'?'))void act(path+'/'+kind,{id})
 }}>{label}</button>
 return <div className="shell platform"><aside>{brand}<nav>{pages.map(([title,Icon],i)=><button key={title} aria-current={page===i?'page':undefined} onClick={()=>{go(i);show('');note('')}}><Icon size={17}/>{title}</button>)}</nav>{play}
 <button disabled={busy} onClick={()=>act('workspace/logout')}>Sign out · {user.login}</button></aside>
 <main><header><div><small>REAL EVENTS / {data?.role??'LOCAL'}</small><h1>{pages[page][0]}</h1></div><div className="actions">
 {!!user.spaces.length&&<select aria-label="Workspace" disabled={busy} value={space} onChange={e=>{setData(undefined);show('');note('');void reload(e.target.value)}}>{user.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
 <button disabled={busy} onClick={()=>{note('Refreshing…');void reload(space).then(()=>note(''))}}>Refresh</button></div></header>
 {feedback}{secret&&<section><h2>Save this signing secret now</h2><code>{secret}</code><button onClick={()=>show('')}>Dismiss permanently</button></section>}
 {!data?<section>{create}</section>:<>
 {page===0&&<><section><h2>Latest 100 accepted events</h2>
 {!data.events.length&&<><p>Ready for your first signed event. Add a source, store its key and send a request.</p><button onClick={()=>go(1)}>Open sources</button></>}
 {data.events.map(e=><details key={e.id}><summary>{e.external} · {e.created}</summary><p>Event {e.id} · {data.sources.find(s=>s.id===e.source)?.name}</p><code>SHA-256 {e.digest}</code>
 {!data.jobs.some(j=>j.event===e.id)&&<p>No delivery in this view.</p>}
 {data.jobs.filter(j=>j.event===e.id).map(j=><p key={j.id}>{j.state} · {j.attempt} attempts · {j.id}</p>)}
 {owner&&e.retained&&action('erase',e.id,'Delete retained body')}</details>)}</section>
 <section><h2>Delivery history</h2>{!data.attempts.length&&<p>No send attempts recorded.</p>}{data.attempts.map(a=><p key={a.job+a.n}>{a.started} · {a.job} · #{a.n} · {a.result??'No outcome'} · HTTP {a.code??'unknown'} · {a.ms??'—'} ms</p>)}</section></>}
 {page===1&&<section><h2>Signed sources</h2>{owner&&<form onSubmit={submit(path+'/source')}><label>Source name<input name="name" required/></label><button disabled={busy}>Register endpoint</button></form>}
 <p>POST raw bytes. Send ht-id, ht-time (Unix seconds) and ht-signature (hex HMAC-SHA256 of time.id.body with the displayed key). See the local developer guide for a sender.</p>
 {data.sources.map(s=><div key={s.id}><h3>{s.name} · {s.enabled?'Enabled':'Revoked'}</h3><code>{location.origin}/hooks/{s.id}</code>
 {owner&&<div className="actions">{action('rotate',s.id,'Issue new key')}{s.enabled&&action('revoke',s.id,'Revoke')}</div>}</div>)}</section>}
 {page===2&&<section><h2>Approved destinations</h2><p>Only operator-listed endpoints are eligible. Verification enables delivery for future events and resumes pending sends.</p>
 {owner&&!!data.sources.length&&<form onSubmit={submit(path+'/destination')}><label>Source <select name="source">{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>Approved HTTPS endpoint<input required name="url" type="url"/></label><label>Attempt limit<input name="tries" type="number" min={1} max={5} defaultValue={3}/></label><button disabled={busy}>Register destination</button></form>}
 {!data.sources.length&&<p>Register a source first.</p>}
 {data.destinations.map(d=><div key={d.id}><p>{d.url} · {d.verified?'Enabled':'Paused'} · {d.tries} attempts</p>
 <code>TXT _hooktrace.{new URL(d.url).hostname} = hooktrace={d.challenge}</code>{owner&&(d.verified?action('pause',d.id,'Pause'):action('verify',d.id,'Verify and enable'))}</div>)}</section>}
 {page===3&&<section><h2>Delivery queue · latest 100</h2>{!data.jobs.length&&<p>No deliveries yet.</p>}
 {data.jobs.map(j=><div key={j.id}><h3>{j.state} · {j.id}</h3><p>{j.event} → {data.destinations.find(d=>d.id===j.dest)?.url} · Attempt {j.attempt} · {j.due}</p>
 <p>{next[j.state]}</p>{data.role==='operator'&&['dead','uncertain'].includes(j.state)&&j.attempt<10&&action('replay',j.id,'Request replay')}
 {owner&&j.state==='approval'&&<div className="actions">{action('approve',j.id,'Approve redrive')}{action('reject',j.id,'Reject')}</div>}</div>)}</section>}
 {page===4&&<article className="handover"><Edition story={incidentStory(data)} workspace/></article>}
 {page===5&&<><section><h2>Members</h2>{data.members.map(m=><p key={m.login}>{m.login} · {m.role}</p>)}
 {owner&&<form onSubmit={submit(path+'/member')}><label>Existing username<input required name="login"/></label><label>Access <select name="role"><option>viewer</option><option>operator</option><option>remove</option></select></label><button disabled={busy}>Update access</button></form>}</section>
 <section>{create}</section><section><h2>Workspace activity</h2>{data.history.map(h=><p key={h.seq}>{h.at} · {h.kind} · {h.ref}</p>)}</section></>}
 </>}</main></div>
}
