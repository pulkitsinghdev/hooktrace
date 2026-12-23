import {useEffect,useRef,useState} from 'react'
import {Pause,Play} from 'lucide-react'
import {isDark,watchTheme} from './theme.tsx'

// The HookTrace signal box: events travel along the wire, one falls, and it is put back on the line.
// Drawn by hand in code at a low resolution with ordered dithering, so there are only two colours.
const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5]
export type Place={W:number,H:number,ground:number,box:number,poles:number[]}
export function place(W:number,H:number):Place{
 const box=W-(W<200?92:118),poles:number[]=[]
 for(let x=box-30;x>-50;x-=48)poles.unshift(x)
 return {W,H,ground:H-26,box,poles}
}
// Height of the main wire. It sags between poles and ends at the signal box.
export function wire(p:Place,x:number){
 const top=p.ground-48,points=[...p.poles,p.box]
 if(x>=p.box+78)return p.ground-60+Math.round((x-p.box-78)*.12)
 const i=points.findIndex((v,n)=>x>=v&&x<=(points[n+1]??v)),a=points[Math.max(i,0)],b=points[Math.max(i,0)+1]??a+48
 const u=(x-a)/(b-a||1),end=b===p.box?p.ground-60:top
 return Math.round(top+(end-top)*u+4*u*(1-u)*6)
}
export function landscape(p:Place,night:boolean){
 const {W,H,ground,box}=p,lit=new Float32Array(W*H),line=night?1:0
 const put=(x:number,y:number,v:number)=>{x=Math.round(x);y=Math.round(y);if(x>=0&&y>=0&&x<W&&y<H)lit[y*W+x]=v}
 const rect=(x:number,y:number,w:number,h:number,v:number)=>{for(let j=0;j<h;j++)for(let i=0;i<w;i++)put(x+i,y+j,v)}
 const disc=(cx:number,cy:number,r:number,v:number)=>{for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)if(x*x+y*y<=r*r+1)put(cx+x,cy+y,v)}
 const sunX=Math.round(W*.46),sunY=ground-20,r=W<200?17:26
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const h=Math.min(1,y/ground),d=Math.hypot(x-sunX,y-sunY)
  let v=night?.3*h**6:1-.34*h**7
  if(!night&&d>r+3)v-=Math.max(0,.3-(d-r)/90)*(Math.floor(d/5)%2?1:.25)
  if(!night&&d<=r)v=1
  if(!night&&d>r&&d<=r+1)v=0
  const far=ground-13+Math.sin(x*.05+1)*5+Math.sin(x*.13)*2,near=ground-3+Math.sin(x*.037)*4+Math.sin(x*.21)*1.2
  if(y>=far)v=night?.17-(y-far)*.008:.56-(y-far)*.012
  if(y>=near)v=night?.07:.2
  if(y>=ground+4)v=night?Math.max(0,.13-(y-ground)*.008):.06
  lit[y*W+x]=v
 }
 if(night){
  for(let i=0;i<W*.55;i++){const n=Math.sin(i*127.1)*43758.5453,m=Math.sin(i*311.7)*24634.6345;const x=Math.floor((n-Math.floor(n))*W),y=Math.floor((m-Math.floor(m))**1.4*(ground-40));put(x,y,1);if(i%11===0){put(x+1,y,1);put(x-1,y,1);put(x,y+1,1);put(x,y-1,1)}}
  const mx=W-24,my=W<200?16:26;disc(mx,my,9,1);disc(mx-4,my-3,8,0)
 }
 // Grass and stones in the foreground.
 for(let i=0;i<W;i+=3){const n=Math.sin(i*12.9)*43758.5;if(n-Math.floor(n)>.45)rect(i,ground+2-Math.floor((n-Math.floor(n))*4),1,4,line)}
 // Poles and wires.
 for(const x of p.poles){rect(x,ground-50,2,54,line);rect(x-7,ground-46,16,2,line);rect(x-5,ground-41,12,1,line);for(const o of [-6,0,7])rect(x+o,ground-49,2,3,line)}
 for(let x=0;x<W;x++)if(x<box||x>box+78){put(x,wire(p,x),line);if(x<box&&x%2)put(x,wire(p,x)+5,line)}
 // The signal box, with somebody on the night shift.
 const wall=night?0:1
 rect(box+8,ground-34,62,38,night?.32:.45);for(let y=ground-34;y<ground+4;y+=4){rect(box+8,y,62,1,line);for(let x=box+8+(y%8?0:4);x<box+70;x+=8)rect(x,y,1,4,line)}
 rect(box+30,ground-20,14,24,wall);rect(box+30,ground-20,14,1,line);rect(box+30,ground-20,1,24,line);rect(box+43,ground-20,1,24,line);rect(box+40,ground-9,1,2,line)
 rect(box-1,ground-67,80,34,line);rect(box,ground-66,78,32,wall)
 rect(box+4,ground-62,70,20,line);rect(box+5,ground-61,68,18,1)
 disc(box+31,ground-53,4,0);rect(box+25,ground-48,13,5,0);rect(box+27,ground-49,9,1,0);rect(box+37,ground-46,6,2,0)
 rect(box+45,ground-55,13,9,0);rect(box+47,ground-53,9,5,1);rect(box+48,ground-51,4,1,0);rect(box+48,ground-49,6,1,0);rect(box+49,ground-46,5,2,0);rect(box+20,ground-44,44,1,0)
 rect(box+64,ground-52,1,8,0);rect(box+62,ground-53,5,2,0);rect(box+10,ground-56,6,8,0);rect(box+11,ground-55,4,6,1);rect(box+13,ground-54,1,3,0);rect(box+13,ground-52,2,1,0)
 for(const x of [21,58])rect(box+x,ground-61,1,18,0)
 for(let y=ground-40;y<ground-35;y+=2)rect(box+4,y,70,1,line)
 for(let j=0;j<6;j++)rect(box-7+j,ground-73+j,92-2*j,1,j%2&&night?0:line);rect(box-8,ground-67,94,2,line)
 rect(box+60,ground-88,1,16,line);for(const [y,w] of [[88,9],[84,7],[80,5]])rect(box+60-(w>>1),ground-y,w,1,line)
 for(let i=0;i<9;i++){rect(box-4-i*3,ground-34+i*4,5,1,line);rect(box-4-i*3,ground-34+i*4,1,4,line)}
 const out=new Uint8Array(W*H)
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)out[y*W+x]=lit[y*W+x]>(bayer[(y%4)*4+x%4]+.5)/16?1:0
 return out
}
// Where each envelope is at a given second. The third one falls, waits, and is put back.
export function envelopes(p:Place,t:number){
 const speed=22,gap=46,span=p.W+gap,out:{x:number,y:number,down:boolean}[]=[]
 for(let i=0;i*gap<span;i++){
  const x=(t*speed+i*gap)%span,cycle=Math.floor((t*speed+i*gap)/span),fall=p.poles.at(-2)!+20
  if(x>p.box-2&&x<p.box+80)continue
  if((i+cycle)%3===2&&x>fall&&x<fall+40){const u=(x-fall)/40,floor=p.ground,from=wire(p,fall);out.push({x:fall+Math.round(u*40),y:u<.3?Math.min(floor,Math.round(from+(floor-from)*(u/.3)**2)):u<.6?floor:Math.round(floor+(wire(p,Math.round(x))-floor)*((u-.6)/.4)),down:true});continue}
  out.push({x:Math.round(x),y:wire(p,Math.round(x)),down:false})
 }
 return out
}
export function Scene(){
 const canvas=useRef<HTMLCanvasElement>(null),[playing,play]=useState(()=>!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches),moving=useRef(playing)
 useEffect(()=>{moving.current=playing},[playing])
 useEffect(()=>{
  const el=canvas.current,ctx=el?.getContext('2d')
  if(!el||!ctx)return
  let p=place(1,1),still:ImageData|undefined,frame=0,time=6,last=0,seen=true,ink='#000',paper='#fff'
  const paint=()=>{
   if(!still)return
   ctx.putImageData(still,0,0)
   for(const e of envelopes(p,time)){ctx.fillStyle=ink;ctx.fillRect(e.x-3,e.y-3,8,6);ctx.fillStyle=paper;ctx.fillRect(e.x-2,e.y-2,6,4);ctx.fillStyle=ink;ctx.fillRect(e.x-2,e.y-2,1,1);ctx.fillRect(e.x+3,e.y-2,1,1);ctx.fillRect(e.x-1,e.y-1,1,1);ctx.fillRect(e.x+2,e.y-1,1,1);ctx.fillRect(e.x,e.y,2,1)
    if(e.down){ctx.fillRect(p.box+58,p.ground-91,5,3)}}
  }
  const size=()=>{
   const r=el.getBoundingClientRect();if(!r.width||!r.height)return
   const scale=Math.max(2,Math.round(r.width/(r.width<700?150:350)))
   p=place(Math.ceil(r.width/scale),Math.ceil(r.height/scale));el.width=p.W;el.height=p.H
   const night=isDark(),bits=landscape(p,night),light=night?[236,233,225]:[246,245,241],dark=night?[21,21,20]:[27,26,24]
   ink='rgb('+(night?light:dark)+')';paper='rgb('+(night?dark:light)+')'
   still=ctx.createImageData(p.W,p.H)
   for(let i=0;i<bits.length;i++){const c=bits[i]?light:dark;still.data.set([c[0],c[1],c[2],255],i*4)}
   paint()
  }
  // Twelve steps a second is enough for pixel art, and nothing runs while it cannot be seen.
  const tick=(now:number)=>{frame=requestAnimationFrame(tick);if(!moving.current||!seen||document.hidden||now-last<83)return;time+=last?Math.min(.1,(now-last)/1000):0;last=now;paint()}
  size();frame=requestAnimationFrame(tick)
  const ro=window.ResizeObserver&&new ResizeObserver(size),io=window.IntersectionObserver&&new IntersectionObserver(([x])=>{seen=x.isIntersecting}),off=watchTheme(size)
  ro?.observe(el);io?.observe(el)
  return ()=>{cancelAnimationFrame(frame);ro?.disconnect();io?.disconnect();off()}
 },[])
 return <div className="scene"><canvas ref={canvas} role="img" aria-label="Pixel drawing of a signal box beside a telegraph line. Envelopes travel along the wire. One falls to the ground and is put back on the line."/>
 <button type="button" className="quiet" aria-label={playing?'Pause the drawing':'Play the drawing'} onClick={()=>play(!playing)}>{playing?<Pause aria-hidden="true"/>:<Play aria-hidden="true"/>}</button></div>
}
