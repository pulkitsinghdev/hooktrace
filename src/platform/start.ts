import {mkdirSync,readFileSync,writeFileSync,existsSync,realpathSync,lstatSync} from 'node:fs'
import {createServer,type RequestListener} from 'node:http'
import {once} from 'node:events'
import {resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {platform} from './server.ts'
import {Worker,step} from './delivery.ts'
import {backup} from './backup.ts'
import {keyring,requireThat,vault} from './store.ts'
import {pglite} from './db.ts'
import {migrate,migrations,populated,version} from './migrations.ts'

// Local workspace for one trusted computer. The hosted service starts from hosted.ts.
process.umask(0o077)
const port=Number(process.env.HOOKTRACE_PORT??4180),origin='http://127.0.0.1:'+port
const dir=resolve(process.env.HOOKTRACE_DATA??'runs/platform')
mkdirSync(dir,{recursive:true,mode:0o700})
requireThat(realpathSync(dir)===dir&&(lstatSync(dir).mode&0o077)===0,500)
// Taking the port first prevents two processes from opening the same store.
const server=createServer().listen(port,'127.0.0.1')
// Until the store is open, callers get a clear answer instead of a connection that hangs.
const starting:RequestListener=(_req,res)=>{res.writeHead(503,{'Content-Type':'application/json','Retry-After':'5'});res.end('{"error":"HookTrace is starting","code":"starting"}')}
server.on('request',starting)
await once(server,'listening')
const file=dir+'/master',store=dir+'/db'
if(!existsSync(file)&&!existsSync(store))writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600})
requireThat(lstatSync(file).isFile()&&(lstatSync(file).mode&0o077)===0,500)
let db=pglite(store)
const current=await version(db)
if(current&&current<migrations.length&&await populated(db)){
 await db.close()
 if(process.env.HOOKTRACE_UPGRADE!=='1'){
  console.error('This workspace store uses an older schema. Nothing was changed. Run with HOOKTRACE_UPGRADE=1 to create a verified backup and upgrade it.')
  process.exit(2)
 }
 console.log('Verified backup',(await backup(store,dir+'/backups')).target)
 db=pglite(store)
}
await migrate(db)
const master=readFileSync(file)
const box=vault(master.length===32?master:keyring(master.toString('utf8').trim()))
const policy={allowed:(process.env.HOOKTRACE_DESTINATIONS??'').split(',').filter(Boolean)}
const worker=new Worker(db,()=>step(db,box,policy),1)
server.off('request',starting).on('request',platform({db,box,origin,policy,accounts:'local',wake:()=>worker.wake()}))
server.requestTimeout=12000
server.headersTimeout=8000
await worker.start()
console.log('HookTrace '+origin)
const stop=()=>{server.close();server.closeAllConnections();void worker.stop().then(()=>db.close())}
process.once('SIGTERM',stop);process.once('SIGINT',stop)
