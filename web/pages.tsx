import {useState} from 'react'
import {scenarios,simulate} from './simulate.ts'
import {Night,Showcase} from './night.tsx'
import showcase from './showcase.json'
import type {PublicReport} from '../src/report/types.ts'

export const repository='https://github.com/pulkitsinghdev/hooktrace'
export const links=[['play','Playground'],['showcase','Six-hour run'],['docs','Quick start'],['status','Beta limits'],['privacy','Privacy'],['terms','Terms'],['acceptable-use','Acceptable use'],['security','Security']] as const
export type PublicPage=typeof links[number][0]
function Playground(){
 const [chosen,choose]=useState(scenarios.map(s=>s.id))
 return <><section><h2>Synthetic playground</h2><p>Everything here is simulated in your browser. No account, no request and no real receiver. Retry decisions and the report use the same code as the service.</p>
 {scenarios.map(s=><label key={s.id} style={{display:'block'}}><input type="checkbox" checked={chosen.includes(s.id)} onChange={e=>choose(e.target.checked?[...chosen,s.id]:chosen.filter(x=>x!==s.id))}/> <b>{s.title}</b> · {s.text}</label>)}</section><Night report={simulate(chosen)}/></>
}
const Quick=()=><><section><h2>Quick start</h2><ol><li>Create an account, verify your email and name a workspace.</li><li>Add a source. Copy its endpoint and signing secret into the sender.</li><li>Send a signed event and find it in the inbox.</li><li>Add a destination and prove that you own its host with a DNS record or a file.</li><li>New events are delivered from then on. Send older ones from the inbox.</li></ol></section>
 <section><h2>Sign a request</h2><p>POST the raw body with these headers. The signature is the hex HMAC-SHA256 of <code>time.id.body</code>.</p><pre className="scroll"><code>{`import {createHmac} from 'node:crypto'

const body = JSON.stringify({hello: 'world'})
const id = 'order-1001', time = String(Math.floor(Date.now() / 1000))
const signature = createHmac('sha256', process.env.HOOKTRACE_SECRET)
  .update(\`\${time}.\${id}.\`).update(body).digest('hex')
await fetch(process.env.HOOKTRACE_ENDPOINT, {method: 'POST', body, headers: {
  'content-type': 'application/json', 'ht-id': id, 'ht-time': time, 'ht-signature': signature}})`}</code></pre></section>
 <section><h2>GitHub and Stripe</h2><p>GitHub: choose the GitHub source type, paste the endpoint and secret into the repository webhook and select <code>application/json</code>.</p><p>Stripe: choose the Stripe source type, create the endpoint in Stripe, then save the <code>whsec_</code> secret that Stripe shows.</p></section>
 <section><h2>Receive a delivery</h2><p>HookTrace sends the original body with <code>ht-id</code>, <code>ht-time</code>, <code>ht-signature</code> and <code>Idempotency-Key</code>. Check the signature with your destination secret and answer with a 2xx status within eight seconds. Store the key, because a delivery you confirm after an uncertain result can arrive twice.</p><p><a href={repository+'/blob/main/docs/API.md'}>Full API reference ↗</a></p></section></>
const Limits=()=><><section><h2>This is a free beta</h2><p>There is no service level agreement. The host sleeps when idle, so the first request can take about a minute and a sender may time out. Keep the sender’s own retry or redelivery enabled.</p><p>Do not send payment card data, health records, government IDs, passwords or other highly sensitive data.</p></section>
 <section><h2>Limits for each workspace</h2><ul><li>1,000 new events and 5 MB a day</li><li>64 KB for each payload</li><li>10 sources, 10 destinations and 10 members</li><li>Up to 8 attempts over 24 hours for each delivery</li></ul><p>At a limit HookTrace refuses new work with a clear error. It never moves to a paid plan by itself.</p></section></>
