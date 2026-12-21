import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {Webhook,LayoutDashboard,GitBranch,Route,Network,GitPullRequest,History,Sunrise} from 'lucide-react'
import {useEvidence} from './data.ts'
import {Overview,Repository,Scenarios,Activity,Repair,Audit,Report} from './views.tsx'
import './style.css'
const routes=[
 ['Overview',LayoutDashboard,Overview],['Repository',GitBranch,Repository],['Scenarios',Route,Scenarios],
 ['Agent activity',Network,Activity],['Repair review',GitPullRequest,Repair],['Recovery & audit',History,Audit],['Morning report',Sunrise,Report]
] as const
function App(){
 const [index,select]=useState(0)
 const {jobs,run,state,choose,snapshot}=useEvidence()
 const [title,,View]=routes[index]
 return <div className="shell"><aside><div className="brand"><Webhook size={25}/>HookTrace</div>
 <nav aria-label="Run views">{routes.map(([label,Icon],i)=><button key={label} aria-current={i===index?'page':undefined} onClick={()=>select(i)}><Icon size={17}/>{label}</button>)}</nav>
 <small>{snapshot?'Reviewed snapshot':'Local evidence'} · {jobs.length} jobs</small></aside>
 <main><header><div><small>RUN INSPECTOR / {run?.meta.mode??'—'}</small><h1>{title}</h1></div>
 {run&&<select aria-label="Select run" value={run.meta.id} onChange={e=>choose(e.target.value)}>{jobs.map(j=><option key={j.id} value={j.id}>{j.mode} · {j.id.slice(0,8)} · {new Date(j.start).toLocaleString()}</option>)}</select>}</header>
 {state?<section role="status">{state}</section>:run&&<View key={run.meta.id} run={run}/>}</main></div>
}
createRoot(document.getElementById('root')!).render(<App/>)
