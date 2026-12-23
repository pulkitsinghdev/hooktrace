// @vitest-environment jsdom
import {readFileSync} from 'node:fs'
import {act} from 'react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {AgentFigure,poses,type Pose} from '../web/figure.tsx'
import {Scene,envelopes,landscape,place,wire} from '../web/scene.tsx'
import {chooseTheme,isDark,ThemeControl} from '../web/theme.tsx'
import {GlyphMound} from '../web/vendor/glyph-mound.tsx'
import {leave,settle,show} from './support/page.tsx'

// A recording drawing surface: every method is counted and returns something usable.
function surface(more:Record<string,unknown>={}){
 const calls:Record<string,number>={}
 return {calls,ctx:new Proxy(more,{get:(t,k:string)=>k in t?t[k]:/^[A-Z_0-9]+$/.test(k)?1:(...a:unknown[])=>{calls[k]=(calls[k]??0)+1;return k==='createImageData'?{data:new Uint8ClampedArray(Number(a[0])*Number(a[1])*4),width:a[0],height:a[1]}:k==='measureText'?{width:5}:k==='getExtension'?{loseContext:()=>{}}:k.startsWith('get')?1:{}},set:(t,k:string,v)=>{t[k]=v;return true}})}
}
let frames:((t:number)=>void)[],now:number,dark:boolean,still:boolean,seen:((e:{isIntersecting:boolean}[])=>void)[],gone:number
const run=(n:number,ms=16)=>act(async()=>{for(let i=0;i<n;i++){now+=ms;const batch=frames;frames=[];batch.forEach(f=>f(now))}})
beforeEach(()=>{
 frames=[];now=0;dark=false;still=false;seen=[];gone=0;localStorage.clear();delete document.documentElement.dataset.theme
 vi.spyOn(performance,'now').mockImplementation(()=>now)
 vi.stubGlobal('requestAnimationFrame',(f:(t:number)=>void)=>frames.push(f));vi.stubGlobal('cancelAnimationFrame',()=>{gone++})
 vi.stubGlobal('matchMedia',(q:string)=>({get matches(){return q.includes('dark')?dark:still},addEventListener:()=>{},removeEventListener:()=>{}}))
 class Io{constructor(f:(e:{isIntersecting:boolean}[])=>void){seen.push(f)}observe(){}unobserve(){}disconnect(){gone++}}
 class Ro{constructor(private f:(e:object[])=>void){}observe(target:Element){this.f([{target,contentRect:{width:480,height:400}}])}unobserve(){}disconnect(){gone++}}
 vi.stubGlobal('IntersectionObserver',Io);vi.stubGlobal('ResizeObserver',Ro)
 vi.spyOn(Element.prototype,'getBoundingClientRect').mockReturnValue({width:480,height:400,left:0,top:0,right:480,bottom:400,x:0,y:0,toJSON:()=>''})
 for(const [k,v] of [['clientWidth',480],['clientHeight',400],['offsetWidth',480],['offsetHeight',400]] as const)vi.spyOn(HTMLElement.prototype,k,'get').mockReturnValue(v)
})
afterEach(async()=>{await leave();vi.restoreAllMocks();vi.unstubAllGlobals();HTMLCanvasElement.prototype.getContext=()=>null})
const use=(s:ReturnType<typeof surface>)=>{HTMLCanvasElement.prototype.getContext=(()=>s.ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext}

it('follows the device theme until a person chooses, and remembers the choice',async()=>{
 await show(<ThemeControl/>);const pick=(v:string)=>act(async()=>document.querySelector<HTMLInputElement>('input[value='+v+']')!.click())
 expect(document.querySelector<HTMLInputElement>('input[value=system]')!.checked).toBe(true);dark=true;expect(isDark()).toBe(true)
 await pick('light');expect([isDark(),document.documentElement.dataset.theme,localStorage.getItem('hooktrace-theme')]).toEqual([false,'light','light'])
 const early=()=>{delete document.documentElement.dataset.theme;Function(readFileSync('public/theme.js','utf8'))();return document.documentElement.dataset.theme}
 expect(early()).toBe('light');localStorage.setItem('hooktrace-theme','<img>');expect(early()).toBeUndefined()
 await pick('dark');expect(isDark()).toBe(true);await pick('system');expect(localStorage.getItem('hooktrace-theme')).toBeNull()
 vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('blocked')});chooseTheme('light');expect(isDark()).toBe(false)
})
it('composes the signal box for wide and narrow screens, by day and by night',()=>{
 for(const [W,H] of [[360,220],[98,80],[240,120]])for(const night of [false,true]){
  const p=place(W,H);expect(p.box).toBeGreaterThanOrEqual(0);expect(p.box).toBeLessThan(W);expect(landscape(p,night)).toBeTruthy()
  for(let x=0;x<W;x+=7)expect(Number.isFinite(wire(p,x))).toBe(true)
  expect(envelopes(p,1.5)).not.toEqual(envelopes(p,3))
 }
})
it('animates the scene only while it is visible and wanted',async()=>{
 const s=surface();use(s);await show(<Scene/>);await run(20,100);const drawn=()=>Object.values(s.calls).reduce((a,b)=>a+b,0),a=drawn();expect(a).toBeGreaterThan(0)
 await act(async()=>document.querySelector<HTMLButtonElement>('button')!.click());const b=drawn();await run(20,100);expect(drawn()).toBe(b)
 await act(async()=>document.querySelector<HTMLButtonElement>('button')!.click());await run(5,100);const c=drawn();expect(c).toBeGreaterThan(b)
 await act(async()=>seen.forEach(f=>f([{isIntersecting:false}])));await run(20,100);expect(drawn()).toBe(c)
 await leave();expect(gone).toBeGreaterThan(0)
})
it('draws every agent pose, follows the theme and releases the graphics memory',async()=>{
 const s=surface();use(s);await show(<AgentFigure pose="idle" label="Agent status: Idle"/>);expect(document.querySelector('.still')).toBeTruthy()
 await act(async()=>seen.forEach(f=>f([{isIntersecting:true}])));await act(async()=>{await import('../web/vendor/particle-agent.tsx')});await settle();expect(document.querySelector('.figure canvas')).toBeTruthy()
 const {ParticleAgent}=await import('../web/vendor/particle-agent.tsx')
 for(const dim of [false,true]){dark=dim;for(const pose of Object.keys(poses) as Pose[]){await show(<ParticleAgent state={pose} dark={dim} paused={false} onUnavailable={()=>{}}/>);await act(async()=>seen.forEach(f=>f([{isIntersecting:true}])));await run(12,60)}}
 expect(s.calls.drawArrays).toBeGreaterThan(10);await leave();expect(s.calls.deleteBuffer).toBeGreaterThan(0);expect(s.calls.deleteProgram).toBeGreaterThan(0)
 still=true;await show(<ParticleAgent state="error" dark={false} paused={false}/>);await act(async()=>seen.forEach(f=>f([{isIntersecting:true}])));await run(4)
})
it('keeps a still drawing when the graphics card is not available',async()=>{
 await show(<AgentFigure pose="error" label="Agent status: Error"/>);await act(async()=>seen.forEach(f=>f([{isIntersecting:true}])));await act(async()=>{await import('../web/vendor/particle-agent.tsx')});await settle()
 expect(document.querySelector('.still')).toBeTruthy();expect(document.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Agent status: Error');expect(document.querySelector('.figure button')).toBeNull()
})
it('raises the glyph pile with speech and streams grains to each new word',async()=>{
 const s=surface();use(s);await show(<GlyphMound words={[]} active speaking={false}/>);await run(10,30);await show(<GlyphMound words={['one']} active speaking/>);await run(40,30);expect(s.calls.fillText).toBeGreaterThan(10)
 still=true;await show(<GlyphMound words={['one','two']} active speaking/>);await run(10,30);expect(document.querySelector('.mound')!.textContent).toContain('one two')
})
