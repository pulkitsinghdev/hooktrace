import {useId,useSyncExternalStore} from 'react'
import {Monitor,Moon,Sun} from 'lucide-react'

// System follows the device. A choice is kept in this browser only. public/theme.js applies it before the first paint.
export type Theme='system'|'light'|'dark'
const key='hooktrace-theme',watchers=new Set<()=>void>()
const query=()=>window.matchMedia?.('(prefers-color-scheme: dark)')
const current=():Theme=>{const t=document.documentElement.dataset.theme;return t==='light'||t==='dark'?t:'system'}
export const isDark=()=>{const t=current();return t==='system'?!!query()?.matches:t==='dark'}
// Tells drawings to repaint after a choice here or a change of the device setting.
export function watchTheme(changed:()=>void){
 const q=query();watchers.add(changed);q?.addEventListener('change',changed)
 return ()=>{watchers.delete(changed);q?.removeEventListener('change',changed)}
}
export function chooseTheme(t:Theme){
 if(t==='system')delete document.documentElement.dataset.theme
 else document.documentElement.dataset.theme=t
 try{if(t==='system')localStorage.removeItem(key);else localStorage.setItem(key,t)}catch{/* the choice lasts until the page closes */}
 watchers.forEach(w=>w())
}
export const useTheme=()=>useSyncExternalStore(watchTheme,current,()=>'system' as Theme)
export const useDark=()=>useSyncExternalStore(watchTheme,isDark,()=>false)
const options=[['system','System',Monitor],['light','Light',Sun],['dark','Dark',Moon]] as const
export function ThemeControl(){
 const theme=useTheme(),name=useId()
 return <fieldset className="theme"><legend className="sr">Theme</legend>{options.map(([id,label,Icon])=><label key={id} title={label+' theme'}><input type="radio" name={name} value={id} checked={theme===id} onChange={()=>chooseTheme(id)}/><Icon aria-hidden="true"/><span className="sr">{label}</span></label>)}</fieldset>
}
