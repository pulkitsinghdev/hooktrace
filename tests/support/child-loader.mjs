/* global URL */
// Coverage runs load the real commands through this hook instead of tsx. Both use esbuild. This one also keeps
// the converted code and its source map, so that the hits of a separate process map to the original lines.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {transformSync} from 'esbuild'
const root=new URL('../../',import.meta.url).href,dir=process.env.NODE_V8_COVERAGE
registerHooks({load(url,context,next){
 if(!url.startsWith(root)||url.includes('/node_modules/')||!/\.(ts|mjs)$/.test(url))return next(url,context)
 const {code,map}=transformSync(readFileSync(fileURLToPath(url),'utf8'),{loader:'ts',format:'esm',target:'node22',sourcemap:'external',sourcefile:fileURLToPath(url)})
 writeFileSync(join(dir,'source-'+createHash('sha256').update(url).digest('hex')+'.json'),JSON.stringify({url,code,map}))
 return {format:'module',source:code,shortCircuit:true}
}})
