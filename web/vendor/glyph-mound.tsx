/*
 * Glyph Mound, adapted for HookTrace from "Glyph Mound Voice Input" by @kedhareswer
 * https://21st.dev/@kedhareswer/components/glyph-mound-voice-input (MIT License, see THIRD_PARTY_NOTICES.md)
 *
 * Kept: the glyph pile, its flicker and movement, and the grains that stream in an arc to each word.
 * Changed: the words come from real speech recognition instead of a scripted phrase, the pile rises only while
 * the browser reports speech, the colours follow the page theme, and nothing is submitted from here.
 */
import {useEffect,useRef} from 'react'
import {isDark} from '../theme.tsx'

const hn=(a:number,b:number,c:number)=>{const s=Math.sin(a*12.9898+b*78.233+c*37.719)*43758.5453;return s-Math.floor(s)}
const clamp01=(v:number)=>v<0?0:v>1?1:v
const TIER_FAINT='.,:;~-=+\'',TIER_LOW='()/|1?ijltfrxvnuczj',TIER_MID='JUYXCLQ0Zmwqpdbkhao',TIER_HIGH='*#%&8$BMW@'
const pickChar=(v:number)=>{const tier=v<.12?TIER_FAINT:v<.38?TIER_LOW:v<.62?TIER_MID:TIER_HIGH;return tier[Math.random()*tier.length|0]}
type Particle={born:number,dur:number,x0:number,y0:number,cx:number,cy:number,x1:number,y1:number,size:number}

export function GlyphMound({words,active,speaking}:{words:string[],active:boolean,speaking:boolean}){
 const card=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),spans=useRef<(HTMLSpanElement|null)[]>([]),live=useRef({words,active,speaking})
 useEffect(()=>{live.current={words,active,speaking}},[words,active,speaking])
 useEffect(()=>{
  const el=card.current,cv=canvas.current,ctx=cv?.getContext('2d')
  if(!el||!cv||!ctx)return
  const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)')
  let w=0,h=0,dpr=1,raf=0,last=performance.now(),t=0,env=0,sent=live.current.words.length,visible=true,chars:string[]=[],grains:Particle[]=[]
  const resize=()=>{const r=el.getBoundingClientRect();dpr=Math.min(window.devicePixelRatio||1,2);w=r.width;h=r.height;cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}
  resize()
  const ro=window.ResizeObserver&&new ResizeObserver(resize),io=window.IntersectionObserver&&new IntersectionObserver(([e])=>{visible=e.isIntersecting});ro?.observe(el);io?.observe(el)
  const centre=()=>w*(.52+.035*Math.sin(t*.9)+.02*Math.sin(t*2.3+1))
  // A pile with straight flanks, a rounded top and a smaller hump that wanders over it.
  const shape=(x:number,still:boolean)=>{
   const c=still?w*.52:centre(),dx=Math.abs(x-c)/(w*.33),tri=dx<1?(1-dx)**1.15:0,gau=Math.exp(-(((x-c)/(w*.15))**2))
   const so=still?w*.08:w*.1*Math.sin(t*1.3+1),sec=.3*Math.exp(-(((x-c-so)/(w*.06))**2))
   return (.6*tri+.4*gau+sec)/1.05*(still?1:.75+.25*Math.sin(t*8.3)*Math.sin(t*2.9+1))
  }
  const tick=(now:number)=>{
   raf=requestAnimationFrame(tick)
   const dt=Math.min(.05,(now-last)/1000);last=now
   if(!visible||document.hidden||!w)return
   t+=dt
   const s=live.current,still=!!motion?.matches,aim=!s.active?0:s.speaking?1:.3,ink=isDark()?'236,233,225':'27,26,24',base=h-4
   env+=(aim-env)*Math.min(1,dt*4)
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h)
   if(env>.01){
    const cw=6,rh=8.4,cols=Math.floor((w-8)/cw),rows=9,x0=(w-cols*cw)/2
    if(chars.length!==cols*rows)chars=new Array(cols*rows).fill('')
    ctx.font='500 9px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='middle'
    for(let ci=0;ci<cols;ci++){
     const x=x0+(ci+.5)*cw,top=env*62*shape(x,still)
     for(let r=0;r<rows;r++){
      const yc=r*rh+rh/2,d=top-yc
      if(d<=0)continue
      const n=still?.7:hn(ci,r,Math.floor(t*12)),lv=clamp01((d/(30*Math.max(.45,env))+.3)*(.75+.4*n)),i=ci*rows+r
      if(!chars[i]||!still&&Math.random()<.25)chars[i]=pickChar(lv)
      ctx.fillStyle='rgba('+ink+','+((.25+.75*lv)*Math.min(1,env*3)).toFixed(3)+')';ctx.fillText(chars[i],x,base-yc)
     }
    }
   }
   if(s.words.length<sent)sent=s.words.length
   while(sent<s.words.length){
    const i=sent++,word=spans.current[i];if(!word||still)continue
    const cr=el.getBoundingClientRect(),r=word.getBoundingClientRect(),tx=r.left-cr.left,ty=r.top-cr.top+r.height/2,c=centre()
    for(let k=0;k<Math.min(30,14+s.words[i].length*2);k++){
     const sx=c+(Math.random()-.5)*w*.13,sy=base-env*62*shape(sx,false),x1=tx+Math.random()*r.width,y1=ty+(Math.random()-.5)*r.height*.7
     grains.push({born:t+Math.random()*.3,dur:.42+Math.random()*.22,x0:sx,y0:sy,cx:(sx+x1)/2+(Math.random()-.3)*50,cy:Math.min(sy,y1)-6-Math.random()*26,x1,y1,size:1.5+Math.random()*1.1})
    }
   }
   grains=grains.filter(p=>t-p.born<p.dur*1.45)
   for(const p of grains){
    const u=(t-p.born)/p.dur;if(u<0)continue
    const v=Math.min(1,u),q=v<.5?4*v*v*v:1-(-2*v+2)**3/2,a=1-q,fade=u<=1?1:1-(u-1)/.45
    ctx.fillStyle='rgba('+ink+','+(.95*fade).toFixed(3)+')';ctx.fillRect(a*a*p.x0+2*a*q*p.cx+q*q*p.x1,a*a*p.y0+2*a*q*p.cy+q*q*p.y1,p.size,p.size)
   }
  }
  raf=requestAnimationFrame(tick)
  return ()=>{cancelAnimationFrame(raf);ro?.disconnect();io?.disconnect()}
 },[])
 return <div className="mound" ref={card}><p aria-live="polite">{words.length?words.map((word,i)=><span key={i} ref={e=>{spans.current[i]=e}}>{word}{' '}</span>):'Listening. Speak when you are ready.'}</p><canvas ref={canvas} aria-hidden="true"/></div>
}
