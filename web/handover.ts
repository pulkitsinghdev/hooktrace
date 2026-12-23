import type {Run} from './data.ts'

const unknown='Unknown'
const missing='Not recorded'
const withheld='[Private detail withheld]'
// Keep free text on a narrow path. Never serialize provider objects, trace
// arrays, request bodies, delivery identifiers, session IDs or patch text.
function text(value?:string){
 if(!value?.trim())return missing
 if(/authorization|bearer\b|cookie|signature\s*[:=]|signing[ _-]?key|private[ _-]?key|-----BEGIN|(?:^|\s)key\s*[:=]|gh[pousr]_|github_pat_|eyJ[\w-]+\.|credential|password|secret|payload|token|api[ _-]?key|provider[ _-]?output|raw[ _-]?body\s*[:=]|https?:|[{}<>]|(?:sk-|ghp_|sqp_|whsec_|sess_)[\w-]+|[\w-]{70,}/i.test(value))
  return withheld
 return value.replace(/\s+/g,' ').trim().slice(0,400)
}
function ms(value?:string){return value?Date.parse(value):NaN}
function stamp(value?:string){
 return Number.isFinite(ms(value))?new Date(ms(value)).toISOString().replace('T',' ').replace('Z',' UTC'):missing
}
function duration(start:string,end?:string){
 const span=ms(end)-ms(start)
 if(!Number.isFinite(span)||span<0)return unknown
 if(span<1000)return span+' ms'
 const secs=Math.floor(span/1000)
 return [Math.floor(secs/3600)+'h',Math.floor(secs%3600/60)+'m',secs%60+'s'].filter(x=>!['0h','0m'].includes(x)).join(' ')
}
type Fields=[string,string][]
const check=(v?:boolean)=>v===true?'Passed':v===false?'Failed':missing
const count=(v?:number)=>v===undefined?unknown:String(v)
const events=['resume','interrupt','interrupted','retained','skipped','reused','recovered','recovery']
function compare(run:Run){
 const before=run.scenarios??[],after=run.verify?.after??[]
 return Array.from(new Set([...before,...after].map(r=>r.name)),name=>{
  const a=before.find(r=>r.name===name),b=after.find(r=>r.name===name)
  const display=(r?:typeof a)=>r?r.effects+' / '+r.expected:missing
  return {name:text(name),before:display(a),baseline:check(a?.pass),after:display(b),result:check(b?.pass)}
 })
}
function stateAdvice(state:string){
 if(/uncertain|unverified/i.test(state))return 'Inspect the local journal before taking action. Do not repeat an unresolved call.'
 if(/approval/i.test(state))return 'Review the proposal in Repair review before approving it.'
 if(/cancel/i.test(state))return 'Review retained work before deciding whether to resume.'
 if(/interrupt/i.test(state))return 'Check the saved frontier and outstanding operations before resuming.'
 if(/fail/i.test(state))return 'Inspect the failed checks and last recorded event.'
 if(/human review/i.test(state))return 'A human decision is required before proceeding.'
 return ''
}
function attention(run:Run,state:string,partial:boolean,unsettled:boolean){
 const r=run.report,v=run.verify
 const lines=[stateAdvice(state),...(run.native?.issues??[]).map(text)]
 if(r?.action)lines.push(text(r.action))
 if(run.native&&run.agents?.some(a=>a.answer?.decision==='recommend-idempotency'))
  lines.push('Review idempotency for repeated event IDs. The audit made no code changes.')
 if(!run.scenarios?.length)lines.push('Baseline measurements are missing.')
 if(!run.native&&!v?.after.length)lines.push('No after-verification measurements recorded.')
 if(!run.native&&v?.after.length&&run.scenarios?.some(row=>!v.after.some(next=>row.name===next.name)))
  lines.push('Some baseline scenarios have no comparison.')
 if(v?.passed===false)lines.push('Independent verification failed.')
 if(v?.gate.status==='ERROR')lines.push('The SonarQube quality gate failed.')
 if(run.meta.mode==='repair'&&v?.gate.status!=='OK')lines.push('A passing SonarQube result is missing. Hold release.')
 if(unsettled)lines.push('An agent intent has no recorded receipt. Do not redispatch it.')
 if(run.accountingComplete===false||run.agents?.some(a=>!a.usage))lines.push('Provider accounting is incomplete.')
 if(run.incomplete?.length)lines.push('Outstanding stages · '+run.incomplete.map(text).join(', '))
 for(const name of [...r?.remaining??[],...v?.after.filter(row=>!row.pass).map(row=>row.name)??[]])
  lines.push('Unresolved scenario · '+text(name))
 for(const name of [...r?.failedChecks??[],...Object.keys(v?.checks??{}).filter(k=>!v?.checks[k])])
  lines.push('Failed check · '+text(name))
 if(partial&&!r&&!run.native)lines.push('No completed report. This handover uses the available records.')
 return [...new Set(lines.filter(Boolean))]
}
export function handover(run:Run){
 const r=run.report,v=run.verify,g=v?.gate
 const state=text(run.state??(r?'Report recorded':'Pending'))
 const agents=run.agents??[],receipts=agents.filter(a=>a.state==='Recorded')
 const unsettled=receipts.length!==agents.length
 const terminal=run.history.at(-1)
 const terminalAt=terminal&&['failed','cancelled','finished'].includes(terminal.event)&&
   (state.toLowerCase()===terminal.event||terminal.event==='finished'&&state==='Completed')?terminal.at:undefined
 const end=r?.ended??run.native?.ended??terminalAt
 const partial=(!r&&!run.native?.ended)||!end||!Number.isFinite(ms(end))||ms(end)<ms(run.meta.start)||unsettled||!!run.incomplete?.length||
   /pending|running|interrupt|cancel|uncertain|unverified|awaiting|unfinished/i.test(state)
 const recorded=[...run.history.map(h=>h.at),...agents.flatMap(a=>[a.started,a.completed]),run.worker?.at,
  ...[...run.scenarios??[],...v?.after??[]].flatMap(row=>[row.started,row.ended])]
 const last=recorded.filter(t=>Number.isFinite(ms(t))).sort((a,b)=>ms(b)-ms(a))[0]
 const recovery=run.history.filter(e=>events.includes(e.event))
 const resumes=run.history.filter(e=>e.event==='resume').length
 const after=v?.after??[],before=run.scenarios??[]
 const accounted=run.accountingComplete===true&&!unsettled&&receipts.every(a=>a.usage?.provider_request_attempts!==undefined)
 const attempts=accounted?count(run.observedAttempts):unknown
 const context=run.worker?.kind==='reference'?'Reference comparison':run.worker?.kind==='tirion'?'Candidate comparison':run.native?'Read-only local audit':'After verification'
 const identity:Fields=[['Run ID',text(run.meta.id)],['Revision',text(run.meta.revision)],['Started',stamp(run.meta.start)],['Ended',stamp(end)],
  [end?'Elapsed':'Current elapsed span',duration(run.meta.start,end??last)]]
 if(!end)identity.push(['Last observation',stamp(last)])
 const meta=[text(run.meta.workspace?.name??'Sample'),text(run.meta.mode),...(run.native?[text(run.native.fixture)+' fixture',text(run.native.model)]:[])]
 const metrics:Fields=[['Measured',String(before.length)],['Baseline mismatches',before.length?String(before.filter(row=>!row.pass).length):unknown],
  ['Verified passes',after.length?after.filter(row=>row.pass).length+' / '+after.length:missing],
  ['Resumes',String(resumes)],['Agent receipts',String(receipts.length)],['Provider attempts',attempts]]
 const findings=[...new Set([...(r?.findings??[]).map(text),...before.filter(row=>!row.pass).map(row=>text(row.name))])]
 const summary=findings.length?'Baseline mismatches · '+findings.join(', '):before.length?'No mismatches in the measured baseline.':'Waiting for baseline evidence.'
 const verification:Fields=[['Worker',run.worker?text(run.worker.kind)+' · '+(run.worker.ok?'Completed':'Failed or incomplete'):missing],
  ['Independent verification',check(v?.passed)],...Object.entries(v?.checks??{}).map(([k,val]):[string,string]=>[text(k),check(val)]),
  ['SonarQube gate',text(g?.status)]]
 for(const [k,val] of Object.entries({'Gate reason':g?.reason,Project:g?.project,Analysis:g?.analysis,'Analysis revision':g?.revision,'Analyzed at':g?.analyzedAt?stamp(g.analyzedAt):undefined,
  'Approved at':run.approval?.at?stamp(run.approval.at):undefined,Scope:r?.limit}))if(val)verification.push([k,text(val)])
 const reliability:Fields=[['Checkpoint',text(run.checkpoint?.phase)],['Completed stages',run.checkpoint?.completed.map(text).join(', ')||missing],
  ['Next stages',run.checkpoint?.next.map(text).join(', ')||missing],['Incomplete stages',run.incomplete?.map(text).join(', ')||'None listed'],
  ['Retained or reused',run.reused?.map(text).join(', ')||'None recorded'],['Recovery events',String(recovery.length)],
  ['Invocation intents',count(run.invocationIntents)],['Observed attempts',count(run.observedAttempts)],['Accounting',accounted?'Complete':unknown]]
 if(r&&r.recoveries!==resumes)reliability.push(['Report resume count',String(r.recoveries)])
 const handoffs=agents.map(a=>{
  const fields:Fields=[['State',text(a.state)],['Started',stamp(a.started)],['Completed',stamp(a.completed)],['Provider attempts',count(a.usage?.provider_request_attempts)]]
  for(const [label,value] of Object.entries({Finding:a.answer?.finding,Decision:a.answer?.decision,Reason:a.answer?.reason}))
   if(value)fields.push([label,text(value)])
  if(a.answer?.count!==undefined)fields.push(['Excess credits',String(a.answer.count)])
  return {title:text(a.name)+' → '+text(a.target),fields}
 })
 const timeline=run.history.map(e=>({event:text(e.event),at:stamp(e.at),detail:text(e.detail),recovery:events.includes(e.event)}))
 return {state,partial,identity,meta,metrics,summary,context,decision:text(r?.decision??run.agents?.find(a=>a.answer?.decision)?.answer?.decision),
  verification,reliability,handoffs,timeline,scenarios:compare(run),attention:attention(run,state,partial,unsettled),receipts:receipts.length}
}

