import {useState} from 'react'
import type {Workspace} from '../src/store.ts'
import type {useEvidence} from './data.ts'
type Props=ReturnType<typeof useEvidence>&{configure:boolean,review:()=>void}
function Editor({space,save,pending}:{space:Workspace,save:(data:object)=>void,pending:boolean}){
 const [create,toggle]=useState(false)
 return <section><h2>Receiver settings</h2>
 <p>POST /webhook · Express on loopback · Svix · a new temporary SQLite ledger per scenario. Only disposable write.ts can be proposed. Changes here apply to future runs.</p>
 <form key={String(create)} onSubmit={e=>{
   e.preventDefault()
   const data=new FormData(e.currentTarget)
   save({action:create?'create':'configure',...create?{}:{id:space.id},name:data.get('name'),retryDelayMs:Number(data.get('delay')),review:data.has('review')})
 }}>
 <label>Workspace name <input name="name" required maxLength={48} defaultValue={create?'':space.name}/></label>
 <label>Sequential and crash retry delay (ms) <input name="delay" required type="number" min={0} max={3000} defaultValue={space.retryDelayMs}/></label>
 <label><input type="checkbox" name="review" defaultChecked={space.review}/> Pause for review before reference comparison</label>
 <div className="actions"><button type="submit" disabled={pending}>{create?'Create workspace':'Save settings'}</button>
 <button type="button" onClick={()=>toggle(!create)}>{create?'Cancel':'New workspace'}</button>
 {!create&&space.id!=='sample'&&<button type="button" disabled={pending} onClick={()=>{
   if(confirm('Archive this workspace? You can restore it with its entire history.'))save({action:'archive',id:space.id,archived:true})
 }}>Archive</button>}</div></form></section>
}
export function Controls({settings,space,open,pending,error,perform,configure,run,review}:Props){
 const current=settings?.spaces.find(w=>w.id===space)
 if(!settings||!current)return null
 const {integrations,running,spaces}=settings
 const job=(action:string)=>perform('jobs',{action,id:run?.meta.id})
 return <>
 <div className="actions">
 <select aria-label="Workspace" value={space} onChange={e=>open(e.target.value)}>{spaces.filter(w=>!w.archived).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
 <button type="button" disabled={!!running||pending} onClick={()=>perform('jobs',{action:'start',workspace:space})}>Run sample</button>
 {run?.owned&&<button type="button" disabled={pending} onClick={()=>{if(confirm('Stop this sample? Completed steps will be retained.'))void job('cancel')}}>Cancel run</button>}
 {run?.canResume&&<button type="button" disabled={pending||!!running} onClick={()=>job('resume')}>Resume</button>}
 {run?.state==='Awaiting approval'&&<button type="button" onClick={review}>Review proposal</button>}
 <span role="status">{pending?'Saving…':run?.state}</span></div>
 {error&&<p role="alert" className="bad">{error}</p>}
 {configure&&<>
 <Editor key={JSON.stringify(current)} space={current} pending={pending} save={data=>perform('spaces',data)}/>
 {spaces.filter(w=>w.archived).map(w=><button type="button" key={w.id} onClick={()=>perform('spaces',{action:'archive',id:w.id,archived:false})}>Restore {w.name}</button>)}
 <section><h2>Integrations</h2><p>Omega · local workflow runner</p><p>Tirion target · {integrations.provider} · authentication {integrations.auth}</p>
 <p>{integrations.transport}</p><p>SonarQube · {integrations.cloud}. Configure SONAR_PROJECT_KEY and SONAR_TOKEN privately in the shell running gate review.</p></section></>}
 </>
}
