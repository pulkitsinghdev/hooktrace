import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {createHash,randomUUID} from 'node:crypto'
import {Edition,interactive,localStory,publicPackage} from '../web/edition.tsx'
import type {Run} from '../web/data.ts'

it('labels uncertainty, escapes private HTML and restricts public exports to typed totals',async()=>{
 const run:Run={meta:{id:randomUUID(),mode:'audit',revision:'private',start:new Date().toISOString()},state:'Uncertain',history:[]}
 const s=localStory(run)
 expect(renderToStaticMarkup(<Edition story={s}/>)).not.toContain('Your agents worked')
 expect(s.panels).not.toContain('Baton received.')
 expect(s.entries.at(-1)?.trust).toBe('Uncertain')
 s.actions.push('<script>private-value</script>')
 expect(interactive(s)).not.toContain('<script>')
 const result=await publicPackage(s)
 expect(JSON.stringify(result)).not.toContain('private')
 expect(JSON.stringify(result)).not.toContain(run.meta.id)
 expect(result.manifest.digest).toBe(createHash('sha256').update(JSON.stringify(result.summary)).digest('hex'))
})
