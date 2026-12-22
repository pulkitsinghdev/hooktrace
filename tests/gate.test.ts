import {afterEach,expect,it,vi} from 'vitest'
import * as worker from '../src/worker.ts'
import {lookup} from '../src/gate.ts'

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals()})
const sha='1'.repeat(40)
const when='2026-12-21T10:00:00Z'
const latest={key:'current',revision:sha,date:'2026-12-21T10:01:00Z'}
function setup(analysis:object,status:object){
 const source=worker.source('sample/write.ts')
 vi.stubEnv('SONAR_TOKEN','fixture')
 vi.stubEnv('SONAR_PROJECT_KEY','sample')
 vi.spyOn(worker,'revision').mockReturnValue(sha)
 vi.spyOn(worker,'git').mockImplementation(args=>args[0]==='branch'?'main':args[0]==='show'?source.trim():'')
 const send=vi.fn().mockResolvedValueOnce(Response.json({analyses:[analysis]}))
   .mockResolvedValueOnce(Response.json({projectStatus:status}))
 vi.stubGlobal('fetch',send)
 return {send,patch:{...worker.empty('tirion','test'),ok:true,digest:worker.hash(source),at:when}}
}
it.each(['OK','ERROR'])('looks up a matching analysis by id and preserves %s',async status=>{
 const {send,patch}=setup(latest,{status,ignoredConditions:false})
 expect(await lookup(patch)).toMatchObject({status,revision:sha,analysis:latest.key,project:'sample',analyzedAt:latest.date})
 expect(send.mock.calls[1][0]).toContain('analysisId=current')
})
it.each([{...latest,revision:'other'},{...latest,date:'2026-12-20T10:00:00Z'},{...latest,key:''}])('blocks stale or unrelated analysis %j',async analysis=>{
 const {send,patch}=setup(analysis,{status:'OK'})
 expect((await lookup(patch)).status).toBe('pending')
 expect(send).toHaveBeenCalledTimes(1)
})
it('does not promote ignored conditions or a changed checkout',async()=>{
 const {patch}=setup(latest,{status:'OK',ignoredConditions:true})
 expect((await lookup(patch)).status).toBe('pending')
 expect((await lookup({...patch,digest:'changed'})).status).toBe('pending')
})
