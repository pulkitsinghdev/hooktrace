// @vitest-environment jsdom
import {act} from 'react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import type {Attempt,EventRow,Incident,Job,JobState,Overview,Role,Task} from '../web/api.ts'
import {simulate,scenarios} from '../web/simulate.ts'
import {Workspaces} from '../web/workspaces.tsx'
import {button,click,fill,has,leave,network,Refusal,section,set,settle,show,text} from './support/page.tsx'

const at='2026-12-23T10:00:00.000Z',w='/workspace/w1'
const job=(id:string,state:JobState,dest='d1'):Job=>({id,event:'e1',dest,state,attempt:1,due:at,created:at,deadline:at,requested:null,approved:null})
const event=(id:string,more:Partial<EventRow>={}):EventRow=>({id,source:'s1',external:'order-'+id,digest:'f'.repeat(64),created:at,kind:'order.paid',media:'application/json',bytes:20,retained:true,...more})
const tried:Attempt[]=[{job:'j1',n:1,started:at,finished:at,code:429,ms:12,result:'retry',sent:true,error:null},{job:'j1',n:2,started:at,finished:null,code:null,ms:null,result:null,sent:false,error:'ECONNREFUSED'}]
const incident=(id:string,kind:Incident['kind'],state:Incident['state']='open'):Incident=>({id,job:'j1',kind,state,opened:at,resolved:null,note:null})
const overview=(role:Role='owner',more:Partial<Overview>={}):Overview=>({role,workspace:{id:'w1',name:'Payments',retention:7,alerts:true},
 members:[{id:'m1',login:'me@example.com',role},{id:'m2',login:'ann@example.com',role:'viewer'}],invitations:[{id:'i1',login:'bob@example.com',role:'viewer',expires:at}],
 sources:[{id:'s1',name:'Orders',provider:'generic',suspended:false,enabled:true,created:at,previousUntil:at},{id:'s2',name:'Repo',provider:'github',suspended:true,enabled:true,created:at,previousUntil:null},{id:'s3',name:'Billing',provider:'stripe',suspended:false,enabled:false,created:at,previousUntil:null}],
 destinations:[{id:'d1',source:'s1',name:'Shop',url:'https://shop.example.com/in',challenge:'abc',method:'dns',verified:true,tries:5,idempotent:true,checked:at},{id:'d2',source:'s1',name:null,url:'https://files.example.com/in',challenge:'def',method:'https',verified:false,tries:3,idempotent:false,checked:null}],
 events:[],jobs:[],attempts:[],incidents:[],history:[{seq:3,kind:'source added',actor:'m1',ref:'s1',at},{seq:2,kind:'left',actor:'gone',ref:'',at},{seq:1,kind:'retention applied',actor:null,ref:'',at}],...more})
const config={accounts:'email',signup:'open',accessCode:false,captcha:null,contact:null}
const spaces=[{id:'w1',name:'Payments',role:'owner'},{id:'w2',name:'Second',role:'viewer'}]
const usage={today:{events:3,bytes:2048,sends:4},retained:{n:3,bytes:500},limits:{eventsPerDay:1000,bytesPerDay:5242880,payloadBytes:65536,sources:10,destinations:10,members:10}}
const metrics={hours:24,events:7,deliveries:{},attempts:8,delivered:6,notSent:0,p50Ms:12.4,p95Ms:30,queue:{waiting:1,next:null},openIncidents:2}
const signedIn=(more:Record<string,unknown>={},role:Role='owner')=>network({'GET /config':config,'GET /workspace':{login:'me@example.com',spaces},['GET '+w]:overview(role),['GET '+w+'/metrics']:metrics,['GET '+w+'/usage']:usage,['GET '+w+'/events']:{items:[],next:null},['GET '+w+'/incidents']:{items:[],next:null},['GET '+w+'/jobs']:{items:[],next:null},...more})
const open=async(tab:string,more:Record<string,unknown>={},role:Role='owner')=>{const n=signedIn(more,role);await show(<Workspaces/>);await click(tab);return n}
let answers:string[],agree:boolean,warned:ReturnType<typeof vi.spyOn>
beforeEach(()=>{
 answers=[];agree=true;history.replaceState(null,'','/')
 vi.stubGlobal('confirm',(q:string)=>{answers.push(q);return agree});vi.stubGlobal('scrollTo',vi.fn())
 warned=vi.spyOn(console,'error').mockImplementation(()=>{})
})
afterEach(async()=>{await leave();expect(warned.mock.calls).toEqual([]);vi.unstubAllGlobals();vi.restoreAllMocks()})

