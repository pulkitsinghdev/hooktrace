import {one,requireThat,type Database,type DB} from './store.ts'

export type Limits={accounts:number,spaces:number,members:number,sources:number,destinations:number,eventsPerDay:number,bytesPerDay:number,totalEventsPerDay:number,storageBytes:number,payloadBytes:number}
export const defaults:Limits={accounts:200,spaces:3,members:10,sources:10,destinations:10,eventsPerDay:1000,bytesPerDay:5_000_000,totalEventsPerDay:20000,storageBytes:700_000_000,payloadBytes:65536}
// Counts in memory for one process. Durable daily quotas live in the database.
export function limiter(max:number,seconds=60,size=5000){
 const buckets=new Map<string,number>()
 let until=0
 const roll=()=>{if(Date.now()>=until){buckets.clear();until=Date.now()+seconds*1000}}
 const take=(key:string)=>{
  roll()
  const n=buckets.get(key)??0
  requireThat(n<max&&(n>0||buckets.size<size),429,'Rate limit reached. Try again shortly.','rate_limited')
  buckets.set(key,n+1)
 }
 const check=(key:string)=>{roll();requireThat((buckets.get(key)??0)<max,429,'Rate limit reached. Try again shortly.','rate_limited')}
 return Object.assign(take,{check})
}
// Service-wide totals are read at most once a minute. New work stops before the free allowance is reached.
export function capacity(db:Database,limits:Limits){
 let at=0,current={accounts:0,events:0,bytes:0}
 const read=async()=>{
  if(Date.now()-at>60000){
   const r=(await db.tx({},t=>one(t,'select * from ht_capacity()')))!
   current={accounts:Number(r.accounts),events:Number(r.events),bytes:Number(r.bytes)};at=Date.now()
  }
  return current
 }
 return {read,
  async signup(){
   const c=await read()
   requireThat(c.accounts<limits.accounts&&c.bytes<limits.storageBytes,503,'The beta is full. Try again later.','beta_full')
   at=0
  },
  async event(){
   const c=await read()
   requireThat(c.events<limits.totalEventsPerDay&&c.bytes<limits.storageBytes,503,'The service is at its daily capacity. Send this event again later.','service_capacity')
  }}
}
export async function countEvent(t:DB,space:string,bytes:number,limits:Limits){
 requireThat(bytes<=limits.bytesPerDay&&await one(t,`insert into ht_usage(space,events,bytes) values($1,1,$2) on conflict(space,day) do update set events=ht_usage.events+1,bytes=ht_usage.bytes+$2
  where ht_usage.events<$3 and ht_usage.bytes+$2<=$4 returning events`,space,bytes,limits.eventsPerDay,limits.bytesPerDay),429,'Daily workspace quota reached. It resets at 00:00 UTC.','workspace_quota')
}
