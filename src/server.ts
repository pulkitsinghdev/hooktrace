import express from 'express'
import {nativeEvidence,nativeJobs} from './native-report.ts'
import {spawn,type ChildProcess} from 'node:child_process'
import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {z} from 'zod'
import {archive} from './report/archive.ts'
import {byText} from './order.ts'
import {build} from './report/engine.ts'
import {create,list,log,workspace,type Meta} from './store.ts'
import {revision} from './worker.ts'
import {findSpace,workspaces,updateSpace} from './workspaces.ts'
import {approve} from './control.ts'
import {evidence,integrations,jobById} from './evidence.ts'

const action=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('start'),workspace:workspace.shape.id}),
 z.strictObject({action:z.literal('resume'),id:z.string().uuid()}),
 z.strictObject({action:z.literal('approve'),id:z.string().uuid(),digest:z.string().length(64)}),
 z.strictObject({action:z.literal('cancel'),id:z.string().uuid()})
])
export function dashboard(spawnRunner=spawn){
 const app=express()
 function readRun(id:string){
   const job=nativeJobs().find(j=>j.id===id)
   if(!job)return evidence(jobById(id),running?.id===id)
   try{return nativeEvidence(job)}
   catch{return {meta:job,state:'Unverified · inspect local journal',history:[],canResume:false}}
 }
 let running:{child:ChildProcess,id:string}|undefined
 function launch(job:Meta){
   const {id}=job
   const child=spawnRunner(process.execPath,['--import','tsx','src/job.ts','resume',id],{
     windowsHide:true,stdio:'ignore',timeout:600000,killSignal:'SIGKILL',
     env:Object.fromEntries(Object.entries(process.env).filter(([name])=>/^(PATH|SYSTEMROOT|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|WINDIR|COMSPEC|PATHEXT|LANG)$/i.test(name)))})
   running={child,id}
   child.once('error',()=>log(id,'failed','Runner unavailable'))
   child.once('close',(code,signal)=>{
     running=undefined
     if(child.killed)log(id,'cancelled','Runner stopped or timeout reached')
     else if(code!==0||signal)log(id,'failed','Runner exited without success')
   })
 }
 app.disable('x-powered-by')
 app.use((req,res,next)=>{
   res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
   if(!['127.0.0.1','localhost'].includes(req.hostname))return res.sendStatus(403)
   if(!['HEAD','GET'].includes(req.method)&&(
     req.method!=='POST'||req.get('origin')!==req.protocol+'://'+req.get('host')||
     req.get('X-HookTrace')!=='local'||!req.is('application/json')))return res.sendStatus(403)
   next()
 })
 app.use(express.json({limit:'2kb'}))
 // Private, loopback-only view of the archived unattended run. It is absent from the hosted service.
 app.get('/api/night/report',(_req,res)=>{
   const root='runs/local-evidence',name=existsSync(root)?readdirSync(root).filter(n=>/^native-[a-f0-9]{10}-archive$/.test(n)).sort(byText).at(-1):undefined
   if(!name)return res.status(404).json({error:'No archived run on this computer'})
   res.json(build(archive(join(root,name))))
 })
 app.get('/api/settings',(_req,res)=>res.json({spaces:workspaces(),integrations:integrations(),running:running?.id}))
 app.post('/api/spaces',(req,res)=>res.json(updateSpace(req.body)))
 app.get('/api/jobs',(_req,res)=>res.json([...list(),...nativeJobs()].sort((a,b)=>b.start.localeCompare(a.start)).filter(x=>!['unit-test','offline-regression'].includes(x.revision))))
 app.post('/api/evidence',(req,res)=>{
   const {id}=z.strictObject({id:z.string().uuid()}).parse(req.body)
   res.json(readRun(id))
 })
 app.get(['/api/jobs/:id','/api/jobs/:id/report'],(req,res)=>{
   const id=z.string().uuid().parse(req.params.id)
   const result=readRun(id)
   if(req.path.endsWith('/report'))res.attachment('hooktrace-'+id+'.json')
   res.json(result)
 })
 app.post('/api/jobs',(req,res)=>{
   const cmd=action.parse(req.body)
   if(cmd.action==='cancel'){
     if(!running||running.id!==cmd.id||!running.child.kill('SIGKILL'))throw Error('No matching process')
     return res.json({id:cmd.id})
   }
   if(running)return res.status(409).json({error:'A sample is running. Wait or cancel it first.'})
   const job=cmd.action==='start'?create('demo',revision(),undefined,findSpace(cmd.workspace)):jobById(cmd.id)
   if(job.mode!=='demo')throw Error('Only demo execution available in dashboard')
   if(cmd.action==='approve'){
     if(evidence(job).state!=='Awaiting approval')throw Error('No active proposal')
     approve(job,cmd.digest)
   }
   if(!evidence(job).canResume)throw Error('Review required')
   launch(job)
   res.status(202).json({id:job.id})
 })
 app.use(express.static('dist'))
 const fail:express.ErrorRequestHandler=(_error,_req,res,_next)=>{
   if(res.headersSent)return _next(_error)
   res.status(400).json({error:'Cannot complete action. Check the workspace name, run status and saved evidence.'})
 }
 app.use(fail)
 return {app,stop:()=>running?.child.kill('SIGKILL')}
}
