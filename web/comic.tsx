import type {Scene} from '../src/report/types.ts'

// One small pixel stage for each recorded kind of moment. B is the night-shift worker.
const art:Record<Scene,string>={
 arrivals:'M4 30h14v10H4zM5 31l6 5 6-5v1l-6 5-6-5zM24 26h14v10H24zM25 27l6 5 6-5v1l-6 5-6-5z',delivery:'M6 32h14v10H6zM30 24h22v26H30zM34 28h14v4H34zM22 36h6v2h-6zM40 38l3 3 7-7v3l-7 7-3-3z',
 duplicate:'M4 22h14v10H4zM10 28h14v10H10zM30 20h2v26h-2zM36 24l10 10m0-10L36 34',refused:'M8 24h14v10H8zM32 14h4v36h-4zM38 14h4v36h-4zM44 14h4v36h-4zM30 12h22v3H30z',
 retry:'M14 18h20v2H14zM12 20h2v20h-2zM34 20h2v20h-2zM14 40h20v2H14zM23 24h2v8h-2zM25 30h6v2h-6zM10 14h6v3h-6zM32 14h6v3h-6z','dead-letter':'M8 26h26v18H8zM8 24h26v3H8zM12 30h18v3H12zM19 44h4v8h-4z',
 uncertain:'M16 14h14v4H16zM28 18h4v8h-4zM22 26h7v4h-7zM21 30h4v6h-4zM21 40h4v4h-4z',interrupted:'M26 8h8l-6 14h8L18 44l5-16h-7z',recovery:'M6 44h8v6H6zM14 38h8v12h-8zM22 32h8v18h-8zM30 24h8v26h-8zM38 16h3v10h-3zM41 16h10v6H41z',
 handover:'M8 34h18v3H8zM26 32h6v7h-6zM32 34h18v3H32z',diagnosis:'M12 14h16v2H12zM10 16h2v16h-2zM28 16h2v16h-2zM12 32h16v2H12zM28 32h4v4h-4zM32 36h4v4h-4zM36 40h4v4h-4zM16 22h8v2h-8z',
 quiet:'M22 10h10v4h-6v4h-4zM18 14h4v18h-4zM22 32h14v4H22zM36 26h4v6h-4zM26 18h2v8h-2zM28 26h8v2h-8z','shift-end':'M20 28h20v10H20zM16 38h28v2H16zM28 14h4v8h-4zM10 24h6v3h-6zM44 24h6v3h-6zM6 44h48v2H6z'}
const worry:Scene[]=['uncertain','interrupted','dead-letter','refused']
const Drawing=({scene}:{scene:Scene})=><svg viewBox="0 0 112 60" shapeRendering="crispEdges" aria-hidden="true"><path d="M0 52h112v1H0z" fill="currentColor"/><path d={art[scene]} fill="currentColor" stroke={scene==='duplicate'?'currentColor':'none'} strokeWidth="1.5"/>
 <g transform={'translate('+(worry.includes(scene)?74:66)+' 0)'} fill="currentColor"><path d="M8 18h18v2H8zM6 20h2v14H6zM26 20h2v14h-2zM8 34h18v2H8zM10 38h14v2H10zM8 40h2v10H8zM24 40h2v10h-2zM10 50h4v2h-4zM20 50h4v2h-4z"/><path d={worry.includes(scene)?'M11 25h3v3h-3zM20 25h3v3h-3zM14 30h6v2h-6zM30 18h2v4h-2zM30 24h2v2h-2zM2 38h6v2H2zM26 38h6v2h-6z':'M11 24h2v4h-2zM21 24h2v4h-2zM13 30h2v2h-2zM19 30h2v2h-2zM15 31h4v2h-4zM2 34h2v6H2zM4 40h4v2H4zM26 40h4v2h-4zM30 34h2v6h-2z'}/></g></svg>
export type ComicPanel={n:number,scene:Scene,caption:string,facts?:string[],claim?:string}
export const Comic=({panels,inspect}:{panels:ComicPanel[],inspect?:(claim:string)=>void})=><div className="strip"><h3>Night Shift Comic</h3><div>{panels.map(p=><figure key={p.n} data-scene={p.scene}><Drawing scene={p.scene}/><figcaption>{p.caption}</figcaption>{inspect&&p.claim&&<button type="button" className="quiet" onClick={()=>inspect(p.claim!)}>Evidence<span className="sr"> for panel {p.n}</span></button>}</figure>)}</div></div>
