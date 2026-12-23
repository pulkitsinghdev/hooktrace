import {postgres} from '../../src/platform/db.ts'
import {step} from '../../src/platform/delivery.ts'
import {vault} from '../../src/platform/store.ts'

// Claims one job, reports that the request left, then waits to be killed.
const db=postgres({app:process.argv[2]})
await step(db,vault(Buffer.from(process.argv[3],'hex')),{},()=>{
 process.send!('sent')
 return new Promise(()=>{setInterval(()=>{},1000)})
})
