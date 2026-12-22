import {fork} from 'node:child_process'
import {randomBytes,createHmac} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {names,grade} from './policy.mjs'

const childFile=fileURLToPath(new URL('../sample/receiver.ts',import.meta.url))
function balance(file:string){
 const db=new DatabaseSync(file,{readOnly:true})
 try{return Number(db.prepare('SELECT coalesce(sum(units),0) AS n FROM credits').get()?.n)}
 finally{db.close()}
}
async function measure(name:string,sql:string,retryDelayMs:number){
 const started=new Date().toISOString()
 const deliveries:{at:string,id:string,bytes:number,status:number}[]=[]

 const dir=mkdtempSync(join(tmpdir(),'hooktrace-'))
 const file=join(dir,'ledger.sqlite')
 const key=randomBytes(32)
 const timeline:string[]=[]
 const codes:number[]=[]
 const time=String(Math.floor(Date.now()/1000)-(name==='Stale timestamp'?900:0))
 const body='{ "type" : "credit.created" }\n'
 async function phase(crash:boolean){
   const child=fork(childFile,[],{execArgv:['--import','tsx'],silent:true,
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:tmpdir(),TMP:tmpdir()}})
   const ended=once(child,'exit')
   child.stdout?.resume()
   child.stderr?.resume()
   try{
     const ready=once(child,'message',{signal:AbortSignal.timeout(15000)})
     child.send({file,sql,secret:'whsec_'+key.toString('base64'),crash})
     const [port]=await Promise.race([ready,ended.then(()=>{throw Error('Receiver exited during boot')})])
     if(!Number.isInteger(port)||port<1||port>65535)throw Error('Receiver failed to bind')
     async function deliver(id='msg_one'){
       const signature=createHmac('sha256',name==='Invalid signature'?randomBytes(32):key)
         .update(id+'.'+time+'.'+body).digest('base64')
       const payload=name==='Changed bytes'?body.trim():body
       const request={at:new Date().toISOString(),id,bytes:Buffer.byteLength(payload),status:0}
       deliveries.push(request)
       const res=await fetch('http://127.0.0.1:'+port+'/webhook',{method:'POST',redirect:'error',
        headers:{'content-type':'application/json','svix-id':id,'svix-timestamp':time,'svix-signature':'v1,'+signature},
        body:payload,signal:AbortSignal.timeout(6000)})
       await res.text()
       request.status=res.status
       codes.push(res.status)
       timeline.push(...(res.headers.get('x-trace')??'').split('|'),'HTTP '+res.status)
     }
     if(crash){
       let lost=false
       try{await deliver()}catch{lost=true}
       if(!lost)throw Error('Unexpected acknowledgement')
       const [code,signal]=await Promise.race([ended,new Promise<never>((_,reject)=>{
         setTimeout(()=>reject(Error('No process exit')),3000).unref()
       })])
       if((signal!=='SIGKILL'&&!(process.platform==='win32'&&code!==0))||balance(file)!==1)
         throw Error('Crash window unconfirmed')
       codes.push(0)
       timeline.push('Observed one committed credit','Process stopped without ACK','Retry in new process')
     }else if(name==='Concurrent'){
       await Promise.all(Array.from({length:8},()=>deliver()))
     }else{
       await deliver()
       if(name==='Sequential'){await wait(retryDelayMs);await deliver()}
       if(name==='Distinct IDs')await deliver('msg_two')
     }
   }finally{
     if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL')
     await ended
   }
 }
 try{
   if(name==='Crash and retry'){await phase(true);await wait(retryDelayMs)}
   await phase(false)
   const effects=balance(file)
   return {name,started,ended:new Date().toISOString(),deliveries,effects,codes,timeline,...grade(name,effects,codes)}
 }finally{rmSync(dir,{recursive:true,force:true,maxRetries:3})}
}
export async function exercise(sql:string,retryDelayMs=0){
 const rows=[]
 for(const name of names)rows.push(await measure(name,sql,retryDelayMs))
 return rows
}
