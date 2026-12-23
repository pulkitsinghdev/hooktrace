import {useEffect,useState,type ReactNode} from 'react'
import {Menu,X} from 'lucide-react'
import {ThemeControl} from './theme.tsx'

export const repository='https://github.com/pulkitsinghdev/hooktrace',profile='https://github.com/pulkitsinghdev'
export const Mark=()=><svg className="mark" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 3h3v3H1zM12 10h3v3h-3zM4 4h3v1H4zM7 5h2v1H7zM8 6h1v4H8zM8 10h2v1H8zM9 11h3v1H9z"/></svg>
export const Sep=()=><i className="sep"> · </i>
export const Credit=()=><p className="credit">Made with <span role="img" aria-label="love">❤️</span> by <a href={profile}>Pulkit Singh</a></p>
// Opens on small screens only. The links stay in the page, so search and assistive technology always find them.
export function Drawer({label,children}:{label:string,children:ReactNode}){
 const [open,set]=useState(false)
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape')set(false)};addEventListener('keydown',close);return ()=>removeEventListener('keydown',close)},[])
 return <div className={'drawer'+(open?' open':'')}><button type="button" className="quiet menu" aria-expanded={open} onClick={()=>set(!open)}>{open?<X aria-hidden="true"/>:<Menu aria-hidden="true"/>}<span>Menu</span></button>
 <nav aria-label={label} onClick={e=>{if((e.target as Element).closest('a,button'))set(false)}}>{children}</nav></div>
}
const places=[['home','Home'],['guide','Guide'],['team','Team'],['play','Playground']] as const
export function SiteHeader({page,signedIn=false}:{page?:string,signedIn?:boolean}){
 return <header className="site-head"><a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById('main')?.focus()}}>Skip to content</a><a className="brand" href="#home"><Mark/>HookTrace</a>
 <Drawer label="Site">{places.map(([id,label])=><a key={id} href={'#'+id} aria-current={page===id?'page':undefined}>{label}</a>)}
 {signedIn?<a className="button" href="#overview">Open workspace</a>:<><a href="#sign-in" aria-current={page==='sign-in'?'page':undefined}>Sign in</a><a className="button" href="#register">Get started</a></>}</Drawer><ThemeControl/></header>
}
const information=[['showcase','Six-hour run'],['status','Beta limits'],['privacy','Privacy'],['terms','Terms'],['acceptable-use','Acceptable use'],['security','Security']] as const
// The local dashboard has no information pages, so it shows only the links that work there.
export const Footer=({compact=false,local=false}:{compact?:boolean,local?:boolean})=><footer className={compact?'compact':''}><Credit/><nav aria-label="Information">{!local&&information.map(([id,label])=><a key={id} href={'#'+id}>{label}</a>)}<a href={repository}>Source on GitHub</a></nav></footer>
