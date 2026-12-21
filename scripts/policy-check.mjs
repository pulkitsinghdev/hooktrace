import * as p from '../src/policy.mjs'
let count=0
function check(b){if(!b)throw Error("failed #"+count);count++}
const matrix=[[204,204],Array(8).fill(204),[401],[204],[401],[401],[0,204],[204,204]],target=[1,1,0,1,0,0,1,2],red=[2,8,0,1,0,0,2,2]
const rows=p.names.map((name,i)=>{
 const codes=matrix[i],effects=red[i],expected=target[i]
 check(p.grade(name,expected,codes).pass)
 check(!p.grade(name,expected+1,codes).pass)
 check(!p.grade(name,expected,[]).pass)
 return {name,codes,effects,expected}
})
check(p.confirmed(rows))
check(!p.confirmed(rows.slice(1)))
check(!p.confirmed(rows.map(r=>({...r,effects:r.expected}))))
check(p.decide("tirion",true,"OK")==="accepted")
check(p.decide("tirion",true,"ERROR")==="rejected")
check(p.decide("tirion",false,"OK")==="rejected")
check(p.decide("reference",true,"OK")==="reference only")
check(p.decide("tirion",true,"pending")==="human review")
check(p.reconcile("worker",true,false)==="review")
check(p.reconcile("worker",true,true)==="reuse")
check(p.reconcile("map",true,false)==="execute")
for(const s of ["Authorization: Bearer example","api_key=example","whsec_example","signature: example","github_pat_example"])check(!p.redact(s).includes("example"))
console.log(count+' policy assertions passed')
