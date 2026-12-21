import express from 'express'
import {history,list,read,stages} from './store.ts'
import {z} from 'zod'
const app=express()
app.disable('x-powered-by')
app.use((req,res,next)=>{
 res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
 if(!['127.0.0.1','localhost'].includes(req.hostname)||!['HEAD','GET'].includes(req.method))return res.sendStatus(403)
 next()
})
app.get('/api/jobs',(_req,res)=>{res.json(list().filter(x=>x.revision!=='unit-test'))})
app.get('/api/jobs/:id',(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.id)
 if(!id.success||!read(id.data,'meta'))return res.sendStatus(404)
 const fields=['meta',...stages].map(k=>[k,read(id.data,k)])
 res.json({...Object.fromEntries(fields),history:history(id.data)})
})
app.use(express.static('dist'))
app.listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
