import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {describe,expect,it,onTestFinished} from 'vitest'
import {defaultLocalModel,localModelSchema,localModels,verifyGemmaRuntimeLayout,verifyGemmaShow,verifyInstalledTag,verifyManifest,verifyModelBlobs,verifyModelStore,verifyOllamaVersion} from '../src/local-model.ts'
import {isolatedProfile,auditInstructions,checkWireReply,localArgs,parseLocalResult,prepareNativeChat} from '../src/local-tirion.ts'

const gemma=defaultLocalModel,pin=localModels[gemma]
const manifest=readFileSync(new URL('../fixtures/local-model-manifests/gemma3-1b.json',import.meta.url))
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
function fixture(){
  const root=mkdtempSync(join(tmpdir(),'hooktrace-gemma-test-'))
  onTestFinished(()=>rmSync(root,{force:true,recursive:true}))
  mkdirSync(join(root,'blobs'))
  return root
}
const details={format:'gguf',family:'gemma3',families:['gemma3'],parameter_size:'1000M',quantization_level:'Q4_K_M'}
const row={name:gemma,model:gemma,digest:pin.digest,details}
const show={details,capabilities:['completion'],template:'<start_of_turn>model\n<end_of_turn>',
  model_info:{'general.architecture':'gemma3','general.parameter_count':999_890_000,'gemma3.context_length':32768}}
