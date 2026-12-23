import {useState} from 'react'
import {Bell,Database,KeyRound,PenLine,RotateCcw,Send,Webhook} from 'lucide-react'
import {Scene} from './scene.tsx'
import {Screens,Tryout} from './preview.tsx'
import {AgentFigure,poses,type Pose} from './figure.tsx'
import {Comic} from './comic.tsx'
import {duration} from '../src/report/engine.ts'
import type {PublicReport} from '../src/report/types.ts'

const problems=[['Did it even arrive?','Every accepted event is stored with its ID, time, size and a fingerprint of the body.'],['Why did we charge them twice?','A repeated event ID is recognised and delivered once.'],['The receiver was down.','Waits grow between attempts, up to the limit you set, for at most 24 hours.'],
 ['Is it safe to send again?','When data was sent but no answer came, HookTrace says so and stops. A person decides.'],['Nobody noticed.','A stopped or uncertain delivery opens an incident and can email the owners.'],['What happened last night?','The Morning After explains the whole window and links each claim to its record.']]
const steps=[[Webhook,'Register a source','You get an endpoint and a signing secret.'],[KeyRound,'Check the signature','Forged or altered requests are refused.'],[Database,'Store the event','The body is encrypted and you can inspect it.'],[Send,'Deliver it','Only to a host you have proved you own.'],[RotateCcw,'Track every attempt','Each result, response and wait is recorded.'],[Bell,'Recover safely','Retry, replay or ask an owner to approve.'],[PenLine,'Read the story','A report where every claim opens its evidence.']] as const
export function Home({showcase:p}:{showcase:PublicReport}){
 const [pose,strike]=useState<Pose>('idle')
 return <>
 <section className="hero"><Scene/><div className="hero-copy"><h1>Every webhook deserves a trace. Every failure deserves an answer.</h1><p>HookTrace receives your webhooks, checks and stores them, delivers them, and helps you recover the ones that fail.</p>
 <div className="actions"><a className="button" href="#register">Get started</a><a className="button second" href="#play">Explore the playground</a></div><small>Free beta. Registration needs an access code.</small></div></section>
 <section className="band"><div className="lead"><h2>Break a delivery and watch what HookTrace does</h2><p>These are simulated in your browser with the same retry rules the service uses. No request is sent.</p></div><Tryout choices={['timeout','retry','duplicate','dead']}/></section>
 <section className="band split"><h2>Webhooks fail quietly. The questions come later.</h2><dl className="answers">{problems.map(([q,a])=><div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl></section>
 <section className="band"><div className="lead"><h2>One event, from arrival to explanation</h2></div><ol className="path">{steps.map(([Icon,title,text])=><li key={title}><Icon aria-hidden="true"/><h3>{title}</h3><p>{text}</p></li>)}</ol></section>
 <section className="band split wide"><div className="lead"><h2>See the record, not a guess</h2><p>The inbox, delivery history, destinations and incidents use the parts you see here.</p><a href="#guide">Read the guide</a></div><Screens/></section>
 <section className="band agents"><div className="stage"><AgentFigure pose={pose} label={'Demonstration of the pose: '+poses[pose].label}/><fieldset><legend>Try its poses. This is a demonstration, not live work.</legend>{(['idle','research','review','error','asleep'] as const).map(id=><label key={id}><input type="radio" name="pose" checked={pose===id} onChange={()=>strike(id)}/><span>{poses[id].label}</span></label>)}</fieldset></div>
 <div className="lead"><h2>An agent can look. A person decides.</h2><p>When a delivery fails, you can ask for a second opinion. HookTrace collects numbers and result codes from the attempts, never the payload, and an owner approves the task.</p><p>You then run Tirion with a local model on your own computer. It has no tools and one request. You upload its receipt, and HookTrace checks that it belongs to the task and compares the answer with fixed rules.</p>
 <p>It cannot replay, change or approve anything. The hosted service sends nothing to a model provider.</p></div></section>
 <section className="band morning"><div className="lead"><h2>The Morning After</h2><p>Your agents worked through the night. Here’s their evidence-backed story.</p></div>
 <div className="real"><p><b>{p.metrics.counts.successful} of {p.metrics.counts.executions}</b> audits succeeded in {duration(p.metrics.time.elapsedMs)}. Recorded work took {duration(p.metrics.time.activeMs)} of that.</p><p>This is a real unattended run on one computer, shown as a public summary. The audited receivers were synthetic, and the private records are not published.</p><a href="#showcase">Open the full summary</a></div>
 <Comic panels={p.comic.slice(0,4)}/><p>Each report also has a Trust Ledger, a Recovery Replay, a list of what needs you, and private and public exports.</p></section>
 <section className="band last"><h2>Start with one source and one test event</h2><div className="actions"><a className="button" href="#register">Get started</a><a className="button second" href="#guide">Read the guide</a></div></section></>
}
