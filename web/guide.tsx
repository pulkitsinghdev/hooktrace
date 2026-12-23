import {useState} from 'react'
import {Code} from './parts.tsx'
import {repository} from './site.tsx'

export const sender=`import {createHmac} from 'node:crypto'

const body = JSON.stringify({hello: 'world'})
const id = 'order-1001', time = String(Math.floor(Date.now() / 1000))
const signature = createHmac('sha256', process.env.HOOKTRACE_SECRET)
  .update(\`\${time}.\${id}.\`).update(body).digest('hex')
const response = await fetch(process.env.HOOKTRACE_ENDPOINT, {method: 'POST', body, headers: {
  'content-type': 'application/json', 'ht-id': id, 'ht-time': time, 'ht-signature': signature}})
console.log(response.status, await response.text())`
export const receiver=`import {createHmac, timingSafeEqual} from 'node:crypto'
import {createServer} from 'node:http'

const seen = new Set() // Use your database in production.
createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const body = Buffer.concat(chunks)
  const {'ht-id': id = '', 'ht-time': time = '', 'ht-signature': given = ''} = request.headers
  const wanted = createHmac('sha256', process.env.HOOKTRACE_DESTINATION_SECRET)
    .update(\`\${time}.\${id}.\`).update(body).digest('hex')
  const fresh = Math.abs(Date.now() / 1000 - Number(time)) < 300
  if (!fresh || given.length !== wanted.length || !timingSafeEqual(Buffer.from(given), Buffer.from(wanted)))
    return response.writeHead(401).end()
  if (!seen.has(id)) { seen.add(id); console.log('New event', body.toString()) }
  response.writeHead(204).end()
}).listen(process.env.PORT)`
const parts=[
 ['what','What HookTrace does',<><p>HookTrace sits between a service that sends webhooks and your application. It checks each signature, stores the event, delivers it to an address you own, and records every attempt.</p><p>Most webhook problems are questions about the past: did it arrive, was it sent twice, is it safe to send again? HookTrace answers from its records, and says so when it does not know.</p></>],
 ['account','Create an account and workspace',<><ol><li>Open <a href="#register">Get started</a>. Enter your email, a password of at least 12 characters and the access code.</li><li>Open the link in the email within one hour, then enter your password to verify the address. Check your spam folder too.</li><li>Name a workspace, for example “Payments staging”. You become its owner.</li></ol><p>You can own up to three workspaces and invite operators and viewers to each one.</p></>],
 ['source','Create a webhook source',<><p>A source is one sender. Open Sources, enter a name, choose the type and press Add source. You get an endpoint and, for Generic and GitHub, a signing secret that is shown once.</p>
  <table><thead><tr><th>Type</th><th>Use it for</th><th>Set it up</th></tr></thead><tbody><tr><td>Generic HMAC</td><td>Your own code</td><td>Sign each request as shown below.</td></tr><tr><td>GitHub</td><td>Repository or organisation webhooks</td><td>Paste the endpoint and secret into GitHub and choose <code>application/json</code>.</td></tr><tr><td>Stripe</td><td>Stripe events</td><td>Create the endpoint in Stripe first, then save its <code>whsec_</code> secret in HookTrace.</td></tr></tbody></table>
  <p>GitHub and Stripe signatures are tested with the providers’ own libraries, but not yet with live accounts.</p></>],
 ['secrets','Keep signing secrets safe',<><p>Put secrets in your host’s secret settings or an environment variable. Never put them in source code, a URL or a chat. HookTrace encrypts them and cannot show them again.</p><p>To change one without losing events, choose “New secret, keep old for 24 hours”, update the sender, and let the old one expire. If a secret leaked, choose “New secret, stop old now”.</p></>],
 ['send','Send the first signed request',<><p>Set <code>HOOKTRACE_ENDPOINT</code> and <code>HOOKTRACE_SECRET</code>, save this as <code>send.mjs</code> and run <code>node send.mjs</code> with Node 20 or later. The signature covers the time, the event ID and the raw body.</p><Code label="send.mjs" text={sender}/>
  <table><thead><tr><th>Answer</th><th>Meaning</th></tr></thead><tbody><tr><td>202</td><td>Stored. The body says how many deliveries were queued.</td></tr><tr><td>200</td><td>Already stored. Nothing is sent again.</td></tr><tr><td>401</td><td>Unknown source, wrong signature, old time, or a paused source.</td></tr><tr><td>409</td><td>This event ID was used before with a different body.</td></tr><tr><td>413 or 415</td><td>Body over 64 KB, or a type that is not accepted.</td></tr><tr><td>429 or 503</td><td>A limit was reached. Wait for the time in <code>Retry-After</code>.</td></tr></tbody></table></>],
 ['inbox','Inspect events in the inbox',<><p>Event inbox lists accepted events, newest first. Each one shows its ID, type, size and a SHA-256 fingerprint of the body. Open an event to see its deliveries and, as an owner or operator, its payload. Opening a payload is written to the workspace activity.</p><p>Refused requests are never stored as events.</p></>],
 ['destination','Add and verify a destination',<><p>A destination is an HTTPS address that receives events from one source. HookTrace sends only to hosts you prove you own.</p><ol><li>Open Destinations and enter the address.</li><li>Prove ownership with a DNS TXT record at <code>_hooktrace.your-host</code>, or with a file at <code>/.well-known/hooktrace.txt</code>. The exact values are shown beside the destination.</li><li>Press “Check ownership and enable”. Leave the proof in place, because it is checked again before every send.</li></ol><p>Your receiver should check the signature, store the ID and answer with a 2xx status within eight seconds. This is a complete example:</p><Code label="receive.mjs" text={receiver}/></>],
 ['attempts','Understand attempts and receipts',<><table><thead><tr><th>Your receiver answers</th><th>HookTrace records</th></tr></thead><tbody><tr><td>2xx</td><td>Delivered</td></tr><tr><td>408 or 429</td><td>Retry</td></tr><tr><td>No connection before data was sent</td><td>Retry</td></tr><tr><td>5xx, or no answer after data was sent</td><td>Uncertain</td></tr><tr><td>Anything else, including a redirect</td><td>Stopped</td></tr></tbody></table><p>Each attempt keeps its start time, result, HTTP status and duration. That record is the receipt.</p></>],
 ['retry','Retries, stopped deliveries and replays',<><p>Waits start near 30 seconds and grow. Retries stop at the limit you chose (1 to 8) or after 24 hours. A stopped delivery opens an incident.</p><p>Fix the receiver first, then press Replay. An owner’s replay starts at once. An operator’s replay waits for an owner to approve it.</p></>],
 ['uncertain','When the outcome is uncertain',<><p>If data was sent but no clear answer came back, your application may already have processed the event. HookTrace does not guess. Look for the event ID in your own records, then replay only if it is missing.</p><p>If your receiver ignores a repeated <code>Idempotency-Key</code>, say so when you add the destination. HookTrace can then retry uncertain sends by itself.</p></>],
 ['incidents','Incidents, approvals and diagnosis',<><p>Incidents collects every stopped, uncertain or waiting delivery with one timeline. Mark an incident resolved with a short note about what you did.</p><p>You can ask for a diagnosis. An owner approves the task, an operator downloads it from Agent activity and runs it on their own computer with <a href={repository+'/blob/main/docs/AGENT-OPERATIONS.md'}>Tirion and a local model</a>, then uploads the receipt. The answer is advice and cannot act.</p></>],
 ['report','Build The Morning After',<><p>Open The Morning After and choose a window from one hour to seven days. The report separates working, waiting and idle time, and lists what succeeded, failed, recovered and still needs you.</p><p>Every claim is labelled. Verified means that each record under it was checked. Derived means it was calculated. Uncertain and Unverified mean what they say. Press Evidence to open the records.</p></>],
 ['exports','Private and public exports',<><p>JSON, Markdown, HTML and print contain event IDs, times and names, so keep them private. The public package contains counts, durations and fixed sentences only. It has no IDs, addresses, payloads or times of day.</p><p>Check integrity rebuilds the report from its records and compares every section with its SHA-256 manifest.</p></>],
 ['playground','Practise in the playground',<p>The <a href="#play">playground</a> simulates eight situations in your browser with the same retry rules and report engine as the service. It needs no account and never touches your workspace.</p>],
 ['api','API reference',<><p>Incoming events use the signed endpoint above. The control API uses your browser session. There are no API keys yet. All routes, fields and error codes are in the <a href={repository+'/blob/main/docs/API.md'}>API reference</a> and the <a href={repository+'/blob/main/docs/REPORT-API.md'}>report reference</a>.</p></>],
 ['safety','Security and privacy',<><p>Payloads and secrets are encrypted before they reach the database. Workspaces are separated by database rules. Payloads are deleted after 7 days unless you choose 1 to 30.</p><p>Do not send card numbers, health records, government IDs or passwords. Read the <a href="#privacy">privacy notice</a> and <a href="#security">how to report a vulnerability</a>.</p></>],
 ['limits','Limits and troubleshooting',<><p>A workspace accepts 1,000 new events and 5 MB a day, with 10 sources, 10 destinations and 10 members. At a limit, new work is refused with a clear error. Nothing is charged.</p>
  <dl className="answers"><div><dt>The first request is slow</dt><dd>The free host sleeps when nobody uses it and can take about a minute to wake. Keep your sender’s own retries on.</dd></div><div><dt>I get 401</dt><dd>Sign the exact bytes you send, use seconds rather than milliseconds, and check that the clock is within five minutes.</dd></div><div><dt>The destination stays paused</dt><dd>DNS changes can take a few minutes. Check the record name and value, then check ownership again.</dd></div><div><dt>The email did not arrive</dt><dd>Look in spam, then use “Forgot password or lost link” on the sign-in page.</dd></div></dl></>]
] as const
export const topics=parts.map(([id,title])=>[id,title] as const)
export function Guide(){
 const [find,set]=useState(''),q=find.trim().toLowerCase(),shown=topics.filter(([,t])=>t.toLowerCase().includes(q)),jump=(id:string)=>{const el=document.getElementById('guide-'+id);el?.scrollIntoView?.({block:'start'});el?.focus({preventScroll:true})}
 return <div className="guide"><nav aria-label="Guide sections"><label>Find a section<input type="search" value={find} onChange={e=>set(e.target.value)}/></label><ul>{shown.map(([id,title])=><li key={id}><button type="button" className="link" onClick={()=>jump(id)}>{title}</button></li>)}</ul>{!shown.length&&<p role="status">No section title matches.</p>}</nav>
 <div className="prose">{parts.map(([id,title,body])=><section key={id}><h2 id={'guide-'+id} tabIndex={-1}>{title}</h2>{body}</section>)}</div></div>
}
export const Team=()=><div className="team"><img src="/pulkit-singh.png" width={320} height={320} alt="Pulkit Singh’s GitHub profile picture"/><div><h2>Pulkit Singh</h2><p>HookTrace is a solo project by Pulkit Singh. A message about it reaches the person who runs it.</p>
 <div className="card"><p><b>@pulkitsinghdev</b> on GitHub</p><p>Author at freeCodeCamp and deeplearning.ai ambassador, according to the public profile.</p><a className="button" href="https://github.com/pulkitsinghdev">Open the GitHub profile</a></div>
 <p>Questions, ideas and bug reports are welcome as <a href={repository+'/issues'}>issues in the repository</a>. Report security problems <a href="#security">privately</a>.</p></div></div>