const credited=()=>{const f=document.querySelector('footer')!;expect(f.querySelector('p')?.textContent).toBe('Made with ❤️ by Pulkit Singh');expect(f.querySelector('p a')?.getAttribute('href')).toBe('https://github.com/pulkitsinghdev')}
it('explains an unreachable service, tries again and then asks for a sign-in',async()=>{
 history.replaceState(null,'','/#sign-in');vi.stubGlobal('fetch',vi.fn(async()=>{throw TypeError('offline')}))
 await show(<Workspaces/>)
 expect(text()).toContain('HookTrace is not reachable');expect(text()).toContain('can take a minute to wake up')
 network({'GET /config':config,'GET /workspace':new Refusal(401,{error:'Sign in required',code:'sign_in'})})
 await click('Try again');expect(has('Sign in')).toBe(true)
})
it('shows a server failure that is not a missing session',async()=>{
 network({'GET /config':config,'GET /workspace':new Refusal(500,'not json')})
 await show(<Workspaces/>);expect(document.querySelector('[role=alert]')?.textContent).toBe('Request unavailable')
})
it('lists events, loads older ones, opens a payload on request, sends it and deletes it',async()=>{
 const n=signedIn({['GET '+w+'/events?limit=25']:{items:[event('e1')],next:'a b'},['GET '+w+'/events?limit=25&before=a%20b']:{items:[event('e0',{source:'gone',kind:null,bytes:null,retained:false}),event('big',{bytes:2097152})],next:null},
  ['GET '+w+'/events/e1']:{...event('e1'),payload:{encoding:'utf8',data:'{"paid":true}'},jobs:[]},['GET '+w+'/events/e0']:{...event('e0'),retained:false,payload:null,jobs:[job('j1','delivered'),job('j2','dead','gone')]},
  ['POST '+w+'/deliver']:{id:'j9'},['POST '+w+'/erase']:{id:'e1'}})
 await show(<Workspaces/>)
 for(const s of ['Events, 24 h7','Median response12 ms'])expect(text()).toContain(s)
 await click('Event inbox');expect(location.hash).toBe('#inbox');for(const s of ['order-e1','Orders · order.paid','20 B'])expect(text()).toContain(s)
 expect(text()).not.toContain('{"paid":true}');expect(n.calls.some(c=>c.path===w+'/events/e1')).toBe(false)
 await click('Load older');for(const s of ['Deleted source · no type','size unknown','2.0 MB','payload deleted'])expect(text()).toContain(s)
 await click('View deliveries');expect(text()).toContain('delivered · Shop · 1 attempts');expect(text()).toContain('dead · a deleted destination')
 await click('View payload and deliveries');expect(document.querySelector('.payload')?.textContent).toMatch(/paid.*true/s);await click('Raw');expect(text()).toContain('{"paid":true}');expect(text()).toContain('No delivery for this event.')
 expect(has('Send to https://files.example.com/in')).toBe(false)
 await click('Send to Shop');expect(n.sent(w+'/deliver')).toEqual([{event:'e1',destination:'d1'}]);expect(text()).toContain('Saved.')
 agree=false;await click('Delete payload');expect(n.sent(w+'/erase')).toEqual([])
 agree=true;await click('Delete payload');expect(n.sent(w+'/erase')).toEqual([{id:'e1'}]);expect(answers).toEqual(['Delete payload?','Delete payload?'])
})
it('reports a refused detail and a refused list',async()=>{
 const n=signedIn({['GET '+w+'/events']:{items:[event('e1')],next:'x'},['GET '+w+'/events/e1']:new Refusal(403,{error:'Insufficient permission',code:'forbidden'})})
 await show(<Workspaces/>);await click('Event inbox');await click('View payload and deliveries');expect(text()).toContain('Insufficient permission')
 n.routes['GET '+w+'/events']=new Refusal(429,{error:'Too many requests',code:'limit'});await click('Load older');expect(document.querySelector('[role=alert]')?.textContent).toBe('Too many requests')
 await click('Refresh');expect(text()).toContain('Too many requests')
})
it('guides an empty workspace to its first source and shows the new secret once',async()=>{
 const n=signedIn({['GET '+w]:overview('owner',{sources:[],destinations:[]}),['GET '+w+'/metrics']:{...metrics,p50Ms:null},['POST '+w+'/source']:{id:'s9',endpoint:'https://x.example/hooks/s9',secret:'generated-value'}})
 await show(<Workspaces/>);expect(text()).toContain('none yet');expect(text()).toContain('Set up this workspace');await click('Event inbox');await click('Open sources');expect(text()).toContain('No source yet.')
 const form=section('Add a source');await fill(form,{name:'Orders',provider:'github'});await click('Add source',form)
 expect(n.sent(w+'/source')).toEqual([{name:'Orders',provider:'github'}]);expect(text()).toContain('Save this now. It is shown once.');expect(text()).toContain('generated-value')
 const write=vi.fn(async()=>{});Object.defineProperty(navigator,'clipboard',{value:{writeText:write},configurable:true})
 await click('Copy',section('Save this now'));expect(write).toHaveBeenCalledWith('https://x.example/hooks/s9');expect(has('Copied')).toBe(true)
 await click('I saved it');expect(text()).not.toContain('generated-value')
 n.routes['POST '+w+'/source']={id:'s8',next:'secret'};await fill(section('Add a source'),{name:'Billing',provider:'stripe'});await click('Add source');expect(text()).toContain('Create the endpoint at the provider')
 await click('Destinations');expect(text()).toContain('No destination yet.');expect(text()).toContain('Add a source first.')
})
it('manages source secrets with the exact request each control describes',async()=>{
 const n=await open('Sources',Object.fromEntries(['rotate','revoke','source-edit','source-delete','secret'].map(k=>['POST '+w+'/'+k,{id:'s1'}])))
 for(const s of ['Orders · generic · Enabled','Repo · github · Suspended','Billing · stripe · No secret','content type application/json','The previous secret also works until'])expect(text()).toContain(s)
 const one=()=>section('Orders · generic')
 await click('New secret, keep old for 24 hours',one());await click('New secret, stop old now',one());expect(n.sent(w+'/rotate')).toEqual([{id:'s1',grace:true},{id:'s1'}])
 await click('Revoke secret',one());expect(n.sent(w+'/revoke')).toEqual([{id:'s1'}])
 await click('Suspend',one());await click('Resume',section('Repo · github'));expect(n.sent(w+'/source-edit')).toEqual([{id:'s1',suspended:true},{id:'s2',suspended:false}])
 await click('Delete source',one());expect(answers.at(-1)).toContain('cancel waiting deliveries');expect(n.sent(w+'/source-delete')).toEqual([{id:'s1'}])
 const stripe=section('Billing · stripe');await fill(stripe,{secret:'wrong'});await click('Save secret',stripe);expect(n.sent(w+'/secret')).toEqual([])
 await fill(stripe,{secret:'whsec_test',grace:true});await click('Save secret',stripe);expect(n.sent(w+'/secret')).toEqual([{id:'s3',secret:'whsec_test',grace:true}])
})
it('shows each ownership proof and changes destinations',async()=>{
 const n=await open('Destinations',Object.fromEntries(['verify','pause','destination-edit','destination-rotate','destination-delete','destination'].map(k=>['POST '+w+'/'+k,{id:'d1'}])))
 for(const s of ['Shop · Verified','receiver handles repeats','_hooktrace.shop.example.com','hooktrace=abc','files.example.com · Paused until verified','https://files.example.com/.well-known/hooktrace.txt','hooktrace=def'])expect(text()).toContain(s)
 const shop=()=>section('Shop · Verified'),files=()=>section('files.example.com')
 await click('Pause',shop());await click('Check ownership and enable',files());expect(n.sent(w+'/pause')).toEqual([{id:'d1'}]);expect(n.sent(w+'/verify')).toEqual([{id:'d2'}])
 await click('Prove with a file instead',shop());await click('Prove with DNS instead',files());expect(n.sent(w+'/destination-edit')).toEqual([{id:'d1',method:'https'},{id:'d2',method:'dns'}])
 await click('New signing secret',shop());await click('Delete destination',shop());expect(n.sent(w+'/destination-delete')).toEqual([{id:'d1'}])
 const form=section('Add a destination');await fill(form,{url:'http://plain.example.com'});await click('Add destination',form);expect(n.sent(w+'/destination')).toEqual([])
 await fill(form,{source:'s2',url:'https://new.example.com/in',method:'https',tries:'4',idempotent:true});await click('Add destination',form)
 expect(n.sent(w+'/destination')).toEqual([{source:'s2',url:'https://new.example.com/in',method:'https',tries:'4',idempotent:true}])
})
it('keeps the page and shows the reason when an action is refused, and signs out on a lost session',async()=>{
 const n=await open('Destinations',{['POST '+w+'/verify']:new Refusal(422,{error:'The proof was not found',code:'unproven'})})
 await click('Check ownership and enable');expect(text()).toContain('The proof was not found');expect(has('Check ownership and enable')).toBe(true)
 n.routes['POST '+w+'/verify']=new Refusal(401,{error:'Sign in required',code:'sign_in'});await click('Check ownership and enable');expect(has('Sign in')).toBe(true)
})
it('warns before a possible repeat, and lets an owner decide on requested replays',async()=>{
 const states:JobState[]=['uncertain','dead','retry','approval','delivered','queued','sending','cancelled']
 const n=await open('Deliveries',{['GET '+w+'/jobs']:{items:states.map(s=>job('j-'+s,s)),next:null},['GET '+w+'/jobs/j-uncertain']:{...job('j1','uncertain'),attempts:tried},['GET '+w+'/jobs/j-dead']:{...job('j2','dead'),attempts:[]},
  ...Object.fromEntries(['replay','cancel','approve','reject'].map(k=>['POST '+w+'/'+k,{id:'j'}]))})
 const row=(s:string)=>[...document.querySelectorAll('details')].find(d=>d.querySelector('summary b')?.textContent===s)!
 expect(row('retry').textContent).toContain('Next attempt 2026-12-23 10:00:00 UTC')
 await click('View attempts',row('uncertain'));for(const s of ['429','12 ms','in progress, nothing sent (ECONNREFUSED)','unknown'])expect(row('uncertain').textContent).toContain(s)
 await click('View attempts',row('dead'));expect(row('dead').textContent).toContain('No attempt yet.')
 await click('Replay',row('uncertain'));expect(answers.at(-1)).toContain('may already have processed');expect(n.sent(w+'/replay')).toEqual([{id:'j-uncertain',acknowledge:true}])
 await click('Replay',row('dead'));expect(answers.at(-1)).toBe('Send this event again?')
 await click('Cancel delivery',row('queued'));await click('Approve replay',row('approval'));await click('Reject',row('approval'))
 expect([n.sent(w+'/cancel'),n.sent(w+'/approve'),n.sent(w+'/reject')]).toEqual([[{id:'j-queued'}],[{id:'j-approval'}],[{id:'j-approval'}]])
 expect([...row('sending').querySelectorAll('button')].map(b=>b.textContent)).toEqual(['View attempts'])
 const filter=section('Delivery history').querySelector('select')!;await set(filter,'dead');expect(n.calls.at(-1)!.path).toBe(w+'/jobs?state=dead&limit=25')
 await set(filter,'');expect(n.calls.at(-1)!.path).toBe(w+'/jobs?limit=25')
 await click('Incidents');expect(text()).toContain('No incidents.')
})
it('opens an incident, asks for a diagnosis and records the resolution',async()=>{
 const detail={...incident('n1','dead'),delivery:{...job('j1','dead'),attempts:tried},event:event('e1'),timeline:[{at,kind:'opened',ref:''}],tasks:[] as Task[]}
 const n=await open('Incidents',{['GET '+w+'/incidents']:{items:[incident('n1','dead'),incident('n2','approval','resolved')],next:null},['GET '+w+'/incidents/n1']:detail,['GET '+w+'/incidents/n2']:{...detail,state:'resolved',note:'Fixed the receiver'},
  ['POST '+w+'/diagnose']:{id:'t1'},['POST '+w+'/resolve']:{id:'n1'}})
 expect(text()).toContain('waiting for approval resolved');await click('Open incident')
 expect(text()).toContain('Delivery stopped. Check the response');expect(text()).toContain('2026-12-23 10:00:00 UTC · opened')
 await click('Ask for a diagnosis');expect(n.sent(w+'/diagnose')).toEqual([{id:'n1'}])
 await click('Open incident');await fill(document,{note:'Receiver restarted'});await click('Mark resolved');expect(n.sent(w+'/resolve')).toEqual([{note:'Receiver restarted',id:'n1'}])
 await click('Open incident',document.querySelectorAll('details')[1]);expect(text()).toContain('Fixed the receiver')
})
it('runs the diagnosis task by hand: approve, download, upload and reject',async()=>{
 const tasks:Task[]=[{id:'t1',state:'proposed',receipts:null},{id:'t2',state:'approved',receipts:[]},{id:'t3',state:'completed',receipts:[{cause:'receiver-rejected',agrees:true}]},{id:'t4',state:'completed',receipts:[{cause:'outcome-uncertain',agrees:false}]}]
 const n=await open('Incidents',{['GET '+w+'/incidents']:{items:[incident('n1','uncertain')],next:null},['GET '+w+'/incidents/n1']:{...incident('n1','uncertain'),delivery:{...job('j1','uncertain'),attempts:[]},event:event('e1'),timeline:[],tasks},
  ['GET '+w+'/tasks/t2']:{id:'t2'},...Object.fromEntries(['task-approve','task-reject','task-receipt'].map(k=>['POST '+w+'/'+k,{id:'t'}]))})
 const saved=vi.fn(()=>'blob:x');Object.assign(URL,{createObjectURL:saved,revokeObjectURL:vi.fn()});vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{})
 await click('Open incident');expect(text()).toContain('receiver-rejected · agrees with the rules');expect(text()).toContain('outcome-uncertain · disagrees with the rules');expect(has('Ask for a diagnosis')).toBe(false)
 await click('Download task');expect(saved).toHaveBeenCalledTimes(1)
 n.routes['GET '+w+'/tasks/t2']=new Refusal(409,{error:'The task changed',code:'state'});await click('Download task');expect(text()).toContain('The task changed')
 const upload=async(body:string)=>{const input=document.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[{text:async()=>body}],configurable:true});await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}))});await settle()}
 await upload('not json');expect(text()).toContain('That file is not a receipt.');expect(n.sent(w+'/task-receipt')).toEqual([])
 await upload('{"cause":"receiver-rejected"}');expect(n.sent(w+'/task-receipt')).toEqual([{id:'t2',receipt:{cause:'receiver-rejected'}}])
 await click('Open incident');await click('Approve diagnosis');await click('Open incident');await click('Reject diagnosis');expect([n.sent(w+'/task-approve'),n.sent(w+'/task-reject')]).toEqual([[{id:'t1'}],[{id:'t1'}]])
})
it('builds the morning report for the chosen window and explains a failure',async()=>{
 const n=await open('The Morning After',{['GET '+w+'/report']:simulate(scenarios.map(s=>s.id))})
 expect(text()).toContain('THE MORNING AFTER');await click('Check integrity');expect(text()).toContain('Every section matches the manifest')
 await set(document.querySelector('main section select')!,'168');expect(n.calls.at(-1)!.path).toBe(w+'/report?hours=168')
 n.routes['GET '+w+'/report']=new Refusal(413,{error:'Choose a shorter window',code:'too_large'});await click('Build again');expect(text()).toContain('Choose a shorter window');expect(text()).not.toContain('Trust Ledger')
})
it('changes settings, members and invitations',async()=>{
 const n=await open('Settings',{...Object.fromEntries(['settings','member','uninvite'].map(k=>['POST '+w+'/'+k,{id:'x'}])),['POST '+w+'/invite']:{id:'i2',link:'https://x.example/#invite=1',emailed:false},'POST /workspace/feedback':{ok:true},'POST /workspace/account/password':{ok:true}})
 for(const s of ['3 of 1000 events · 2 KB of 5.0 MB · 4 sends','bob@example.com · invited as viewer','me@example.com · source added','Former member · left','HookTrace · retention applied'])expect(text()).toContain(s)
 await fill(section('Workspace settings'),{name:'Renamed',retention:'14',alerts:false});await click('Save settings');expect(n.sent(w+'/settings')).toEqual([{name:'Renamed',retention:'14',alerts:false}])
 await click('Make operator');await click('Remove');agree=false;await click('Remove');agree=true
 expect(n.sent(w+'/member')).toEqual([{login:'ann@example.com',role:'operator'},{login:'ann@example.com',role:'remove'}]);expect(answers).toContain('Remove ann@example.com?')
 await click('Withdraw invitation');expect(n.sent(w+'/uninvite')).toEqual([{id:'i1'}])
 await fill(section('Members'),{login:'cat@example.com',role:'operator'});await click('Invite');expect(n.sent(w+'/invite')).toEqual([{login:'cat@example.com',role:'operator'}]);expect(text()).toContain('No email was sent, so share the link yourself');expect(text()).toContain('Invitation link, valid for three days')
 await fill(section('Send feedback'),{message:'Works well'});await click('Send');expect(n.sent('/workspace/feedback')).toEqual([{message:'Works well'}])
 await fill(section('Your account'),{current:'the old passphrase',password:'the new passphrase'});await click('Change password');expect(n.sent('/workspace/account/password')).toEqual([{current:'the old passphrase',password:'the new passphrase'}])
})
it('creates a workspace, switches between them and deletes one after its name is typed',async()=>{
 const made=overview('owner',{workspace:{id:'w3',name:'Staging',retention:7,alerts:false},sources:[],destinations:[]}),n=await open('Settings',{'POST /workspace':{id:'w3'},'GET /workspace/w3':made,'GET /workspace/w2':overview('viewer'),['POST '+w+'/delete']:{id:'w1'}})
 const remove=section('Delete workspace');expect(remove.textContent).toContain('Type Payments to confirm');await fill(remove,{name:'Payments'});await click('Delete workspace',remove);expect(n.sent(w+'/delete')).toEqual([{name:'Payments'}])
 await set(document.querySelector('select[aria-label=Workspace]')!,'w2');expect(text()).toContain('Real events · viewer')
 n.routes['GET /workspace']={login:'me@example.com',spaces:[...spaces,{id:'w3',name:'Staging',role:'owner'}]}
 const form=button('Create workspace').closest('form')!;await fill(form,{name:'Staging'});await click('Create workspace');expect(n.sent('/workspace')).toEqual([{name:'Staging'}]);expect(document.querySelector('h1')?.textContent).toBe('Sources')
})
it('offers account export and deletion without a workspace',async()=>{
 const n=await open('Settings',{'GET /workspace':{login:'me@example.com',spaces:[]},'POST /workspace/account/delete':{ok:true}})
 expect(text()).toContain('No workspace');expect(text()).toContain('Create your first workspace');expect(document.querySelector('a[href="/workspace/account/export"]')).toBeTruthy()
 const form=section('Your account').querySelectorAll('form')[1];await fill(form,{password:'a long passphrase'});agree=false;await click('Delete account');expect(n.sent('/workspace/account/delete')).toEqual([])
 agree=true;await click('Delete account');expect(n.sent('/workspace/account/delete')).toEqual([{password:'a long passphrase'}]);expect(has('Sign in')).toBe(true)
})
it('hides every owner control from a viewer, who can leave and sign out',async()=>{
 const n=await open('Sources',{['GET '+w+'/jobs']:{items:[job('j1','dead')],next:null},['GET '+w+'/events']:{items:[event('e1')],next:null},['POST '+w+'/leave']:{id:'w1'},'POST /workspace/logout':{ok:true}},'viewer')
 for(const name of ['Revoke secret','Add source'])expect(has(name)).toBe(false)
 await click('Destinations');for(const name of ['Pause','Add destination'])expect(has(name)).toBe(false)
 await click('Deliveries');expect(text()).toContain('Shop');for(const name of ['Replay','Request replay','Cancel delivery'])expect(has(name)).toBe(false);await click('Incidents');expect(has('Replay')).toBe(false);await click('Event inbox');expect(has('Delete payload')).toBe(false);expect(has('View deliveries')).toBe(true)
 await click('Settings');for(const name of ['Save settings','Invite','Delete workspace'])expect(has(name)).toBe(false)
 agree=false;await click('Leave workspace');expect(n.sent(w+'/leave')).toEqual([]);agree=true;await click('Leave workspace');expect(n.sent(w+'/leave')).toEqual([{}])
 await click('Sign out · me@example.com');expect(has('Sign in')).toBe(true)
})
it('lets an operator request a replay but not approve one',async()=>{
 await open('Deliveries',{['GET '+w+'/jobs']:{items:[job('j1','dead'),job('j2','approval')],next:null}},'operator')
 expect(has('Request replay')).toBe(true);expect(has('Cancel delivery')).toBe(true);expect(has('Approve replay')).toBe(false)
})
it('reads an invitation link, clears it from the address bar, and accepts or ignores it',async()=>{
 history.replaceState(null,'','/#invite=token-1');const n=signedIn({'POST /workspace/accept':{id:'w2'},'GET /workspace/w2':overview('viewer')})
 await show(<Workspaces/>);expect(location.hash).toBe('');expect(text()).toContain('You have an invitation')
 await click('Join workspace');expect(n.sent('/workspace/accept')).toEqual([{token:'token-1'}]);expect(text()).not.toContain('You have an invitation');expect(text()).toContain('Real events · viewer')
 history.replaceState(null,'','/#invite=token-2');await show(<Workspaces/>);await click('Ignore');expect(text()).not.toContain('You have an invitation')
})
it.each([['play','Synthetic data'],['showcase','PUBLIC SUMMARY'],['docs','Send the first signed request'],['guide','Keep signing secrets safe'],['team','Pulkit Singh'],['home','Every webhook deserves a trace'],['status','This is a free beta'],['privacy','What is stored'],['terms','Beta terms'],['acceptable-use','Acceptable use'],['security','Report a vulnerability']])('opens the public page %s without an account',async(id,words)=>{
 network({'GET /config':{...config,contact:id==='terms'?'https://contact.example':'help@example.com'},'GET /workspace':new Refusal(401,{error:'Sign in required',code:'sign_in'})})
 history.replaceState(null,'','/#sign-in');await show(<Workspaces/>);expect(has('Sign in')).toBe(true)
 history.replaceState(null,'','/#'+id);await act(async()=>{dispatchEvent(new HashChangeEvent('hashchange'))});expect(text()).toContain(words);expect(has('Sign in')).toBe(false);credited()
 if(id==='play'){await set(document.querySelector('input[type=checkbox]')!,false);await set(document.querySelector('input[type=checkbox]')!,true);expect(text()).toContain('SIMULATED')}
})
it('opens on the public home page, and asks for a sign-in on a workspace address',async()=>{
 network({'GET /config':config,'GET /workspace':new Refusal(401,{error:'Sign in required',code:'sign_in'})})
 await show(<Workspaces/>);expect(document.querySelector('h1')?.textContent).toContain('Every failure deserves an answer');credited()
 history.replaceState(null,'','/#deliveries');await show(<Workspaces/>);expect(has('Sign in')).toBe(true);credited()
 history.replaceState(null,'','/#register');await show(<Workspaces/>);expect(has('Register')).toBe(true)
 history.replaceState(null,'','/#nowhere');await show(<Workspaces/>);expect(text()).toContain('This page does not exist');credited()
})
it('credits the author on every workspace page and keeps each page at its own address',async()=>{
 signedIn({['GET '+w+'/tasks']:[],['GET '+w+'/report']:simulate(['timeout'])});await show(<Workspaces/>)
 for(const [name,slug] of [['Event inbox','inbox'],['Deliveries','deliveries'],['Incidents','incidents'],['Agent activity','agents'],['The Morning After','morning'],['Sources','sources'],['Destinations','destinations'],['Settings','settings'],['Overview','overview']]){await click(name);expect(location.hash).toBe('#'+slug);expect(document.querySelector('h1')?.textContent).toBe(name);credited()}
 history.replaceState(null,'','/#sources');await act(async()=>{dispatchEvent(new HashChangeEvent('hashchange'))});expect(document.querySelector('h1')?.textContent).toBe('Sources')
})
it('shows agent tasks from stored records and maps the figure only to what is happening',async()=>{
 const row=(id:string,state:string,more={})=>({id,incident:'n-'+id,kind:'dead',state,cause:null,agrees:null,created:at,approved:false,ended:null,...more})
 const bundle={id:'t1',digest:'d'.repeat(64),suggestion:'Fix the receiver',created:at,ended:null,evidence:{facts:{kind:'dead',provider:'generic',triesAllowed:3,receiverDeclaredIdempotent:false,attempts:[{n:1,code:404,result:'dead',sent:true,error:null,ms:9},{n:2,code:null,result:null,sent:false,error:'x',ms:null}]},assessment:{cause:'receiver-rejected',basis:'HTTP 404.'}},boundary:{runs:'r',model:'local-model',maximumModelRequests:1,tools:'none',automaticActions:'none'},verification:'no later attempt'}
 const n=await open('Agent activity',{['GET '+w]:overview('owner',{incidents:[incident('n9','uncertain')]}),['GET '+w+'/tasks']:[row('t1','proposed'),row('t2','approved',{approved:true}),row('t3','completed',{cause:'receiver-rejected',agrees:true,approved:true,ended:at})],['GET '+w+'/tasks/t1']:bundle,['GET '+w+'/tasks/t2']:bundle,...Object.fromEntries(['task-approve','task-reject','task-receipt','diagnose'].map(k=>['POST '+w+'/'+k,{id:'t'}]))})
 const pose=()=>document.querySelector('.figure')!.getAttribute('aria-label')
 expect(pose()).toBe('Agent status: Paused');for(const s of ['Waiting for an owner to approve','cannot see that run while it happens','Suggested cause: receiver rejected','not received'])expect(text()).toContain(s)
 await click('View evidence');for(const s of ['HTTP 404.','Attempt 1: dead, HTTP 404, data sent, 9 ms','Attempt 2: no result, HTTP none, nothing sent','Fix the receiver','local-model'])expect(text()).toContain(s)
 const saved=vi.fn(()=>'blob:x');Object.assign(URL,{createObjectURL:saved,revokeObjectURL:vi.fn()});vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});await click('Download task file');expect(saved).toHaveBeenCalledTimes(1)
 const upload=async(body:string)=>{const input=document.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[{text:async()=>body}],configurable:true});await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}))});await settle()}
 await upload('nope');expect(text()).toContain('That file is not a receipt.');expect(pose()).toBe('Agent status: Error')
 await upload('{"a":1}');expect(n.sent(w+'/task-receipt')).toEqual([{id:'t2',receipt:{a:1}}])
 await click('Collect evidence and ask');expect(n.sent(w+'/diagnose')).toEqual([{id:'n9'}])
 await click('Approve task');await click('Reject task');expect([n.sent(w+'/task-approve'),n.sent(w+'/task-reject')]).toEqual([[{id:'t1'}],[{id:'t1'}]])
 n.routes['GET '+w+'/tasks/t1']=new Refusal(404,{error:'Not found',code:'x'});await click('View evidence');expect(text()).toContain('Not found')
 n.routes['GET '+w+'/tasks']=[];await click('Refresh');expect(pose()).toBe('Agent status: Idle');expect(text()).toContain('No agent task yet.')
 n.routes['GET '+w+'/tasks']=new Refusal(500,{error:'Tasks unavailable',code:'x'});await click('Refresh');expect(text()).toContain('Tasks unavailable')
})
