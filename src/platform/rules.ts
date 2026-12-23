import type {Cause} from './causes.ts'

// Delivery rules without any server dependency. The worker and the browser playground share them.
// Seconds to wait after attempt n: 30 s, 2 min, 10 min, then 30 min, plus up to a quarter more.
export const backoff=(n:number,random=Math.random)=>Math.round(([30,120,600][n-1]??1800)*(1+random()/4))
// The receiver declined these before acting. Any other server error may follow a partial effect.
const declined=[408,429]
export type Outcome={state:'delivered'|'retry'|'dead'|'uncertain',sent:boolean,status:number}
// idempotent records the owner's statement that the receiver deduplicates by Idempotency-Key.
export function decide(input:{status:number,sent:boolean,n:number,tries:number,idempotent:boolean}):Outcome['state']{
 const {status,sent,n,tries,idempotent}=input
 if(status>=200&&status<300)return 'delivered'
 const safe=!sent||declined.includes(status)
 const ambiguous=!safe&&(!status||status>=500)
 if(safe||ambiguous&&idempotent)return n<tries?'retry':ambiguous?'uncertain':'dead'
 return ambiguous?'uncertain':'dead'
}
// The likely cause of the last attempt, from its status and whether any data left.
export function assessCode({status,sent,ownership=true}:{status:number,sent:boolean,ownership?:boolean}):Cause{
 if(!ownership)return 'ownership-lapsed'
 if(!sent)return 'receiver-unreachable'
 return declined.includes(status)?'receiver-throttling':status&&status<500?'receiver-rejected':'outcome-uncertain'
}
