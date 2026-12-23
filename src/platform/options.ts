import type {Database,Vault} from './store.ts'
import type {Dns,Policy} from './network.ts'
import type {Mailer} from './mail.ts'
import type {Limits} from './limits.ts'

export type Options={
 db:Database,box:Vault,origin:string,policy:Policy
 // email needs a mailer and verified addresses. local is for one trusted computer.
 accounts:'email'|'local'
 signup?:'open'|'closed',accessCode?:string
 mail?:Mailer,dns?:Dns,wake?:()=>void
 limits?:Partial<Limits>
 captcha?:{site:string,check:(token:string)=>Promise<boolean>}
 clientIp?:string,log?:(entry:Record<string,unknown>)=>void
 health?:()=>Record<string,unknown>,contact?:string,dist?:string
}
