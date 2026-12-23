import {z} from 'zod'
import {keyring,vault} from './store.ts'

const optional=z.string().trim().min(1).optional()
const schema=z.object({
 HOOKTRACE_ORIGIN:optional,RENDER_EXTERNAL_URL:optional,PORT:z.coerce.number().int().min(1).max(65535).default(8080),
 HOOKTRACE_DATABASE_URL:z.string().min(1),HOOKTRACE_MASTER_KEYS:z.string().min(1),
 HOOKTRACE_MAIL_FROM:z.email().optional(),BREVO_API_KEY:optional,RESEND_API_KEY:optional,HOOKTRACE_MAIL_DAILY:z.coerce.number().int().min(1).max(300).default(90),
 HOOKTRACE_SIGNUP:z.enum(['open','closed']).default('closed'),HOOKTRACE_ACCESS_CODE:z.string().min(8).optional(),
 TURNSTILE_SITE_KEY:optional,TURNSTILE_SECRET_KEY:optional,HOOKTRACE_CLIENT_IP_HEADER:optional,HOOKTRACE_CONTACT:optional,
 HOOKTRACE_MAX_ACCOUNTS:z.coerce.number().int().min(1).max(5000).default(200),RENDER_GIT_COMMIT:optional
})
// Reports the names of bad settings only. Values never reach an error message or a log.
export function config(env:Record<string,string|undefined>){
 const parsed=schema.safeParse(Object.fromEntries(Object.entries(env).filter(([,v])=>v!=='')))
 if(!parsed.success)throw Error('Check these settings: '+[...new Set(parsed.error.issues.map(i=>i.path.join('.')))].join(', '))
 const c=parsed.data,origin=(c.HOOKTRACE_ORIGIN??c.RENDER_EXTERNAL_URL??'').replace(/\/$/,'')
 const local=/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)
 if(!local&&!(URL.canParse(origin)&&new URL(origin).origin===origin&&origin.startsWith('https:')))throw Error('Check these settings: HOOKTRACE_ORIGIN')
 const missing=[]
 if(!c.HOOKTRACE_MAIL_FROM||!c.BREVO_API_KEY&&!c.RESEND_API_KEY)missing.push('HOOKTRACE_MAIL_FROM with BREVO_API_KEY or RESEND_API_KEY')
 if(!!c.TURNSTILE_SITE_KEY!==!!c.TURNSTILE_SECRET_KEY)missing.push('TURNSTILE_SITE_KEY with TURNSTILE_SECRET_KEY')
 if(c.HOOKTRACE_SIGNUP==='open'&&!c.HOOKTRACE_ACCESS_CODE&&!c.TURNSTILE_SECRET_KEY)missing.push('TURNSTILE_SECRET_KEY or HOOKTRACE_ACCESS_CODE, because registration is open')
 if(missing.length)throw Error('Missing settings: '+missing.join('; '))
 let box
 try{box=vault(keyring(c.HOOKTRACE_MASTER_KEYS))}catch{throw Error('Check these settings: HOOKTRACE_MASTER_KEYS')}
 return {...c,origin,box}
}
