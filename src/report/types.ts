// The report contract. Documented in docs/REPORT-API.md. Times are ISO 8601 UTC and durations are whole milliseconds.
export type SourceKind='cloud-workspace'|'local-workspace'|'local-archive'|'playground'
export type Trust='VERIFIED'|'DERIVED'|'UNCERTAIN'|'UNVERIFIED'
export type FactType='event'|'attempt'|'history'|'incident'|'task'|'receipt'|'checkpoint'|'cycle'|'window'
// One recorded item. proof names what was rechecked for this report, if anything.
export type Fact={id:string,type:FactType,at:string,end?:string,subject?:string,label:string,detail:Record<string,string|number|boolean|null>,proof?:'digest matched'|'receipt recorded'|'source file hash matched'|'signature checked at receipt',digest:string}
export type SpanKind='active'|'scheduled'|'waiting'
export type Span={kind:SpanKind,start:string,end:string,fact:string}
export type Outcome='successful'|'failed'|'uncertain'|'pending'|'cancelled'
export type Execution={id:string,outcome:Outcome,recovered:boolean,facts:string[]}
export type Handover={at:string,from:string,to:string,status:string,facts:string[]}
export type Recovery={id:string,subject:string,outcome:Outcome,steps:{at:string,text:string,fact:string}[]}
export type Action={id:string,severity:'high'|'medium'|'low',title:string,why:string,step:string,facts:string[]}
export type Performed={at:string,by:string,title:string,facts:string[]}
// Everything a report is computed from. The same record always builds the same report.
export type Record_={source:{kind:SourceKind,label:string},window:{from:string,to:string},noun:{one:string,many:string},gaps:string[],
 facts:Fact[],spans:Span[],executions:Execution[],handovers:Handover[],recoveries:Recovery[],proposed:Action[],performed:Performed[],notes:string[]}
export type Metrics={time:{elapsedMs:number,activeMs:number,scheduledMs:number,waitingMs:number,unresolvedMs:number,idleMs:number},
 counts:{executions:number,successful:number,failed:number,uncertain:number,pending:number,cancelled:number,recovered:number,received:number,duplicates:number,refused:number,attempts:number}}
export type Claim={id:string,statement:string,trust:Trust,confidence:'high'|'medium'|'low',completeness:number,calculation:string,value:number|string|null,facts:string[],factCount:number}
export type Scene='arrivals'|'delivery'|'duplicate'|'refused'|'retry'|'dead-letter'|'uncertain'|'interrupted'|'recovery'|'handover'|'diagnosis'|'quiet'|'shift-end'
export type Panel={n:number,scene:Scene,at:string|null,caption:string,claim:string,facts:string[]}
export type Report={version:1,record:Record_,summary:{headline:string,sentences:{text:string,claim:string}[]},metrics:Metrics,ledger:Claim[],timeline:{at:string,type:FactType,text:string,fact:string}[],
 comic:Panel[],attention:{proposed:Action[],performed:Performed[]},briefing:{text:string,claims:string[]}[],manifest:Manifest}
export type Manifest={algorithm:'SHA-256',encoding:'sorted-key compact JSON, UTF-8',sections:Record<string,string>,facts:{id:string,digest:string}[],report:string}
export type PublicReport={version:1,kind:'public',source:{kind:SourceKind,label:string},metrics:Metrics,completeness:'complete'|'has gaps',ledger:{statement:string,trust:Trust,confidence:string,calculation:string}[],comic:{n:number,scene:Scene,caption:string}[],
 recoveries:{outcome:Outcome,steps:number}[],attention:{open:number,performed:number},digest:string}
