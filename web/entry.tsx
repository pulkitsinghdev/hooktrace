import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {Webhook} from 'lucide-react'
import {loginPattern} from '../src/platform/login.ts'
import {api,ApiError,type Config} from './api.ts'
import {Footer} from './pages.tsx'

// Checkboxes become booleans and empty optional fields are left out.
export function values(form:HTMLFormElement){
 const out:Record<string,string|boolean>={}
 for(const x of form.elements){
  if(!(x instanceof HTMLInputElement||x instanceof HTMLSelectElement||x instanceof HTMLTextAreaElement)||!x.name)continue
  if(x instanceof HTMLInputElement&&x.type==='checkbox')out[x.name]=x.checked
  else if(x.value)out[x.name]=x.value
 }
 return out
}
export function LoginField({email=false}:{email?:boolean}){
 return email?<label>Email<input required name="login" type="email" autoComplete="username" maxLength={254}/></label>
  :<label>Username<input required name="login" autoComplete="username" pattern={loginPattern} placeholder="3–48 letters, digits or . _ -"/></label>
}
const Password=({name='password',label='Password',fresh=false}:{name?:string,label?:string,fresh?:boolean})=><label>{label}<input type="password" required minLength={12} maxLength={128} name={name} autoComplete={fresh?'new-password':'current-password'} placeholder="12 characters minimum"/></label>
type Turnstile={render(el:HTMLElement,o:object):string,remove(id:string):void}
function Captcha({site,done}:{site:string,done:(token:string)=>void}){
 const box=useRef<HTMLDivElement>(null),[failed,fail]=useState(false)
 useEffect(()=>{
  let widget='',gone=false
  const get=()=>(window as unknown as {turnstile?:Turnstile}).turnstile
  const draw=()=>{if(!gone&&box.current)widget=get()!.render(box.current,{sitekey:site,callback:done,'expired-callback':()=>done('')})}
  if(get())draw()
  else{
   const s=document.createElement('script')
   s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.onload=draw;s.onerror=()=>fail(true)
   document.head.append(s)
  }
  return ()=>{gone=true;if(widget)get()?.remove(widget)}
 },[site,done])
 return <><div ref={box}/>{failed&&<p role="alert">The verification challenge could not load. Check your content blocker and reload.</p>}</>
}
type Mode='login'|'register'|'forgot'|'verify'|'reset'|'sent'
const titles:Record<Mode,string>={login:'Welcome back',register:'Create an account',forgot:'Reset your password',verify:'Verify your email',reset:'Choose a new password',sent:'Check your email'}
export function Entry({config,link,invited,entered,children}:{config:Config,link?:{kind:'verify'|'reset'|'forgot',token:string},invited:boolean,entered:()=>void,children?:ReactNode}){
 const [mode,go]=useState<Mode>(link?.kind??'login'),[busy,work]=useState(false),[note,say]=useState(''),[token,challenge]=useState(''),[round,again]=useState(0)
 const email=config.accounts==='email',open=config.signup==='open'
 const submit=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  if(busy)return
  const body={...values(e.currentTarget),...(mode==='verify'||mode==='reset'?{token:link!.token}:{}),...(mode==='register'&&config.captcha?{captcha:token}:{})}
  work(true);say('')
  api<{next?:string}>('account/'+mode,body).then(r=>r.next==='email'?go('sent'):entered()).catch((x:ApiError)=>{
   say(x.message)
   // A challenge answer works once, so a failed attempt needs a new one.
   if(mode==='register'){challenge('');again(n=>n+1)}
  }).finally(()=>work(false))
 }
 const move=(to:Mode)=>()=>{go(to);say('')}
 return <main className="welcome"><div className="brand"><Webhook/>HookTrace</div><div><small>WEBHOOK RELIABILITY / {email?'PUBLIC BETA':'LOCAL EDITION'}</small>
 <h1>Follow every delivery.<br/>Understand every retry.</h1><p>Receive signed webhooks, deliver them with safe retries, and get a morning report where every claim links to its record.</p>
 <div className="actions"><a href="#play">Try the synthetic playground</a><a href="#showcase">See a real six-hour run</a></div></div>
 <section><h2>{titles[mode]}</h2>{invited&&<p>Sign in or register with the invited address to accept your invitation.</p>}
 {mode==='sent'?<p>If the address can be used, a message is on its way. The link works for one hour. Check your spam folder too.</p>:
 mode==='register'&&!open?<p>Registration is closed right now. The playground works without an account.</p>:
 <form key={mode} onSubmit={submit}>{mode!=='verify'&&mode!=='reset'&&<LoginField email={email}/>}
 {mode!=='forgot'&&<Password fresh={mode==='register'||mode==='reset'} label={mode==='reset'?'New password':mode==='verify'?'Password you chose at registration':'Password'}/>}
 {mode==='register'&&config.accessCode&&<label>Access code<input required name="code" maxLength={200} autoComplete="off"/></label>}
 {mode==='register'&&email&&<label><input type="checkbox" name="terms" required/> I accept the <a href="#terms">beta terms</a> and <a href="#acceptable-use">acceptable use policy</a>, and have read the <a href="#privacy">privacy notice</a>.</label>}
 {mode==='register'&&config.captcha&&<Captcha key={round} site={config.captcha} done={challenge}/>}
 <button type="submit" disabled={busy||mode==='register'&&!!config.captcha&&!token}>{busy?'Working…':mode==='register'?'Register':mode==='forgot'?'Send link':mode==='reset'?'Save password':mode==='verify'?'Verify and sign in':'Sign in'}</button></form>}
 <div role="status">{note}</div>
 {mode!=='login'&&<button type="button" onClick={move('login')}>Sign in instead</button>}{mode!=='register'&&open&&<button type="button" onClick={move('register')}>Create an account</button>}{email&&mode!=='forgot'&&<button type="button" onClick={move('forgot')}>Forgot password or lost link</button>}</section>{children}<Footer/></main>
}
export {Password}
