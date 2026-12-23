import {mkdirSync,readFileSync,writeFileSync,existsSync,realpathSync,lstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {platform} from './server.ts'
import {step} from './delivery.ts'
import {vault,requireThat} from './store.ts'
import {migrate} from './store.ts'

process.umask(0o077)
const dir=resolve('runs/platform')
mkdirSync(dir,{recursive:true,mode:0o700})
requireThat(realpathSync(dir)===dir&&(lstatSync(dir).mode&0o077)===0,500)
const file=dir+'/master'
if(!existsSync(file)&&!existsSync(dir+'/db'))writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600})
requireThat(lstatSync(file).isFile()&&(lstatSync(file).mode&0o077)===0,500)
const key=readFileSync(file),db=new PGlite(dir+'/db')
await migrate(db)
const allowed=(process.env.HOOKTRACE_DESTINATIONS??'').split(',').filter(Boolean)
const app=platform(db,key,'http://127.0.0.1:4180',allowed)
const server=app.listen(4180,'127.0.0.1',()=>console.log('HookTrace http://127.0.0.1:4180'))
server.requestTimeout=12000
server.headersTimeout=8000
let stopped=false
async function poll(){
 try{await step(db,vault(key),allowed)}catch{console.error(JSON.stringify({event:'queue_error'}))}
 if(!stopped)setTimeout(poll,2000)
 else await db.close()
}
server.once('listening',()=>void poll())
process.once('SIGTERM',()=>{stopped=true;server.close()})
