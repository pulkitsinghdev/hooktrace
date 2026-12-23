/* global fetch */
import {createHmac} from 'node:crypto'
import {readFileSync} from 'node:fs'
const [target='',id]=process.argv.slice(2)
// A bare UUID means the local service. A full endpoint must use HTTPS or loopback.
const endpoint=/^[a-f0-9-]{36}$/.test(target)?'http://127.0.0.1:4180/hooks/'+target:target
if(!/^(https:\/\/[a-z0-9.-]+|http:\/\/127\.0\.0\.1:\d+)\/hooks\/[a-f0-9-]{36}$/.test(endpoint)||!id||!/^[a-zA-Z0-9_-]{1,96}$/.test(id))throw Error('Expected a source UUID or endpoint, and an event ID')
const secret=readFileSync(0,'utf8').trim()
if(!/^[a-f0-9]{64}$/.test(secret))throw Error('Supply the signing key via standard input')
const ts=String(Math.floor(Date.now()/1000))
const body=JSON.stringify({type:'order.received',id})
const signature=createHmac('sha256',secret).update(ts+'.'+id+'.'+body).digest('hex')
const response=await fetch(endpoint,{method:'POST',redirect:'error',
 headers:{'content-type':'application/json','ht-id':id,'ht-time':ts,'ht-signature':signature},body})
console.log(response.status)
if(!response.ok)process.exitCode=1
