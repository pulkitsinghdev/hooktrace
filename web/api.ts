// Typed client for the workspace API. Contracts are described in docs/API.md.
export class ApiError extends Error{
 constructor(message:string,readonly code:string,readonly status:number){super(message)}
}
export async function api<T=Record<string,never>>(path:string,body?:object):Promise<T>{
 let r:Response
 try{r=await fetch('/'+path,{cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-HookTrace':'workspace'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})}
 catch{throw new ApiError('HookTrace is not reachable. If it was idle, it can take a minute to wake up.','offline',0)}
 const doc=await r.json().catch(()=>({}))
 if(!r.ok)throw new ApiError(doc.error??'Request unavailable',doc.code??'unavailable',r.status)
 return doc
}
export type Role='owner'|'operator'|'viewer'
export type JobState='queued'|'sending'|'retry'|'delivered'|'dead'|'uncertain'|'approval'|'cancelled'
export type Config={accounts:'email'|'local',signup:'open'|'closed',accessCode:boolean,captcha:string|null,contact:string|null}
export type Account={login:string,spaces:{id:string,name:string,role:Role}[]}
export type Source={id:string,name:string,provider:'generic'|'github'|'stripe',suspended:boolean,enabled:boolean,created:string,previousUntil:string|null}
export type Destination={id:string,source:string,name:string|null,url:string,challenge:string,method:'dns'|'https',verified:boolean,tries:number,idempotent:boolean,checked:string|null}
export type EventRow={id:string,source:string,external:string,digest:string,created:string,kind:string|null,media:string|null,bytes:number|null,retained:boolean}
export type Job={id:string,event:string,dest:string,state:JobState,attempt:number,due:string,created:string,deadline:string,requested:string|null,approved:string|null}
export type Attempt={job:string,n:number,started:string,finished:string|null,code:number|null,ms:number|null,result:string|null,sent:boolean|null,error:string|null}
export type Incident={id:string,job:string,kind:'dead'|'uncertain'|'approval',state:'open'|'resolved',opened:string,resolved:string|null,note:string|null}
export type Overview={role:Role,workspace:{id:string,name:string,retention:number,alerts:boolean},members:{id:string,login:string,role:Role}[],invitations:{id:string,login:string,role:Role,expires:string}[],
 sources:Source[],destinations:Destination[],events:EventRow[],jobs:Job[],attempts:Attempt[],incidents:Incident[],history:{seq:number,kind:string,actor:string|null,ref:string,at:string}[]}
export type Page<T>={items:T[],next:string|null}
export type EventDetail=EventRow&{payload:{encoding:'utf8'|'base64',data:string}|null,jobs:Job[]}
export type Task={id:string,state:'proposed'|'approved'|'completed'|'uncertain'|'rejected'|'cancelled',receipts:{cause:string,agrees:boolean}[]|null}
export type IncidentDetail=Incident&{delivery:Job&{attempts:Attempt[]},event:EventRow,timeline:{at:string,kind:string,ref:string}[],tasks:Task[]}
export type Usage={today:{events:number,bytes:number,sends:number},retained:{n:number,bytes:number},limits:{eventsPerDay:number,bytesPerDay:number,payloadBytes:number,sources:number,destinations:number,members:number}}
export type Metrics={hours:number,events:number,deliveries:Partial<Record<JobState,number>>,attempts:number,delivered:number,notSent:number,p50Ms:number|null,p95Ms:number|null,queue:{waiting:number,next:string|null},openIncidents:number}
