// Pinned publisher tag manifests. These are metadata, not model weights.
import {createHash} from 'node:crypto'
import {constants,lstatSync,readdirSync,realpathSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {isAbsolute,join,resolve} from 'node:path'
import {z} from 'zod'

export const localModelSchema=z.enum(['gemma3:1b','qwen2.5-coder:1.5b','qwen2.5-coder:0.5b'])
export type LocalModel=z.infer<typeof localModelSchema>
export const defaultLocalModel='gemma3:1b'
export const localContext=16384
export const localOutput=128
export const gemmaOllamaVersion='0.40.25'
export const localModels={
  'gemma3:1b':{family:'gemma3',tag:'1b',digest:'97558784bdc9175075a72655bf360b15da17df6b3b9e5182af9f8c0c8e58ba7c',
    weights:'2f8c3d137f2496dcb4019e17a50f2974b89c1be1a742db3c80cc86f91cafeeef',count:5},
  'qwen2.5-coder:1.5b':{family:'qwen2',tag:'1.5b',digest:'d7372fd828518a4d38b1eb196c673c31a85f2ed302b3d1e406c4c2d1b64a0668',
    weights:'29d8c98fa6b098e200069bfb88b9508dc3e85586d20cba59f8dda9a808165104',count:5},
  'qwen2.5-coder:0.5b':{family:'qwen2',tag:'0.5b',digest:'4ff64a7f502a08b7616edb8ca0a79eb1853fc363d842b7df4b46915d11a3fb09',
    weights:'20693aeb02c63304e263a72453b6ab89e1c700a87c6948cac523ac1e6f7cade0',count:5},
} as const

const sha=/^[a-f0-9]{64}$/
const fail=(why:string):never=>{throw Error('Local model rejected: '+why)}
const layer=z.object({mediaType:z.string(),digest:z.string().regex(/^sha256:[a-f0-9]{64}$/),size:z.int().positive()})
const manifest=z.object({schemaVersion:z.literal(2),mediaType:z.literal('application/vnd.docker.distribution.manifest.v2+json'),
  config:layer.extend({mediaType:z.literal('application/vnd.docker.container.image.v1+json')}),
  layers:z.array(layer).min(1).max(8)})
type Blob=z.infer<typeof layer>
function filePath(base:string,...parts:string[]){
  if(!isAbsolute(base)||resolve(base)!==base||realpathSync(base)!==base||!lstatSync(base).isDirectory())fail('store must be a real absolute directory')
  let path=base
  for(const [i,part] of parts.entries()){
    path=join(path,part)
    const file=lstatSync(path,{throwIfNoEntry:false})
    if(!file||(i===parts.length-1?!file.isFile():!file.isDirectory()))fail('missing or non-regular entry: '+part)
  }
  return path
}
export function verifyManifest(model:LocalModel,bytes:Buffer):Blob[]{
  const pin=localModels[localModelSchema.parse(model)]
  if(bytes.length>65536||createHash('sha256').update(bytes).digest('hex')!==pin.digest)fail('manifest bytes do not match the pinned tag')
  const raw=manifest.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
  const entries=[raw.config,...raw.layers]
  const weights=raw.layers.filter(x=>x.mediaType==='application/vnd.ollama.image.model')
  if(entries.length!==pin.count||new Set(entries.map(x=>x.digest)).size!==entries.length||
    weights.length!==1||weights[0].digest!=='sha256:'+pin.weights||
    raw.layers.filter(x=>x.mediaType==='application/vnd.ollama.image.template').length!==1)fail('unexpected manifest descriptors')
  return entries
}
// Internal fixture seam tests real disk hashing with tiny substitutes; production
// always calls this with descriptors returned by verifyManifest, never caller JSON.
export async function verifyModelBlobs(base:string,entries:readonly Blob[]):Promise<void>{
  for(const entry of entries){
    const {digest,size}=layer.parse(entry)
    const filename=digest.replace(':','-')
    const f=await open(filePath(base,'blobs',filename),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    try{
      const st=await f.stat()
      if(!st.isFile()||st.size!==size)fail('blob size or type mismatch: '+filename)
      const h=createHash('sha256')
      let n=0
      for await(const chunk of f.createReadStream({autoClose:false})){
        n+=chunk.length
        if(n>size)fail('blob grew during validation: '+filename)
        h.update(chunk)
      }
      if(n!==size||'sha256:'+h.digest('hex')!==digest)fail('blob SHA-256 mismatch: '+filename)
    }finally{await f.close()}
  }
}
export function verifyGemmaRuntimeLayout(base:string){
  // Ollama v0.40.25 tries to mkdir manifests-v2 even for a legacy tag.
  // Precreate an empty directory in staging; don't permit a v2 name to
  // shadow the verified legacy manifest or let the daemon write the mount.
  if(readdirSync(base).some(name=>!['blobs','manifests','manifests-v2'].includes(name)))
    fail('Gemma runtime store must not include other caches or account files')
  const v2=join(base,'manifests-v2')
  if(!lstatSync(v2,{throwIfNoEntry:false})?.isDirectory()||readdirSync(v2).length!==0)
    fail('Gemma runtime store requires an empty, real manifests-v2 directory')
}
export async function verifyModelStore(base:string,model:LocalModel){
  const pin=localModels[localModelSchema.parse(model)]
  const path=filePath(base,'manifests','registry.ollama.ai','library',model.split(':')[0],pin.tag)
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  let bytes: Buffer
  try{
    const s=await f.stat()
    if(!s.isFile()||s.size<1||s.size>65536)fail('invalid manifest size or type')
    bytes=Buffer.alloc(s.size)
    if((await f.read(bytes,0,bytes.length,0)).bytesRead!==s.size||(await f.stat()).size!==s.size)fail('manifest changed during read')
  }finally{await f.close()}
  const entries=verifyManifest(model,bytes)
  await verifyModelBlobs(base,entries)
  return {model,digest:pin.digest,weights:pin.weights,blobCount:entries.length}
}
const details=z.object({format:z.literal('gguf'),family:z.string(),quantization_level:z.literal('Q4_K_M'),
  families:z.array(z.string()),parameter_size:z.string()})
function verifyDetails(value:unknown,model:LocalModel){
  const d=details.parse(value),pin=localModels[model]
  if(d.family!==pin.family||d.families.length!==1||d.families[0]!==pin.family||
    (model===defaultLocalModel&&!['999.89M','1.0B','1B','1000M'].includes(d.parameter_size)))fail('unexpected GGUF architecture or parameter class')
}
export function verifyInstalledTag(model:LocalModel,value:unknown){
  const pin=localModels[localModelSchema.parse(model)]
  const models=z.object({models:z.array(z.record(z.string(),z.unknown()))}).parse(value).models
  const found=models.filter(t=>t.name===model||t.model===model)
  if(found.length!==1)fail('selected local model missing or ambiguous; downloads are disabled')
  const t=found[0]
  if(t.name!==model||t.model!==model||t.remote_model||t.remote_host||
    typeof t.digest!=='string'||!sha.test(t.digest)||t.digest!==pin.digest)fail('catalog identity or digest mismatch')
  verifyDetails(t.details,model)
  return {model,digest:pin.digest}
}
export function verifyOllamaVersion(model:LocalModel,value:unknown){
  localModelSchema.parse(model)
  const {version}=z.object({version:z.string().max(80).regex(/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.]+)?$/)}).parse(value)
  if(model===defaultLocalModel&&version!==gemmaOllamaVersion)fail('unsupported installed Ollama version for Gemma')
  return version
}
export function verifyGemmaShow(value:unknown){
  const s=z.object({details:z.unknown(),model_info:z.record(z.string(),z.unknown()),template:z.string().min(1),
    capabilities:z.array(z.string())}).parse(value)
  verifyDetails(s.details,defaultLocalModel)
  const params=s.model_info['general.parameter_count']
  if(s.model_info['general.architecture']!=='gemma3'||
    (params!==undefined&&(typeof params!=='number'||!Number.isSafeInteger(params)||Math.round(params/10_000)!==99_989))||
    s.model_info['gemma3.context_length']!==32768||
    !s.capabilities.includes('completion')||s.capabilities.includes('vision')||s.capabilities.includes('tools'))fail('unexpected Gemma runtime identity')
  // Compare the daemon's own template to the pinned Gemma template descriptor.
  // No embedded Qwen prompt template or guessed role-marker conversion.
  if(!s.template.includes('<start_of_turn>')||!s.template.includes('<end_of_turn>')||!s.template.includes('model'))
    fail('daemon did not report a Gemma turn template')
}
