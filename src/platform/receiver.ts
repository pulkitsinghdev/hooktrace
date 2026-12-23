import {createHmac,timingSafeEqual} from 'node:crypto'
import {createServer,type RequestListener} from 'node:http'
import {pathToFileURL} from 'node:url'

// A small staging receiver for end-to-end checks. It keeps counts and event IDs in memory, never payloads.
export function receiver(o:{challenge:string,secret:string,now?:()=>number}):RequestListener{
 const seen=new Set<string>(),failed=new Set<string>(),counts={accepted:0,repeated:0,refused:0,failedOnPurpose:0}
 return (req,res)=>{
  const reply=(status:number,body:object|string)=>{res.writeHead(status,{'Content-Type':typeof body==='string'?'text/plain':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(typeof body==='string'?body:JSON.stringify(body))}
  if(req.method==='GET'){
   if(req.url==='/.well-known/hooktrace.txt'&&o.challenge)return reply(200,'hooktrace='+o.challenge)
   if(req.url==='/health')return reply(200,{ok:true,...counts})
   return reply(404,{error:'Not found'})
  }
  const mode=/^\/hooks\/(ok|busy-once|reject|silent)$/.exec(req.url??'')?.[1],parts:Buffer[]=[]
  if(req.method!=='POST'||!mode)return reply(404,{error:'Not found'})
  let size=0
  req.on('data',(d:Buffer)=>{size+=d.length;if(size>65536){reply(413,{error:'Too large'});req.destroy()}else parts.push(d)})
  req.on('end',()=>{
   const id=String(req.headers['ht-id']??''),time=String(req.headers['ht-time']??''),given=Buffer.from(String(req.headers['ht-signature']??''),'hex')
   const wanted=createHmac('sha256',o.secret).update(time+'.'+id+'.').update(Buffer.concat(parts)).digest(),fresh=Math.abs((o.now??Date.now)()/1000-Number(time))<300
   if(!o.secret||!id||!fresh||given.length!==wanted.length||!timingSafeEqual(given,wanted)){counts.refused++;return reply(401,{error:'Signature rejected'})}
   if(mode==='reject'){counts.failedOnPurpose++;return reply(404,{error:'Rejected on purpose'})}
   if(mode==='busy-once'&&!failed.has(id)){failed.add(id);counts.failedOnPurpose++;return reply(429,{error:'Busy on purpose'})}
   const repeat=seen.has(id)
   if(repeat)counts.repeated++;else{seen.add(id);counts.accepted++}
   if(seen.size>5000)seen.delete(seen.values().next().value!)
   // Silent mode accepts the event and never answers, so the sender cannot know the outcome.
   if(mode!=='silent')reply(200,{ok:true,repeat})
  })
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT??8081),server=createServer(receiver({challenge:process.env.RECEIVER_CHALLENGE??'',secret:process.env.RECEIVER_SECRET??''}))
 server.requestTimeout=15000;server.listen(port,'0.0.0.0',()=>console.log(JSON.stringify({event:'receiver_started',port})))
 process.once('SIGTERM',()=>{server.close();server.closeAllConnections()})
}