function md(value:string){return value.replace(/[\\`*_{}[\]()<>|#!~&]/g,'\\$&')}
export function reportMarkdown(run:Run){
 const h=handover(run)
 const fields=(data:Fields)=>data.map(([k,v])=>'- **'+md(k)+'** · '+md(v)).join('\n')
 const parts=['# HookTrace · Private morning report',h.partial?'Preliminary handover':'Run handover',md(h.state)+' · '+h.meta.map(md).join(' · '),
  fields(h.identity),fields(h.metrics),'## What happened',md(h.summary),'Recorded decision · '+md(h.decision),
  '## Human attention',h.attention.map(v=>'- '+md(v)).join('\n')||'No additional actions recorded.',
  '## Scenario comparison · '+h.context,'Credits are shown as observed / expected.']
 if(h.scenarios.length)parts.push(['| Scenario | Baseline | Baseline check | After verification | After check |','|---|---|---|---|---|',
  ...h.scenarios.map(s=>'| '+[s.name,s.before,s.baseline,s.after,s.result].map(md).join(' | ')+' |')].join('\n'))
 else parts.push('No scenario records.')
 parts.push('## Agent handover')
 if(!h.receipts)parts.push('No agent receipts were recorded.')
 for(const a of h.handoffs)parts.push('### '+md(a.title),fields(a.fields))
 parts.push('## Verification',fields(h.verification),'## Recovery and checkpoints',fields(h.reliability),'## Event timeline',
  h.timeline.map(e=>'- '+[e.at,e.event,e.detail].map(md).join(' · ')).join('\n')||'No recorded events.')
 return parts.join('\n\n')+'\n'
}
