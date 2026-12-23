import {duration} from './engine.ts'
import type {Report} from './types.ts'

const md=(v:unknown)=>String(v).replace(/[\r\n]+/g,' ').replace(/[\\`*_{}[\]()<>|#!~&]/g,'\\$&')
const html=(v:unknown)=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const names={elapsedMs:'Elapsed',activeMs:'Working',scheduledMs:'Scheduled waits',waitingMs:'Waiting only for a person',idleMs:'Idle',unresolvedMs:'Any item waiting for a person, overlaps included'} as const
type Block={title:string,rows:string[][],empty:string}
function blocks(r:Report):Block[]{
 return [
  {title:'Time',rows:Object.entries(names).map(([k,label])=>[label,duration(r.metrics.time[k as keyof typeof names])]),empty:''},
  {title:'Needs your decision',rows:r.attention.proposed.map(a=>[a.severity,a.title,a.why,'Suggested step: '+a.step]),empty:'Nothing is waiting.'},
  {title:'Already done',rows:r.attention.performed.map(p=>[p.at,p.by,p.title]),empty:'No human actions recorded.'},
  {title:'Trust Ledger',rows:r.ledger.map(c=>[c.trust,c.statement,c.confidence+' confidence, '+Math.round(c.completeness*100)+'% complete','Calculated as: '+c.calculation,c.factCount+' records'+(c.facts.length?': '+c.facts.slice(0,3).join(', ')+(c.factCount>3?' …':''):'')]),empty:''},
  {title:'Night Shift Comic',rows:r.comic.map(p=>[String(p.n),p.caption]),empty:''},
  {title:'Recovery Replay',rows:r.record.recoveries.flatMap(x=>[['Recovery',x.id,x.outcome],...x.steps.map(s=>[s.at,s.text,s.fact])]),empty:'No recovery in this window.'},
  {title:'Handovers',rows:r.record.handovers.map(h=>[h.at,h.from+' → '+h.to,h.status]),empty:'No handovers recorded.'},
  {title:'Known gaps and notes',rows:[...r.record.gaps,...r.record.notes].map(x=>[x]),empty:'None.'},
  {title:'Timeline',rows:r.timeline.map(e=>[e.at,e.text,e.fact]),empty:'No records.'}]
}
const intro=(r:Report)=>[r.record.source.label,r.record.window.from+' to '+r.record.window.to]
export function markdown(r:Report){
 return ['# The Morning After','**Private report** · '+intro(r).map(md).join(' · '),'## '+md(r.summary.headline),...r.summary.sentences.map(s=>md(s.text)),
  ...blocks(r).flatMap(b=>['## '+b.title,b.rows.map(row=>'- '+row.map(md).join(' · ')).join('\n')||b.empty]),'## Integrity','SHA-256 of the report sections: `'+r.manifest.report+'`'].join('\n\n')+'\n'
}
// One file with no scripts and no external requests. Printing it gives the PDF version.
export function page(r:Report){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>The Morning After · Private</title><style>
body{max-width:820px;margin:auto;padding:5%;font:16px/1.6 system-ui;color:#1b1a18;background:#f6f5f1}h1{font:400 clamp(2.6rem,9vw,5rem)/.95 Georgia,serif;border-bottom:6px double;padding-bottom:.3em}@media(prefers-color-scheme:dark){body{color:#ece9e1;background:#151514}}h2{margin-top:2em}li{margin:.4em 0;overflow-wrap:anywhere}details{border-top:1px solid;padding:8px 0}summary{cursor:pointer;font-weight:600}@media print{body{background:#fff;color:#000;padding:0}details{break-inside:avoid}}</style></head><body>
<h1>The Morning After</h1><p>Private report · ${intro(r).map(html).join(' · ')}</p><h2>${html(r.summary.headline)}</h2>${r.summary.sentences.map(s=>'<p>'+html(s.text)+'</p>').join('')}
${blocks(r).map(b=>`<details open><summary>${html(b.title)}</summary>${b.rows.length?'<ul>'+b.rows.map(row=>'<li>'+row.map(html).join(' · ')+'</li>').join('')+'</ul>':'<p>'+html(b.empty)+'</p>'}</details>`).join('')}
<p>SHA-256 of the report sections: <code>${html(r.manifest.report)}</code></p></body></html>`
}
