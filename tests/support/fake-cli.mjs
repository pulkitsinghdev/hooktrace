/* global fetch, setTimeout */
// Stands in for the pinned CLI. It speaks to the real gateway, which is the code under test. No model is involved.
const [,,mode,bin,...args]=process.argv,host=process.env.OLLAMA_HOST
const print=text=>process.stdout.write(text)
if(bin==='/usr/bin/python3')print(mode==='open network'?'reachable':'witness-only\n')
else if(args[0]==='--version')print(mode==='other version'?'tirion 9':'tirion test\n')
else if(args[0]==='--help')print(mode==='missing option'?'--prompt':'--instructions-file --prompt --mode --format --build-provider-profile --build-base-model --max-model-requests --max-output-tokens --access --deny-tool --no-subagents --no-memory-auto-save --allow-network --prompt-permission-mode --shell-sandbox --timeout')
else if(args[0]==='doctor'){
 if(mode==='early chat')await fetch(host+'/api/chat',{method:'POST',body:'{}'})
 print(mode==='doctor warning'?'network offline loopback only ok (warning)':'network: offline, loopback only, ok\n')
}else{
 let prompt='';for await(const chunk of process.stdin)prompt+=chunk
 const {readFileSync}=await import('node:fs'),model=args[args.indexOf('--build-base-model')+1]
 const fixed=[readFileSync('audit.md','utf8'),'<context_fragment id="memory">','<context_fragment id="session">',mode==='changed prompt'?prompt+'!':prompt,'Tirion runtime access rules revision 1','Tirion runtime directive revision 1','Tirion runtime mode directive revision 1','Active user instructions for this task','Runtime snapshot']
 const send=(path,body,headers={})=>fetch(host+path,{method:body?'POST':'GET',body:body&&JSON.stringify(body),headers})
 if(mode==='crash')process.exit(3)
 if(mode==='flood'){print('x'.repeat(300*1024));await new Promise(r=>setTimeout(r,5000))}
 const shown=await send('/api/show',{model});if(!shown.ok)process.exit(4)
 await (await send('/api/version')).text()
 if(mode==='wrong model')await send('/api/show',{model:'other'})
 if(mode==='unknown route')await send('/api/pull',{model})
 if(mode==='credentials')await send('/api/tags',undefined,{authorization:'Bearer x'})
 const chat={model,messages:fixed.map((content,i)=>({role:i?'user':'system',content})),options:{num_ctx:32768}},reply=await send('/api/chat',chat),text=await reply.text()
 if(mode==='second request')await send('/api/chat',chat)
 const lines=reply.ok?text.trim().split('\n').map(l=>JSON.parse(l)):[],final=lines.map(l=>l.message.content).join('')||'none'
 print(JSON.stringify({session_id:'sess_test1234',exit_code:0,provider:'ollama',effective_model:model,final_text:mode==='other answer'?'{"cause":"changed"}':final,outcome:{status:'completed'},approval_bypass:false,sandbox_degraded:false,usage:{turn:{input_tokens:12,output_tokens:5,provider_request_attempts:1}}}))
}
