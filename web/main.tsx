import {Workspaces} from './workspaces.tsx'
import {createRoot} from 'react-dom/client'
import {useEffect,useState} from 'react'
import {LayoutDashboard,GitBranch,Route,Network,GitPullRequest,History,Sunrise,MoonStar} from 'lucide-react'
import {useEvidence} from './data.ts'
import {Overview,Repository,Scenarios,Activity,Repair,Audit,Report} from './views.tsx'
import {Controls} from './controls.tsx'
import {Night} from './night.tsx'
import {Drawer,Footer,Mark} from './site.tsx'
import {ThemeControl} from './theme.tsx'
import type {Report as NightReport} from '../src/report/types.ts'
import './style.css'
// The archived unattended run on this computer. The endpoint exists only in the local dashboard.
function NightRun(){
 const [report,set]=useState<NightReport>(),[note,say]=useState('Reading the archive…')
 useEffect(()=>{
  let on=true
  fetch('/api/night/report').then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(on){set(d);say('')}}).catch(e=>{if(on)say(e.message)})
  return ()=>{on=false}
 },[])
 return report?<Night report={report}/>:<section role="status">{note}</section>
}
const routes=[
 ['Overview',LayoutDashboard,Overview],['Workspace',GitBranch,Repository],['Scenarios',Route,Scenarios],
 ['Agent activity',Network,Activity],['Repair review',GitPullRequest,Repair],['Recovery & audit',History,Audit],['Unattended night',MoonStar,NightRun],['Morning report',Sunrise,Report]
] as const
export function App(){
 const [index,select]=useState(()=>typeof location!=='undefined'&&location.hash==='#morning-report'?routes.length-1:0)
 const controls=useEvidence()
 const {jobs,run,state,choose,snapshot}=controls
 const [title,,View]=routes[index]
 return <div className="shell"><aside><div className="brand"><Mark/>HookTrace</div>
 <Drawer label="Run views">{routes.map(([label,Icon],i)=><button type="button" key={label} aria-current={i===index?'page':undefined} onClick={()=>{select(i);history.replaceState(null,'',label==='Morning report'?'#morning-report':location.pathname+location.search)}}><Icon aria-hidden="true"/>{label}</button>)}</Drawer>
 {!snapshot&&<a href="http://127.0.0.1:4180/">Open real workspaces ↗</a>}<small>{snapshot?'Reviewed snapshot':'Synthetic playground'} · {jobs.length} jobs</small><ThemeControl/></aside>
 <div className="page local"><main id="main"><header className="top"><div><small>{run?.meta.mode??'LOCAL'} · {run?.native?'Local audit · read only':run?.meta.mode==='repair'?'Live repair job':run?.meta.mode==='audit'?'Live review / reference':'Deterministic sample'}</small><h1>{title}</h1></div>
 {run&&<select aria-label="Select run" value={run.meta.id} onChange={e=>choose(e.target.value)}>{jobs.map(j=><option key={j.id} value={j.id}>{j.mode} · {j.id.slice(0,8)} · {new Date(j.start).toLocaleString()}</option>)}</select>}</header>
 {!snapshot&&<Controls {...controls} configure={index===1} review={()=>select(4)}/>}
 {state?<section role="status">{state}</section>:run&&<View key={run.meta.id} run={run} controls={controls}/>}</main><Footer compact local/></div></div>
}
if(typeof document!=='undefined')createRoot(document.getElementById('root')!).render((document.querySelector('meta[name="hooktrace-service"]')||location.port==='4180')?<Workspaces/>:<App/>)