describe('pinned Gemma store and installed identity',()=>{
  it('accepts exact public manifest bytes and verifies each expected descriptor',()=>{
    const blobs=verifyManifest(gemma,manifest)
    expect(blobs).toHaveLength(5)
    expect(blobs.filter(x=>x.mediaType==='application/vnd.ollama.image.model')).toEqual([
      expect.objectContaining({digest:'sha256:'+pin.weights,size:806058400}),
    ])
    for(const q of ['qwen2.5-coder:1.5b','qwen2.5-coder:0.5b'] as const){
      const file=q.replace(':','-')+'.json'
      expect(verifyManifest(q,readFileSync(new URL('../fixtures/local-model-manifests/'+file,import.meta.url)))).toHaveLength(5)
    }
  })
  it('rejects reserialized manifests and a modified layer digest',()=>{
    expect(()=>verifyManifest(gemma,Buffer.concat([manifest,Buffer.from('\n')]))).toThrow(/pinned tag/)
    expect(()=>verifyManifest(gemma,Buffer.from(manifest.toString().replace(pin.weights,'a'.repeat(64))))).toThrow(/pinned tag/)
  })
  it('rejects a valid Gemma manifest under a different allowed tag or unapproved model',()=>{
    expect(()=>verifyManifest('qwen2.5-coder:1.5b',manifest)).toThrow()
    for(const tag of ['gemma3','gemma3:latest','gemma3:1b-it-q4_K_M','gemma3:1b-cloud','../gemma3:1b'])expect(localModelSchema.safeParse(tag).success).toBe(false)
  })
  it('rejects missing blobs using the real manifest and layout',async()=>{
    const store=fixture(),dest=join(store,'manifests','registry.ollama.ai','library','gemma3')
    mkdirSync(dest,{recursive:true});writeFileSync(join(dest,'1b'),manifest)
    await expect(verifyModelStore(store,gemma)).rejects.toThrow(/missing or non-regular entry: sha256-/)
  })
  it('reads and hashes every fixture blob and rejects a same-size tampered file',async()=>{
    const store=fixture(), entries=['alpha','beta'].map(str=>{
      const b=Buffer.from(str),d=hash(b)
      writeFileSync(join(store,'blobs','sha256-'+d),b)
      return {mediaType:'fixture',digest:'sha256:'+d,size:b.length}
    })
    await expect(verifyModelBlobs(store,entries)).resolves.toBeUndefined()
    writeFileSync(join(store,'blobs',entries[1].digest.replace(':','-')),'BEta')
    await expect(verifyModelBlobs(store,entries)).rejects.toThrow(/SHA-256 mismatch/)
  })
  it.skipIf(process.platform==='win32')('rejects a linked blob even with matching content',async()=>{
    const store=fixture(),b=Buffer.from('local'),d=hash(b)
    const original=join(store,'real');writeFileSync(original,b);symlinkSync(original,join(store,'blobs','sha256-'+d))
    await expect(verifyModelBlobs(store,[{mediaType:'fixture',digest:'sha256:'+d,size:b.length}])).rejects.toThrow(/non-regular entry/)
  })
  it('requires an empty v2 index beside the verified legacy manifest for the read-only 0.40.25 runtime',()=>{
    const store=fixture(),v2=join(store,'manifests-v2')
    expect(()=>verifyGemmaRuntimeLayout(store)).toThrow(/empty/)
    mkdirSync(v2)
    expect(()=>verifyGemmaRuntimeLayout(store)).not.toThrow()
    writeFileSync(join(v2,'potential-shadow'),'not a verified manifest')
    expect(()=>verifyGemmaRuntimeLayout(store)).toThrow(/empty/)
  })
  it('requires both catalog names, the exact digest, and Gemma GGUF identity',()=>{
    expect(verifyInstalledTag(gemma,{models:[row]})).toEqual({model:gemma,digest:pin.digest})
    for(const bad of [{...row,model:'qwen2.5-coder:1.5b'},{...row,name:'gemma3:latest'},
      {...row,digest:pin.digest.slice(0,12)+'a'.repeat(52)},{...row,remote_host:'cloud'},
      {...row,details:{...details,family:'qwen2'}},{...row,details:{...details,quantization_level:'Q8_0'}}]){
      expect(()=>verifyInstalledTag(gemma,{models:[bad]})).toThrow()
    }
    expect(()=>verifyInstalledTag(gemma,{models:[row,{...row,name:'alias'}]})).toThrow()
  })
  it('checks the exact pinned 999.89M spelling on both runtime metadata paths',()=>{
    const liveDetails={...details,parameter_size:'999.89M'}
    expect(verifyInstalledTag(gemma,{models:[{...row,details:liveDetails}]}).digest).toBe(pin.digest)
    expect(()=>verifyGemmaShow({...show,details:liveDetails})).not.toThrow()
    for(const parameter_size of ['999.88M','999.90M','999.89M-cloud','2B'])
      expect(()=>verifyInstalledTag(gemma,{models:[{...row,details:{...details,parameter_size}}]})).toThrow()
  })
  it('requires the exact supported native daemon version',()=>{
    expect(verifyOllamaVersion(gemma,{version:'0.40.25'})).toBe('0.40.25')
    for(const version of ['0.40.24','0.40.25-rc0','unknown','0.40.26'])expect(()=>verifyOllamaVersion(gemma,{version})).toThrow()
  })
  it('refuses mismatched /api/show metadata',()=>{
    expect(()=>verifyGemmaShow(show)).not.toThrow()
    for(const meta of [{...show.model_info,'general.architecture':'qwen2'},
      {...show.model_info,'general.parameter_count':2_000_000_000},{...show.model_info,'gemma3.context_length':4096}]){
      expect(()=>verifyGemmaShow({...show,model_info:meta})).toThrow()
    }
    expect(()=>verifyGemmaShow({...show,capabilities:['completion','tools']})).toThrow()
    expect(()=>verifyGemmaShow({...show,template:'<|im_start|>assistant'})).toThrow()
  })
})
describe('Gemma native transport contract (synthetic)',()=>{
  const prompt='Assess the synthetic sample'
  const request={model:gemma,messages:[{role:'system',content:'One finding only'},{role:'user',content:prompt}],options:{num_ctx:32768}}
  it('creates only a loopback witness profile with retry windows disabled',()=>{
    const profile=isolatedProfile('http://127.0.0.1:40551')
    expect(profile).toContain('base_url = "http://127.0.0.1:40551/api"')
    expect(profile.match(/ = 0$/gm)).toHaveLength(5)
    for(const url of ['http://localhost:40551','http://127.0.0.1:11434','http://127.0.0.1:40551/api','https://example.com'])
      expect(()=>isolatedProfile(url)).toThrow()
  })
  it('binds the exact task in Tirion runtime context without choosing the verdict',()=>{
    const contents=[auditInstructions,'<context_fragment id="memory.catalog"','<context_fragment id="session.canvases_folder"',prompt,
      'Tirion runtime access rules revision 1','Tirion runtime directive revision 1','Tirion runtime mode directive revision 1',
      'Active user instructions for this task','Runtime snapshot']
    const messages=contents.map((content,i)=>({role:i?'user':'system',content}))
    const input={...request,messages}
    const chat=JSON.parse(prepareNativeChat(input,gemma,prompt,'diagnosis'))
    const fragments=[...contents.slice(0,3),...contents.slice(4),prompt]
    expect(chat.messages).toEqual([{role:'user',content:fragments.join('\n\n')}])
    expect(chat.format.required).toEqual(['count','finding'])
    expect(chat.format.properties.count).toEqual({type:'integer'})
    expect(chat.format.properties.finding.enum).toEqual(['duplicate-credit','no-fault-observed','uncertain'])
    expect(JSON.parse(prepareNativeChat(input,gemma,prompt,'remediation')).format.properties.decision.enum)
      .toEqual(['recommend-idempotency','no-change','block'])
    for(const bad of [messages.slice(0,4),messages.toReversed(),[...messages,messages[3]],messages.with(4,messages[3]),
      messages.with(8,{role:'user',content:'replacement'}),messages.with(3,{role:'user',content:prompt+' '})])
      expect(()=>prepareNativeChat({...request,messages:bad},gemma,prompt,'diagnosis')).toThrow()
    expect(()=>prepareNativeChat({...input,format:'json'},gemma,prompt,'diagnosis')).toThrow()
  })
  it('uses the selected Gemma tag and preserves native messages with a 16K request cap',()=>{
    expect(localArgs(gemma)).toContain(gemma)
    expect(JSON.parse(prepareNativeChat(request,gemma,prompt))).toEqual({...request,think:false,options:{num_ctx:16384,num_predict:128}})
  })
  it('rejects tools, wrong model, prompt changes, raw templating or unsupported thinking',()=>{
    for(const delta of [{tools:[{type:'function'}]}, {model:'gemma3:latest'},{think:true},{raw:true},{template:'override'},{runner:'other'}]){
      expect(()=>prepareNativeChat({...request,...delta},gemma,prompt)).toThrow()
    }
    expect(()=>prepareNativeChat(request,gemma,'different')).toThrow()
  })
  it('cross-checks synthetic Gemma stop, reply model, final output and usage without stripping markers',()=>{
    const w={model:gemma,message:{role:'assistant',content:'{"finding":"uncertain"}'},done:true,
      done_reason:'stop',prompt_eval_count:125,eval_count:9}
    const ollama=checkWireReply(Buffer.from(JSON.stringify(w)),gemma)
    const native=parseLocalResult(JSON.stringify({session_id:'sess_gemma_fixture',exit_code:0,provider:'ollama',effective_model:gemma,
      final_text:w.message.content,outcome:{status:'completed'},approval_bypass:false,sandbox_degraded:false,
      usage:{turn:{input_tokens:125,output_tokens:9,provider_request_attempts:1}}}),gemma,prompt)
    expect(native).toMatchObject(ollama)
    expect(()=>checkWireReply(Buffer.from(JSON.stringify({...w,model:'qwen2.5-coder:1.5b'})),gemma)).toThrow()
    expect(()=>checkWireReply(Buffer.from(JSON.stringify({...w,message:{...w.message,thinking:'hidden'}})),gemma)).toThrow()
  })
})
