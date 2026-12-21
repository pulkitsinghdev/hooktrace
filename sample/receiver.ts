import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { Webhook } from 'svix'
import { z } from 'zod'
import { write as baseline } from '../fixtures/red.ts'
import { write as reference } from './write.ts'

const setup=z.object({file:z.string(),sql:z.enum([baseline,reference]),secret:z.string(),crash:z.boolean()})
const event=z.object({type:z.literal('credit.created')}).strict()
process.once('message',(message)=>{
 const {file,sql,secret,crash}=setup.parse(message)
 const db=new DatabaseSync(file)
 db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS credits(id TEXT PRIMARY KEY, units INTEGER NOT NULL)')
 const save=db.prepare(sql)
 const verifier=new Webhook(secret)
 const app=express()
 app.disable('x-powered-by')
 app.post('/webhook',express.raw({type:'application/json',limit:'8kb',inflate:false}),(req,res)=>{
   const id=req.get('svix-id')??''
   const trace=['Received']
   function finish(code:number){
     res.set('X-Trace',trace.join('|')).sendStatus(code)
   }
   if(!Buffer.isBuffer(req.body))return finish(400)
   let body:unknown
   try{
     body=verifier.verify(req.body,{'svix-id':id,'svix-timestamp':req.get('svix-timestamp')??'','svix-signature':req.get('svix-signature')??''})
   }catch{
     trace.push('Rejected')
     return finish(401)
   }
   trace.push('Verified')
   if(!event.safeParse(body).success)return finish(422)
   const result=save.run(id)
   trace.push(result.changes?'Committed credit':'Duplicate ignored')
   if(crash)process.kill(process.pid,'SIGKILL')
   else finish(204)
 })
 const server=app.listen(0,'127.0.0.1',()=>{
   const address=server.address()
   if(address && typeof address!=='string')process.send?.(address.port)
 })
 process.on('disconnect',()=>server.close(()=>db.close()))
})
