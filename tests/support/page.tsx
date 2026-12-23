import {act,type ReactNode} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {expect,vi} from 'vitest'

// Drives a real screen in a simulated browser. Only the network is replaced.
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
// jsdom has no drawing surface. Screens must work without one, so the default here is none.
if(typeof HTMLCanvasElement!=='undefined')HTMLCanvasElement.prototype.getContext=()=>null
export type Call={method:string,path:string,body:Record<string,unknown>|undefined}
export class Refusal{constructor(readonly status:number,readonly body:object|string){}}
type Reply=unknown|((call:Call)=>unknown)
export function network(routes:Record<string,Reply>){
 const calls:Call[]=[]
 vi.stubGlobal('fetch',vi.fn(async(url:string,o:RequestInit={})=>{
  const call:Call={method:o.method??'GET',path:url,body:o.body?JSON.parse(String(o.body)):undefined}
  calls.push(call)
  const key=call.method+' '+url,found=key in routes?key:call.method+' '+url.split('?')[0]
  if(!(found in routes))return new Response(JSON.stringify({error:'No route '+key,code:'missing'}),{status:404})
  const route=routes[found],value=typeof route==='function'?await route(call):route
  return value instanceof Refusal?new Response(typeof value.body==='string'?value.body:JSON.stringify(value.body),{status:value.status}):new Response(JSON.stringify(value))
 }))
 return {calls,routes,sent:(path:string)=>calls.filter(c=>c.method==='POST'&&c.path===path).map(c=>c.body)}
}
let root:Root|undefined,box:HTMLElement|undefined
export const settle=()=>act(async()=>{for(let i=0;i<6;i++)await new Promise(r=>setTimeout(r,0))})
export async function show(node:ReactNode){
 await leave()
 box=document.body.appendChild(document.createElement('div'));root=createRoot(box)
 await act(async()=>root!.render(node));await settle()
}
export async function leave(){
 if(root)await act(async()=>root!.unmount())
 box?.remove();root=undefined;box=undefined
}
export const text=()=>document.body.textContent??''
const label=(e:Element)=>(e.textContent??'').trim()
export function button(name:string,within:ParentNode=document){
 const found=[...within.querySelectorAll('button')].filter(b=>label(b)===name)
 expect(found.length,'button "'+name+'" in: '+text().slice(0,1500)).toBeGreaterThan(0)
 return found[0]
}
export const has=(name:string)=>[...document.querySelectorAll('button')].some(b=>label(b)===name)
export async function click(name:string,within?:ParentNode){
 const b=button(name,within)
 expect(b.disabled,name+' is enabled').toBe(false)
 await act(async()=>b.click());await settle()
}
export function section(heading:string){
 const h=[...document.querySelectorAll('h2,h3')].find(x=>label(x).startsWith(heading))
 expect(h,'heading '+heading).toBeTruthy()
 return h!.parentElement!
}
// Sets a value the way typing or choosing does, so React sees the change.
export async function set(field:Element,value:string|boolean){
 await act(async()=>{
  if(typeof value==='boolean'){if((field as HTMLInputElement).checked!==value)(field as HTMLInputElement).click();return}
  const proto=field instanceof HTMLSelectElement?HTMLSelectElement.prototype:field instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(field,value)
  field.dispatchEvent(new Event(field instanceof HTMLSelectElement?'change':'input',{bubbles:true}))
 })
 await settle()
}
export async function fill(within:ParentNode,values:Record<string,string|boolean>){
 for(const [name,value] of Object.entries(values)){
  const field=within.querySelector('[name="'+name+'"]')
  expect(field,'field '+name).toBeTruthy()
  await set(field!,value)
 }
}
