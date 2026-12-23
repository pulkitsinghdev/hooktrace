import {useEffect,useRef,useState} from 'react'
import {Guide,Team} from './guide.tsx'
import {Home} from './home.tsx'
import {Night,Showcase} from './night.tsx'
import {Tryout} from './preview.tsx'
import {scenarios,simulate} from './simulate.ts'
import {Footer,repository,SiteHeader} from './site.tsx'
import showcase from './showcase.json'
import type {PublicReport} from '../src/report/types.ts'

export const links=[['play','Playground'],['showcase','Six-hour run'],['guide','Guide'],['team','Team'],['status','Beta limits'],['privacy','Privacy'],['terms','Terms'],['acceptable-use','Acceptable use'],['security','Security']] as const
const intro:Partial<Record<string,string>>={play:'Everything here is simulated in your browser. No account, no request and no real receiver. Retry decisions and the report use the same code as the service.',guide:'From a new account to a report you can trust, in the order you will need it.',team:'The person behind HookTrace.',showcase:'What two local agents did in one unattended night.'}
// Older links used #docs for the guide.
const known=(name:string)=>name==='docs'?'guide':name
export const isPublic=(name:string)=>['','home','not-found'].includes(name)||links.some(([id])=>id===known(name))
function Playground(){
 const [chosen,choose]=useState(scenarios.map(s=>s.id))
 return <><section><h2>Follow one event</h2><p>Synthetic data. Pick a situation and read what HookTrace records.</p><Tryout/></section><section className="desk"><h2>Then read the morning after</h2><p>Choose what happens during a simulated night. The report below is rebuilt at once.</p>
 <div className="checks">{scenarios.map(s=><label className="check" key={s.id}><input type="checkbox" checked={chosen.includes(s.id)} onChange={e=>choose(e.target.checked?[...chosen,s.id]:chosen.filter(x=>x!==s.id))}/><span><b>{s.title}</b><br/>{s.text}</span></label>)}</div></section><Night report={simulate(chosen)}/></>
}
const Limits=()=><><section><h2>This is a free beta</h2><p>There is no service level agreement. The host sleeps when idle, so the first request can take about a minute and a sender may time out. Keep the sender’s own retry or redelivery enabled.</p><p>Do not send payment card data, health records, government IDs, passwords or other highly sensitive data.</p></section>
 <section><h2>Limits for each workspace</h2><ul><li>1,000 new events and 5 MB a day</li><li>64 KB for each payload</li><li>10 sources, 10 destinations and 10 members</li><li>Up to 8 attempts over 24 hours for each delivery</li></ul><p>At a limit HookTrace refuses new work with a clear error. It never moves to a paid plan by itself.</p></section></>
const contactLine=(contact:string|null)=>contact?<p>Contact: {contact.startsWith('https://')?<a href={contact}>{contact}</a>:contact}</p>:<p>Contact: <a href={repository+'/issues'}>open an issue</a>. Leave personal data out of it.</p>
const Privacy=({contact}:{contact:string|null})=><section><h2>Privacy</h2><p>Last updated 23 December 2026.</p>
 <h3>What is stored</h3><p>Your email address, a salted password hash, sessions, workspace settings, event payloads, delivery records and an activity history. Payloads and signing secrets are encrypted before they reach the database. Logs contain route names, status codes and timings, not payloads or addresses.</p>
 <h3>Why</h3><p>To run the service, prevent abuse and send account and incident email. There is no advertising, no tracking and no sale of data. Payloads are not used to train models, and the hosted service sends nothing to a model provider.</p>
 <h3>Voice input and theme</h3><p>If you choose to speak, your browser turns speech into text and may send the audio to its own speech provider. HookTrace never receives audio. Your theme choice is kept in this browser only.</p>
 <h3>How long</h3><p>Payloads are deleted after 7 days by default. Owners can choose 1 to 30 days. Finished delivery records last 30 days and activity history 90 days. Unresolved deliveries stay until you resolve them. Deleting a workspace or account removes its data at once. Database recovery copies can hold it for a short time after that.</p>
 <h3>Who processes it</h3><p>The hosting, database, email and bot-protection providers listed in the <a href={repository+'/blob/main/docs/DEPLOYMENT.md'}>deployment notes</a>.</p>
 <h3>Your choices</h3><p>You can export your account data, delete payloads, and delete a workspace or your account in Settings. If you send other people’s data here, you need the right to do so.</p>{contactLine(contact)}</section>
const Terms=({contact}:{contact:string|null})=><section><h2>Beta terms</h2><p>Last updated 23 December 2026.</p><p>HookTrace is an experimental service offered free of charge, as it is, without a warranty or service level. It can change, pause or end. Where possible, users get notice by email first.</p>
 <p>You keep the rights to your data and allow HookTrace to store and forward it as you configure. You are responsible for your account, your senders and receivers, and for keeping your own copy of important data. Do not rely on this beta for critical systems.</p>
 <p>Accounts that break the acceptable use policy can be limited or removed. To the extent the law allows, the maintainers are not liable for losses from use of the beta. Rights that the law does not let you waive are not affected.</p>{contactLine(contact)}</section>
const Use=()=><section><h2>Acceptable use</h2><p>Use HookTrace only with systems you own or have permission to use. Do not:</p><ul><li>send traffic meant to overload, probe or attack a system</li><li>forward to a host you do not control</li><li>store or send malware, unlawful content or highly sensitive data</li><li>evade limits, open many accounts or share accounts to gain more quota</li><li>resell the service or use it as a general proxy</li></ul><p>Good-faith security research on your own account and data is welcome.</p></section>
const Security=({contact}:{contact:string|null})=><section><h2>Security</h2><p>Report a vulnerability privately through <a href={repository+'/security/advisories/new'}>GitHub security advisories</a>. Do not open a public issue and do not access other people’s data.</p>{contactLine(contact)}
 <p>Signatures are checked before anything is stored. Payloads and secrets are encrypted, workspaces are separated by database row policies, and destinations need a renewed ownership proof before every send. HookTrace has no independent security certification.</p></section>
export function Public({page:asked,contact,signedIn=false}:{page:string,contact:string|null,signedIn?:boolean}){
 const page=known(asked),title=links.find(([id])=>id===page)?.[1],heading=useRef<HTMLHeadingElement>(null),first=useRef(true)
 useEffect(()=>{document.title=(page==='home'?'HookTrace: webhook reliability':(title??'Page not found')+' · HookTrace');if(first.current)first.current=false;else heading.current?.focus({preventScroll:true})},[page,title])
 if(page==='home')return <><SiteHeader page="home" signedIn={signedIn}/><main id="main" tabIndex={-1} className="public"><Home showcase={showcase as PublicReport}/></main><Footer/></>
 return <><SiteHeader page={page} signedIn={signedIn}/><main id="main" tabIndex={-1} className="plain"><header><h1 ref={heading} tabIndex={-1}>{title??'This page does not exist'}</h1>{intro[page]&&<p>{intro[page]}</p>}</header>
 {page==='play'?<Playground/>:page==='showcase'?<Showcase report={showcase as PublicReport}/>:page==='guide'?<Guide/>:page==='team'?<Team/>:page==='status'?<Limits/>:page==='privacy'?<Privacy contact={contact}/>:page==='terms'?<Terms contact={contact}/>:page==='acceptable-use'?<Use/>:page==='security'?<Security contact={contact}/>:<p>The address may be old or mistyped. Go to the <a href="#home">home page</a> or the <a href="#guide">guide</a>.</p>}</main><Footer/></>
}
