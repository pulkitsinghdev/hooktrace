import {expect,it} from 'vitest'
import {service} from './support/service.ts'

it('ignores a stale session cookie left by an earlier local version',async()=>{
 const s=await service('pglite')
 try{
  const cookie=await s.account('upgraded-user')
  // Earlier versions used the path /workspace, so browsers send their cookie first.
  await s.call('/workspace','ht_session='+'a'.repeat(64)+'; '+cookie)
 }finally{await s.close()}
},30000)