const contactLine=(contact:string|null)=>contact?<p>Contact: {contact.startsWith('https://')?<a href={contact}>{contact}</a>:contact}</p>:<p>Contact: <a href={repository+'/issues'}>open an issue</a>. Leave personal data out of it.</p>
const Privacy=({contact}:{contact:string|null})=><section><h2>Privacy</h2><p>Last updated 23 December 2026.</p>
 <h3>What is stored</h3><p>Your email address, a salted password hash, sessions, workspace settings, event payloads, delivery records and an activity history. Payloads and signing secrets are encrypted before they reach the database. Logs contain route names, status codes and timings, not payloads or addresses.</p>
 <h3>Why</h3><p>To run the service, prevent abuse and send account and incident email. There is no advertising, no tracking and no sale of data. Payloads are not used to train models, and the hosted service sends nothing to a model provider.</p>
 <h3>How long</h3><p>Payloads are deleted after 7 days by default. Owners can choose 1 to 30 days. Finished delivery records last 30 days and activity history 90 days. Unresolved deliveries stay until you resolve them. Deleting a workspace or account removes its data at once. Database recovery copies can hold it for a short time after that.</p>
 <h3>Who processes it</h3><p>The hosting, database, email and bot-protection providers listed in the <a href={repository+'/blob/main/docs/DEPLOYMENT.md'}>deployment notes</a>.</p>
 <h3>Your choices</h3><p>You can export your account data, delete payloads, and delete a workspace or your account in Settings. If you send other people’s data here, you need the right to do so.</p>{contactLine(contact)}</section>
const Terms=({contact}:{contact:string|null})=><section><h2>Beta terms</h2><p>Last updated 23 December 2026.</p><p>HookTrace is an experimental service offered free of charge, as it is, without a warranty or service level. It can change, pause or end. Where possible, users get notice by email first.</p>
 <p>You keep the rights to your data and allow HookTrace to store and forward it as you configure. You are responsible for your account, your senders and receivers, and for keeping your own copy of important data. Do not rely on this beta for critical systems.</p>
 <p>Accounts that break the acceptable use policy can be limited or removed. To the extent the law allows, the maintainers are not liable for losses from use of the beta. Rights that the law does not let you waive are not affected.</p>{contactLine(contact)}</section>
const Use=()=><section><h2>Acceptable use</h2><p>Use HookTrace only with systems you own or have permission to use. Do not:</p><ul><li>send traffic meant to overload, probe or attack a system</li><li>forward to a host you do not control</li><li>store or send malware, unlawful content or highly sensitive data</li><li>evade limits, open many accounts or share accounts to gain more quota</li><li>resell the service or use it as a general proxy</li></ul><p>Good-faith security research on your own account and data is welcome.</p></section>
const Security=({contact}:{contact:string|null})=><section><h2>Security</h2><p>Report a vulnerability privately through <a href={repository+'/security/advisories/new'}>GitHub security advisories</a>. Do not open a public issue and do not access other people’s data.</p>{contactLine(contact)}
 <p>Signatures are checked before anything is stored. Payloads and secrets are encrypted, workspaces are separated by database row policies, and destinations need a renewed ownership proof before every send. HookTrace has no independent security certification.</p></section>
export function Public({page,contact}:{page:PublicPage,contact:string|null}){
 return <main><header><div><small>HOOKTRACE BETA</small><h1>{links.find(([id])=>id===page)![1]}</h1></div><a href="#">Back to HookTrace</a></header>
 {page==='play'?<Playground/>:page==='showcase'?<Showcase report={showcase as PublicReport}/>:page==='docs'?<Quick/>:page==='status'?<Limits/>:page==='privacy'?<Privacy contact={contact}/>:page==='terms'?<Terms contact={contact}/>:page==='acceptable-use'?<Use/>:<Security contact={contact}/>}<Footer/></main>
}
export const Footer=()=><footer><nav aria-label="Information" style={{display:'flex',flexWrap:'wrap',gap:16}}>{links.map(([id,label])=><a key={id} href={'#'+id}>{label}</a>)}<a href={repository}>Source ↗</a></nav></footer>
