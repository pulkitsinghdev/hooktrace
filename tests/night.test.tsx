import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {simulate,scenarios} from '../web/simulate.ts'
import {Night,Showcase,tagline} from '../web/night.tsx'
import {links,Public} from '../web/pages.tsx'
import {Entry} from '../web/entry.tsx'
import type {Config} from '../web/api.ts'
import showcase from '../web/showcase.json'
import type {PublicReport} from '../src/report/types.ts'

const config:Config={accounts:'email',signup:'open',accessCode:true,captcha:'site-key',contact:null}
it('labels a simulated night and never credits it to agents',()=>{
 const html=renderToStaticMarkup(<Night report={simulate(scenarios.map(s=>s.id))}/>)
 expect(html).toContain('SYNTHETIC PLAYGROUND DATA');expect(html).toContain('SIMULATED');expect(html).not.toContain('Your agents worked')
 for(const part of ['Trust Ledger','Night Shift Comic','Recovery Replay','Needs your decision','Handovers','Waiting only for a person','Idle'])expect(html).toContain(part)
 expect(html).toContain('data-scene="uncertain"')
})
it('presents the real run with its limits and no private identifiers',()=>{
 const html=renderToStaticMarkup(<Showcase report={showcase as PublicReport}/>)
 expect(html).toContain(renderToStaticMarkup(<>{tagline}</>));expect(html).toContain('13 of 13 audits succeeded in 6 h 3 min');expect(html).toContain('They changed no code');expect(html).toContain('you cannot check them from here')
 expect(JSON.stringify(showcase)).not.toMatch(/sess|receipt [a-f0-9]{8}|\/srv|\/home|2026-12/)
})
it('renders every public page',()=>{
 for(const [id,title] of links)expect(renderToStaticMarkup(<Public page={id} contact="https://example.com/help"/>)).toContain('<h1 tabindex="-1">'+title+'</h1>')
})
it('asks for terms and a challenge when registration needs them, and says when it is closed',()=>{
 const show=(c:Config,kind?:'reset')=>renderToStaticMarkup(<Entry config={c} link={kind?{kind,token:'secret-token'}:undefined} invited={false} entered={()=>{}}/>)
 expect(show(config)).toContain('type="email"');expect(show({...config,signup:'closed'})).not.toContain('Create an account')
 const reset=show(config,'reset');expect(reset).toContain('Choose a new password');expect(reset).not.toContain('secret-token')
 expect(show({...config,accounts:'local'})).toContain('Username')
})
