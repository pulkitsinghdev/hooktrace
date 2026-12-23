import {Component,lazy,Suspense,useEffect,useRef,useState,type ReactNode} from 'react'
import {Pause,Play} from 'lucide-react'
import {useDark} from './theme.tsx'

const Particles=lazy(()=>import('./vendor/particle-agent.tsx').then(m=>({default:m.ParticleAgent})))
// What each pose means in HookTrace. A pose is only shown for the matching real state.
export const poses={idle:{label:'Idle',means:'No agent task is active.'},listening:{label:'Listening',means:'You switched the microphone on.'},research:{label:'Research',means:'HookTrace is collecting the recorded attempts for a task.'},reading:{label:'Reading',means:'The task’s evidence is loading.'},
 review:{label:'Review',means:'HookTrace is checking a receipt.'},error:{label:'Error',means:'The last step was refused or failed.'},asleep:{label:'Paused',means:'A task is waiting for a person.'}} as const
export type Pose=keyof typeof poses
const Still=()=><svg className="still" viewBox="0 0 40 44" shapeRendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M14 4h12v2H14zM12 6h2v2h-2zM26 6h2v2h-2zM10 8h2v12h-2zM28 8h2v12h-2zM12 20h2v4h-2zM26 20h2v4h-2zM14 24h2v2h-2zM24 24h2v2h-2zM16 26h8v2h-8zM14 26h2v5h-2zM24 26h2v5h-2zM10 31h5v2h-5zM25 31h5v2h-5zM6 33h4v2H6zM30 33h4v2h-4zM4 35h2v7H4zM34 35h2v7h-2zM16 10h2v2h-2zM20 9h2v2h-2zM24 12h2v2h-2zM15 15h2v2h-2zM21 16h2v2h-2zM12 37h2v2h-2zM18 34h2v2h-2zM25 37h2v2h-2z"/></svg>
class Guard extends Component<{children:ReactNode}>{state={failed:false};static getDerivedStateFromError(){return {failed:true}};render(){return this.state.failed?<Still/>:this.props.children}}
// The drawing loads when it is near the screen. The words beside it always carry the same information.
export function AgentFigure({pose,label}:{pose:Pose,label:string}){
 const box=useRef<HTMLDivElement>(null),[near,arrive]=useState(false),[failed,fail]=useState(false),[playing,play]=useState(true),dark=useDark()
 useEffect(()=>{
  const el=box.current
  if(!el||!window.IntersectionObserver)return
  const o=new IntersectionObserver(([e])=>{if(e.isIntersecting){arrive(true);o.disconnect()}},{rootMargin:'200px'})
  o.observe(el);return ()=>o.disconnect()
 },[])
 return <div className="figure" ref={box} role="group" aria-label={label}>{near&&!failed?<Guard><Suspense fallback={<Still/>}><Particles state={pose} dark={dark} paused={!playing} onUnavailable={()=>fail(true)}/></Suspense></Guard>:<Still/>}
 {near&&!failed&&<button type="button" className="quiet" aria-label={playing?'Pause the figure':'Play the figure'} onClick={()=>play(!playing)}>{playing?<Pause aria-hidden="true"/>:<Play aria-hidden="true"/>}</button>}</div>
}
