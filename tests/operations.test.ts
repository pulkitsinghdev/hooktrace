import {it,expect,vi} from 'vitest'
import {copyFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once,EventEmitter} from 'node:events'
import {randomUUID} from 'node:crypto'
import type {spawn} from 'node:child_process'
import {dashboard} from '../src/server.ts'
import {Inspector,readWorkspace,request} from '../web/data.ts'
import {create,read,save,meta,log,seal} from '../src/store.ts'
import {evidence} from '../src/evidence.ts'
import {grade,names} from '../src/policy.mjs'
import {runWorker} from '../src/worker.ts'

class Runner extends EventEmitter{
 killed=false
 kill(){this.killed=true;this.emit('close',null,'SIGKILL');return true}
}
function measured(){
 return names.map((name,i)=>{
   const effects=[2,8,0,1,0,0,2,2][i]
   const codes=[[204,204],Array(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]][i]
   return {name,effects,codes,timeline:[],...grade(name,effects,codes)}
 })
}
it('manages sample workspaces through the HTTP service and the dashboard client',async()=>{
 const cwd=process.cwd(),root=mkdtempSync(join(tmpdir(),'hooktrace-dashboard-'))
 for(const path of ['fixtures/red.ts','sample/write.ts']){
   mkdirSync(join(root,path.split('/')[0]))
   copyFileSync(path,join(root,path))
 }
 const runners:Runner[]=[]
 const launch=vi.fn(()=>{const runner=new Runner();runners.push(runner);return runner})
 const {app,stop}=dashboard(launch as unknown as typeof spawn)
 const server=app.listen(0,'127.0.0.1')
 await once(server,'listening')
 const original=fetch
 try{
   process.chdir(root)
   const address=server.address()
   if(!address||typeof address==='string')throw Error('No test port')
   const origin='http://127.0.0.1:'+address.port
   vi.stubGlobal('fetch',(path:string,init?:RequestInit)=>original(origin+path,{...init,headers:{...init?.headers,origin}}))
   const model=new Inspector(vi.fn())
   await model.refresh()
   expect(model.view.state).toContain('Start a sample')
   const input={action:'create',name:'Retries',retryDelayMs:42,review:true}
   await model.perform('spaces',input)
   const space=model.view.space
   expect(space).not.toBe('sample')
   await model.perform('spaces',input)
   expect(model.view.error).toContain('Cannot complete')
   await model.perform('spaces',{...input,id:space,action:'configure',name:'Replays'})
   expect(model.view.settings?.spaces.at(-1)?.name).toBe('Replays')
   const cmd={action:'start',workspace:space}
   const first=model.perform('jobs',cmd)
   await model.perform('jobs',cmd)
   await first
   const id=model.view.run!.meta.id
   expect(model.view.run?.meta.workspace?.retryDelayMs).toBe(42)
   expect(model.view.run?.owned).toBe(true)
   expect(launch).toHaveBeenCalledTimes(1)
   await model.perform('jobs',cmd)
   expect(model.view.error).toContain('running')
   await expect(request('/api/jobs',{action:'cancel',id:randomUUID()})).rejects.toThrow()
   await model.perform('jobs',{action:'cancel',id})
   expect(model.view.run?.state).toBe('Cancelled')
   await model.perform('jobs',{action:'resume',id})
   runners.at(-1)!.emit('error',Error('offline'))
   runners.at(-1)!.emit('close',1)
   await model.refresh()
   expect(model.view.run?.state).toBe('Failed')
   const completed=['input','map','contract','scenarios','plan']
   const nodes:Record<string,object>={}
   for(const name of completed.slice(1)){
     const operation=id+'/'+name
     save(id,name+'-started',{operation})
     seal(id,name,name==='scenarios'?measured():name==='plan'?{confirmed:true,brief:'review'}:[])
     nodes[name]={ok:true,content:{operation}}
   }
   save(id,'checkpoint',{phase:'after_superstep',superstep:4,completedNodeIds:completed,nextNodeIds:['worker'],state:{input:{id},nodes}})
   await model.refresh()
   expect(model.view.run?.state).toBe('Awaiting approval')
   const approve={action:'approve',id,digest:model.view.run!.proposal!.digest}
   await expect(request('/api/jobs',{...approve,digest:'0'.repeat(64)})).rejects.toThrow()
   await expect(request('/api/jobs',{action:'resume',id})).rejects.toThrow()
   await model.perform('jobs',approve)
   expect(model.view.run?.approval?.at).toBeTruthy()
   stop()
   await expect(request('/api/jobs',approve)).rejects.toThrow()
   const report=await (await original(origin+'/api/jobs/'+id+'/report')).json()
   await expect(request('/api/evidence',{id:'invalid'})).rejects.toThrow()
   expect(report.scenarios).toHaveLength(8)
   expect(report.invocationIntents).toBe(0)
   await model.perform('spaces',{action:'archive',id:space,archived:true})
   expect(model.view.space).toBe('sample')
   await expect(request('/api/jobs',cmd)).rejects.toThrow()
   await model.perform('spaces',{action:'archive',id:space,archived:false})
   expect(model.view.jobs.map(j=>j.id)).toEqual([id])
   const other=create('audit','archived')
   await expect(request('/api/jobs',{action:'resume',id:other.id})).rejects.toThrow()
   const active=meta.parse(read(id,'meta'))
   save(id,'worker-started',{operation:id+'/worker'})
   expect(evidence(active).state).toContain('Uncertain')
   log(id,'retained','map')
   seal(id,'worker',runWorker(id,false))
   expect(evidence(active)).toMatchObject({reused:['map'],state:'Interrupted'})
   await model.open('sample')
   expect(model.view.run?.meta.id).toBe(other.id)
   const historic={job:other.id,source:'diagnosis',target:'remediation',started:other.start,completed:other.start,
     answer:{finding:'duplicate-credit'},usage:{provider_request_attempts:1,input_tokens:31,output_tokens:5}}
   save(other.id,'diagnosis-started',{})
   save(other.id,'diagnosis',historic)
   save(other.id,'remediation-started',{})
   await model.choose(other.id)
   expect(model.view.run).toMatchObject({state:'Uncertain · review required',observedAttempts:1,accountingComplete:false})
   expect(model.view.run?.agents).toHaveLength(2)
 }finally{
   vi.unstubAllGlobals()
   server.close()
   process.chdir(cwd)
   rmSync(root,{recursive:true,force:true})
 }
},30000)
it('keeps snapshot reads separate and discards stale requests without hiding failures',async()=>{
 const sample={meta:{id:randomUUID()}}
 const send=vi.fn().mockResolvedValueOnce(Response.json(sample)).mockRejectedValue(Error('offline'))
 vi.stubGlobal('fetch',send)
 try{
   expect((await readWorkspace('sample','',true)).run).toEqual(sample)
   await expect(request('unknown')).rejects.toThrow('Unknown dashboard endpoint')
   expect(send).toHaveBeenCalledTimes(1)
   const notify=vi.fn()
   const client=new Inspector(notify)
   const old=client.refresh()
   client.stop()
   await old
   expect(notify).not.toHaveBeenCalled()
   await client.refresh()
   expect(client.view.state).toContain('unavailable')
 }finally{vi.unstubAllGlobals()}
})
