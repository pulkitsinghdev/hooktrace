import {execFileSync} from 'node:child_process'
const [major,minor]=process.versions.node.split('.').map(Number)
if(major<22 || major===22 && minor<18) throw Error('Use Node 22.18+ or Node 24 LTS')
// Loaded after the version check, because older Node releases cannot read TypeScript.
const {executable}=await import('../src/executable.ts')
console.log(process.version,execFileSync(executable('git'),['--version'],{encoding:'utf8'}).trim())
const core=await import('@future-agi/omega-core')
const sdk=await import('@future-agi/omega-sdk')
for(const name of ['AgentWorkflowRunner','OmegaRuntime','ProviderRegistry','ToolRegistry','defineWorkflow','inputStep','outputStep','toolStep']){
 if(typeof core[name]!=='function') throw Error('Missing omega-core export '+name)
}
if(typeof sdk.tool!=='function') throw Error('Missing omega-sdk tool')
console.log('Omega exports present. Run the recovery test to verify behaviour.')
if(process.argv.includes('--tirion')){
 const tirion=executable('tirion'),help=execFileSync(tirion,['--help'],{encoding:'utf8'})
 const flags=new Set(help.match(/--[a-z0-9-]+/g))
 for(const flag of ['--prompt','--format','--prompt-permission-mode','--shell-sandbox','--mode','--access',
   '--build-provider-profile','--build-base-model','--no-subagents','--no-memory-auto-save','--max-model-requests']){
   if(!flags.has(flag)) throw Error('Check installed Tirion help for '+flag)
 }
 console.log(execFileSync(tirion,['--version'],{encoding:'utf8'}).trim())
}
