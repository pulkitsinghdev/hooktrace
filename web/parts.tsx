import {useState,type ReactNode} from 'react'
import {Ban,Check,CircleHelp,Clock,Hand,RotateCcw,Send,X} from 'lucide-react'
import type {Attempt,JobState} from './api.ts'
import {Sep} from './site.tsx'

// Shared by the workspace and by the public previews, so a preview always shows the real interface.
export const when=(at:string)=>at.replace('T',' ').replace(/\.\d+Z$/,' UTC')
export const kb=(n:number)=>n<1024?n+' B':n<1048576?Math.round(n/1024)+' KB':(n/1048576).toFixed(1)+' MB'
export const advice:Record<JobState,string>={queued:'Waiting to be sent.',sending:'A send is in progress.',retry:'Waiting for the next automatic attempt.',delivered:'The receiver confirmed it.',cancelled:'Cancelled by a person.',
 dead:'Delivery stopped. Check the response, fix the receiver, then replay.',uncertain:'The receiver may have processed this. Check its records before you send it again.',approval:'An owner needs to approve this replay.'}
export const states=Object.keys(advice) as JobState[]
const looks={queued:[Clock,'plain'],sending:[Send,'plain'],retry:[RotateCcw,'warn'],delivered:[Check,'good'],cancelled:[Ban,'plain'],dead:[X,'bad'],uncertain:[CircleHelp,'warn'],approval:[Hand,'warn']} as const
// Every state has its own symbol and word, so colour is never the only signal.
export function State({value,children}:{value:JobState,children?:ReactNode}){const [Icon,tone]=looks[value];return <b className={'state '+tone}><Icon aria-hidden="true"/>{children??value}</b>}
export function Copy({text}:{text:string}){
 const [done,set]=useState(false)
 return <button type="button" className="quiet" onClick={()=>void navigator.clipboard?.writeText(text).then(()=>set(true),()=>set(false))}>{done?'Copied':'Copy'}</button>
}
export const Line=({label,value}:{label:string,value:string})=><div className="line"><small>{label}</small><div className="actions"><code>{value}</code><Copy text={value}/></div></div>
export function Code({text,label}:{text:string,label:string}){return <figure className="code"><figcaption>{label}<Copy text={text}/></figcaption><pre tabIndex={0} aria-label={label}><code>{text}</code></pre></figure>}
export function Payload({data}:{data:string}){
 const [raw,set]=useState(false)
 let tidy='';try{tidy=JSON.stringify(JSON.parse(data),null,2)}catch{/* not JSON: show the bytes as they came */}
 return <div className="payload">{tidy&&<div className="switch" role="group" aria-label="Payload view"><button type="button" aria-pressed={!raw} onClick={()=>set(false)}>Structured</button><button type="button" aria-pressed={raw} onClick={()=>set(true)}>Raw</button></div>}<pre tabIndex={0} aria-label="Payload"><code>{tidy&&!raw?tidy:data}</code></pre></div>
}
export const Attempts=({rows}:{rows:Attempt[]})=>rows.length?<div className="scroll" tabIndex={0} role="region" aria-label="Delivery attempts"><table><thead><tr><th>Attempt</th><th>Started</th><th>Result</th><th>HTTP</th><th>Time</th></tr></thead><tbody>{rows.map(a=><tr key={a.n}><td>{a.n}</td><td>{when(a.started)}</td><td>{a.result??'in progress'}{a.sent===false?', nothing sent':''}{a.error?' ('+a.error+')':''}</td><td>{a.code??'none'}</td><td>{a.ms===null?'unknown':a.ms+' ms'}</td></tr>)}</tbody></table></div>:<p>No attempt yet.</p>
export const EventHead=({external,kind,created}:{external:string,kind:string|null,created:string})=><><span className="id">{external}</span><Sep/><span className="kind">{kind??'no type'}</span><Sep/><time>{when(created)}</time></>
export const JobHead=({state,to,created}:{state:JobState,to:string,created:string})=><><State value={state}/> <span className="id">{to}</span><Sep/><time>{when(created)}</time></>
export const Figures=({items}:{items:readonly (readonly [string,ReactNode])[]})=><dl className="figures">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
