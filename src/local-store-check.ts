// Standalone, read-only inventory for staging; no socket, daemon, or child process.
import {defaultLocalModel,localModelSchema,verifyModelStore} from './local-model.ts'

try{
  const [base,tag,...extra]=process.argv.slice(2)
  if(!base||extra.length)throw Error('Usage: npm run local:verify-store -- /absolute/path [model]')
  const model=localModelSchema.parse(tag??defaultLocalModel)
  console.log(JSON.stringify({...await verifyModelStore(base,model),inference:false}))
}catch(e){
  console.error(e instanceof Error?e.message:'Store verification failed')
  process.exitCode=1
}
