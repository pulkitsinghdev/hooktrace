export const names=['Sequential','Concurrent','Invalid signature','Raw body','Changed bytes','Stale timestamp','Crash and retry','Distinct IDs']
export function grade(name,effects,codes){
 const denied=['Invalid signature','Changed bytes','Stale timestamp'].includes(name)
 const expected=denied?0:name==='Distinct IDs'?2:1
 const count=name==='Concurrent'?8:['Sequential','Distinct IDs','Crash and retry'].includes(name)?2:1
 const ok=names.includes(name)&&codes.length===count&&codes.every((code,i)=>
   code===(denied?401:name==='Crash and retry'&&i===0?0:204))
 return {expected,pass:ok&&effects===expected}
}
export function confirmed(rows){
 return rows.length===names.length&&names.every((name,i)=>{
   const row=rows[i]
   if(row.name!==name)return false
   const expected=[2,8,0,1,0,0,2,2][i]
   return row.effects===expected&&grade(name,row.expected,row.codes).pass
 })
}
export function decide(worker,passed,gate){
 if(!passed||gate==='ERROR')return 'rejected'
 if(worker!=='tirion')return 'reference only'
 return gate==='OK'?'accepted':'human review'
}
export function reconcile(role,started,done){
 if(done)return 'reuse'
 if(started&&role==='worker')return 'review'
 return 'execute'
}
export function redact(value){
 return String(value).replace(/(?:authorization|api[-_]?key|token|secret|password|signature)\s*[:=]\s*[^\r\n]*/gi,'[redacted]').replace(/(?:bearer\s+|whsec_|ghp_|github_pat_|sk-)[^\s,]+/gi,'[redacted]')
}
