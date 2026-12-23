// Runs the whole test suite with coverage and adds the lines that its separate processes executed.
import {spawnSync} from 'node:child_process'
import {mkdirSync,readdirSync,readFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import convert from 'ast-v8-to-istanbul'
import coverage from 'istanbul-lib-coverage'
import report from 'istanbul-lib-report'
import reports from 'istanbul-reports'
import {parseAstAsync} from 'vite'

const output=resolve('coverage'),dir=resolve('node_modules/.cache/hooktrace-child-coverage')
rmSync(dir,{recursive:true,force:true});mkdirSync(dir,{recursive:true})
const include=['{src,sample,web,fixtures,scripts}/**/*.{ts,tsx,js,mjs}','vite.config.ts','eslint.config.js'].map(g=>'--coverage.include='+g)
const run=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--coverage','--coverage.reporter=json',...include,...process.argv.slice(2)],{stdio:'inherit',env:{...process.env,HOOKTRACE_CHILD_COVERAGE:dir}})
if(run.status!==0)process.exit(run.status??1)

const map=coverage.createCoverageMap(JSON.parse(readFileSync(join(output,'coverage-final.json'),'utf8')))
const read=name=>{try{return JSON.parse(readFileSync(join(dir,name),'utf8'))}catch{return undefined}}
const names=readdirSync(dir),sources=new Map(names.filter(n=>n.startsWith('source-')).map(read).filter(Boolean).map(s=>[s.url,s]))
for(const s of sources.values()){s.ast=await parseAstAsync(s.code);s.map=JSON.parse(s.map);s.map.sources=[s.url]}
// The end of a line is Infinity here and null after a trip through JSON.
const at=l=>[l.start.line,l.start.column,l.end.line,Number.isFinite(l.end.column)?l.end.column:'end'].join(':')
// Adds hits only to places that the main report already lists, so a process can never add or remove places to cover.
function add(main,child){
 for(const [places,hits,where] of [['statementMap','s',at],['fnMap','f',f=>at(f.loc)]]){
  const found=new Map(Object.entries(child[places]).map(([id,p])=>[where(p),child[hits][id]]))
  for(const [id,p] of Object.entries(main[places]))main[hits][id]+=found.get(where(p))??0
 }
 const found=new Map(Object.entries(child.branchMap).map(([id,b])=>[b.type+at(b.loc),child.b[id]]))
 for(const [id,b] of Object.entries(main.branchMap)){const more=found.get(b.type+at(b.loc));if(more?.length===main.b[id].length)main.b[id]=main.b[id].map((n,i)=>n+more[i])}
}
let processes=0
for(const name of names.filter(n=>n.startsWith('coverage-'))){
 const saved=read(name);if(!saved)continue
 processes++
 for(const {url,functions} of saved.result){
  const s=sources.get(url),file=s&&fileURLToPath(url)
  if(!s||!map.data[file])continue
  const child=await convert({code:s.code,sourceMap:s.map,ast:s.ast,coverage:{functions,url},wrapperLength:0})
  if(child[file])add(map.fileCoverageFor(file).data,child[file])
 }
}
rmSync(dir,{recursive:true,force:true})
console.log('Added the lines executed by',processes,'separate processes')
const context=report.createContext({dir:output,coverageMap:map})
for(const kind of ['lcovonly','text'])reports.create(kind,{projectRoot:process.cwd()}).execute(context)
