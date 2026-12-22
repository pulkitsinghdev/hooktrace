// Kernel observations, not environment-variable assertions. Never changes the host.
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs'
import { get } from 'node:http'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { isAbsolute, join, resolve } from 'node:path'
import { networkInterfaces } from 'node:os'

const namespace = '/run/netns/hooktrace-audit'
const supervisorPid = '/run/netns/hooktrace-supervisor-pid'
const endpoint = '127.0.0.1:11434'
const allowed = new Set(['qwen2.5-coder:1.5b', 'qwen2.5-coder:0.5b'])
const fail = (why: string): never => { throw new Error('Local audit blocked: ' + why) }
function selected(model: string) {
  if (!allowed.has(model)) fail('unsupported local model')
}
const read = (name: string) => readFileSync(name, 'utf8')
function unprivileged(status: string) {
  const uid = /^Uid:\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/m.exec(status)
  if (!uid || uid[1] === '0' || !uid.slice(1).every(x => x === uid[1])) fail('non-root real/effective/saved/filesystem UID required')
  for (const k of ['Inh','Prm','Eff','Bnd','Amb']) {
    if (!(new RegExp('^Cap' + k + ':\\s*0+\\s*$','m')).test(status)) fail('all capability sets, including bounding, must be empty')
  }
  if (!/^NoNewPrivs:\s*1\s*$/m.test(status)) fail('no_new_privs is required')
}
/** Exposed independently so tests never need network/privileged operations. */
export function assertLocalKernelState(platform: string, status: string, devices: string, routes: string): void {
  if (platform !== 'linux') fail('requires a Linux kernel; native Windows/firewall flags are not proof')
  unprivileged(status)
  const devs = devices.trimEnd().split('\n').slice(2).map(x => x.split(':')[0].trim())
  if (devs.length !== 1 || devs[0] !== 'lo') fail('expected exactly the loopback interface')
  const lines = routes.trim().split('\n')
  if (!/^Iface\s+Destination\s+Gateway/.test(lines[0])) fail('unreadable IPv4 routing table')
  for (const line of lines.slice(1)) {
    const [name, dst, gateway] = line.trim().split(/\s+/)
    if (name !== 'lo' || !/^[0-9a-f]{6}7f$/i.test(dst) || gateway !== '00000000') fail('unexpected IPv4 route')
  }
}
const same = (a: string, b: string) => {
  const x = statSync(a, {bigint:true}), y = statSync(b, {bigint:true})
  return x.dev === y.dev && x.ino === y.ino
}
function mountBoundary() {
  const entries = read('/proc/self/mountinfo').trim().split('\n').map(line => {
    const [left, right] = line.split(' - ')
    if (!right) fail('unreadable mount table')
    const a = left.split(' '); return {at:a[4], opts:a[5].split(','), fs:right.split(' ')[0]}
  })
  const has = (at:string, fs:string) => entries.some(x => x.at === at && x.fs === fs)
  if (!has('/', 'tmpfs') || !has('/proc','proc') || !has(namespace,'nsfs') || !same('/proc/self/ns/net', namespace) ||
      !has(supervisorPid,'nsfs') || same('/proc/self/ns/pid',supervisorPid)) {
    fail('expected fresh mount root and the named, supervisor-provisioned network namespace')
  }
  for (const m of entries) {
    if (['/','/proc','/dev','/dev/pts','/dev/shm','/tmp','/audit/project','/audit/home','/audit/models',namespace,supervisorPid].includes(m.at)) continue
    if (m.at === '/usr' && m.opts.includes('ro')) continue
    if (['/dev/null','/dev/zero','/dev/full','/dev/random','/dev/urandom','/dev/tty'].includes(m.at) && statSync(m.at).isCharacterDevice()) continue
    // bwrap with a PTY exposes just the unit's existing console, never a new host interface.
    if (m.at === '/dev/console' && m.fs === 'devpts' && statSync(m.at).isCharacterDevice()) continue
    if (m.at.startsWith('/proc/') && ['proc','tmpfs'].includes(m.fs)) continue
    fail('unexpected mount in audit sandbox')
  }
  if (!entries.some(m=>m.at === '/audit/models' && m.opts.includes('ro'))) fail('preinstalled model store must be mounted read-only')
  if (!entries.some(m=>m.at === '/usr' && m.opts.includes('ro')) || existsSync('/init') || existsSync('/mnt/c') ||
      existsSync('/run/docker.sock') || existsSync('/var/run/docker.sock') || existsSync('/proc/sys/fs/binfmt_misc/WSLInterop')) {
    fail('unexpected host integration or untrusted binary mount')
  }
}
// Existing connected sockets remain usable after a namespace change. Inspect *the process's*
// descriptors, not just the routing table. Unknown sockets, including inherited UNIX, v6,
// UDP, VSOCK or external-netns sockets, are denied. Scope permits only checked IPv4 loopback.
function checkOpenSockets(base:string) {
  const tcp = read(base+'/net/tcp').trim().split('\n').slice(1).map(l=>l.trim().split(/\s+/))
  const allowedInodes=new Set(tcp.filter(r=>r[1]?.startsWith('0100007F:') &&
    (r[2]?.startsWith('0100007F:') || (r[3]==='0A' && r[2]==='00000000:0000'))).map(r=>r[9]))
  for (const fd of readdirSync(base+'/fd')) {
    let target:string
    try{target=readlinkSync(base+'/fd/'+fd)}catch(e){
      // readdir's own short-lived FD and finished HTTP handles may have gone away.
      if((e as NodeJS.ErrnoException).code==='ENOENT')continue
      throw e
    }
    const sock=/^socket:\[(\d+)\]$/.exec(target)
    if (sock && !allowedInodes.has(sock[1])) fail('inherited or unexpected socket descriptor')
    if (/^anon_inode.*(?:io_uring|pidfd|userfaultfd|bpf)/i.test(target) ||
        (/^(?:net|pid|mnt|user):\[/.test(target) || target.startsWith('/run/'))) fail('unexpected inherited supervisor handle')
  }
}
export function assertLocalIsolation(): void {
  if (process.platform !== 'linux') fail('native Windows cannot provide this Linux attestation')
  try {
    const status = read('/proc/self/status')
    assertLocalKernelState(process.platform, status, read('/proc/self/net/dev'), read('/proc/self/net/route'))
    if (!/^Seccomp:\s*2\s*$/m.test(status)) fail('supervisor seccomp filter is required')
    mountBoundary()
    checkOpenSockets('/proc/self')
    // Open only unconnected socket descriptors, then immediately close. No DNS, probes to
    // destinations, remote traffic, model calls, filesystem changes, or inherited Python config.
    const check=spawnSync('/usr/bin/python3',['-I','-S','-c',[
      'import errno, socket, sys',
      'for family in range(0,64):',
      ' if family in (socket.AF_UNIX, socket.AF_INET, socket.AF_INET6, socket.AF_NETLINK): continue',
      ' try: s=socket.socket(family,socket.SOCK_STREAM,0)',
      ' except OSError as e:',
      '  if e.errno in (errno.EPERM,errno.EACCES,errno.EAFNOSUPPORT): continue',
      '  sys.exit(1)',
      ' else: s.close(); sys.exit(1)'
    ].join('\n')],{env:{PATH:'/usr/bin:/bin'},encoding:'utf8',stdio:'ignore',timeout:2500})
    if(check.error || check.status!==0) fail('socket-family restriction not verified')
    const addrs = Object.values(networkInterfaces()).flat().filter(x=>x !== undefined)
    if (!addrs.some(x => x.address === '127.0.0.1') || addrs.some(x => !x.internal || !['127.0.0.1','::1'].includes(x.address))) {
      fail('loopback address missing or unexpected interface address')
    }
    if (existsSync('/proc/self/net/ipv6_route')) {
      for (const row of read('/proc/self/net/ipv6_route').trim().split('\n').filter(Boolean)) {
        const a=row.trim().split(/\s+/)
        if (a.length !== 10 || a[9]!=='lo' || !/^0{32}$/.test(a[4])) fail('unexpected IPv6 route or gateway')
      }
    }
  } catch(e) { if (e instanceof Error && e.message.startsWith('Local audit blocked:')) throw e; fail('isolation evidence is inaccessible') }
}

/** No inheritance. A newly created private HOME also prevents accidental CLI profile discovery. */
export function localChildEnv(home: string, model: string): NodeJS.ProcessEnv {
  selected(model)
  if (!isAbsolute(home) || resolve(home) === '/') fail('absolute dedicated home required')
  return {
    PATH:'/usr/local/bin:/usr/bin:/bin', HOME:home, TMPDIR:join(home,'tmp'),
    XDG_CONFIG_HOME:join(home,'config'), XDG_CACHE_HOME:join(home,'cache'), XDG_DATA_HOME:join(home,'data'),
    LANG:'C.UTF-8', OLLAMA_HOST:endpoint, OLLAMA_BASE_URL:'http://' + endpoint, OLLAMA_NO_CLOUD:'1',
    OLLAMA_NUM_PARALLEL:'1', OLLAMA_MAX_LOADED_MODELS:'1',
    TIRION_OFFLINE:'1', TIRION_BUILD_PROVIDER_PROFILE:'ollama', TIRION_BUILD_BASE_MODEL:model,
    NO_COLOR:'1', NO_PROXY:'127.0.0.1,localhost,::1', DO_NOT_TRACK:'1'
  }
}
type Installed = {model:string; digest:string}
export function verifyInstalledTag(model: string, payload: unknown): Installed {
  selected(model)
  const tags = (payload as {models?:unknown} | null)?.models
  if (!Array.isArray(tags)) fail('invalid local model catalog')
  const matches = (tags as Record<string,unknown>[]).filter(t=>t && t.name===model)
  if (matches.length!==1) fail('selected local model missing or ambiguous; downloads are disabled')
  const t=matches[0], detail=t.details as Record<string,unknown>|undefined
  if (t.model!==model || t.remote_model || t.remote_host || detail?.quantization_level!=='Q4_K_M' ||
      typeof t.digest!=='string' || !/^[a-f0-9]{64}$/.test(t.digest)) fail('unverified local Q4_K_M catalog entry')
  return {model,digest:String(t.digest)}
}
// Bind ownership of the actual IPv4 listener to the Ollama process in the same private namespace.
// An arbitrary HTTP "tags" stub or a loopback forwarder is not isolation evidence.
function daemon(): { pid: string; inode: string } {
  const rows=read('/proc/self/net/tcp').trim().split('\n').slice(1).map(l=>l.trim().split(/\s+/))
  const matches=rows.filter(r=>r[1].toUpperCase()==='0100007F:2CAA' && r[3]==='0A')
  if(matches.length!==1 || matches[0][7]!==String(process.getuid?.())) fail('expected one same-UID IPv4 Ollama listener')
  const inode=matches[0][9]
  for(const pid of readdirSync('/proc').filter(x=>/^\d+$/.test(x))) {
    let executable = ''
    try { executable=readlinkSync('/proc/'+pid+'/exe') } catch {continue}
    if(!['/usr/bin/ollama','/usr/local/bin/ollama'].includes(executable)) continue
    const base='/proc/'+pid
    try {
      if(!readdirSync(base+'/fd').some(fd=>{try{return readlinkSync(base+'/fd/'+fd)==='socket:['+inode+']'}catch{return false}})) continue
    } catch {continue}
    if(!same(base+'/ns/net',namespace) || !same(base+'/ns/mnt','/proc/self/ns/mnt')) fail('daemon is not inside the audit sandbox')
    checkOpenSockets(base)
    const status=read(base+'/status')
    unprivileged(status)
    if (!/^Seccomp:\s*2\s*$/m.test(status)) fail('daemon lacks a seccomp filter')
    if (!same(base+'/exe',executable) || realpathSync(executable)!==executable || lstatSync(executable).uid!==0 ||
        (statSync(executable).mode & 0o022)!==0) fail('untrusted Ollama executable')
    const env=Object.fromEntries(read(base+'/environ').split('\0').filter(Boolean).map(row=>{
      const i=row.indexOf('=');return [row.slice(0,i),row.slice(i+1)]
    }))
    const ok=new Set(['HOME','PATH','LANG','LC_ALL','TZ','TMPDIR','OLLAMA_HOST','OLLAMA_NO_CLOUD','OLLAMA_MODELS','OLLAMA_NUM_PARALLEL',
      'OLLAMA_MAX_LOADED_MODELS','OLLAMA_NOPRUNE','OLLAMA_CONTEXT_LENGTH','OLLAMA_KEEP_ALIVE','OLLAMA_FLASH_ATTENTION','OLLAMA_KV_CACHE_TYPE'])
    if(Object.keys(env).some(k=>!ok.has(k)) || env.OLLAMA_HOST!==endpoint || env.OLLAMA_NO_CLOUD!=='1' ||
       env.OLLAMA_NUM_PARALLEL!=='1' || env.OLLAMA_MAX_LOADED_MODELS!=='1' ||
       env.HOME!=='/audit/home/ollama' || env.OLLAMA_MODELS!=='/audit/models') fail('local daemon was not launched with a clean, bounded configuration')
    return {pid,inode}
  }
  return fail('could not establish ownership of the local Ollama listener')
}
export async function verifyLocalOllama(model:string):Promise<Installed> {
  selected(model); assertLocalIsolation()
  let first:{pid:string;inode:string}
  try {first=daemon()} catch {return fail('cannot verify the local Ollama listener and its isolation')}
  const payload:unknown=await new Promise((ok,no)=>{
    const req=get({host:'127.0.0.1',port:11434,path:'/api/tags',agent:false, family:4},r=>{
      if(r.statusCode!==200){req.destroy(new Error('local model catalog returned non-200'));return}
      const chunks:Buffer[]=[];let n=0
      r.on('error',no);r.on('aborted',()=>no(new Error('local catalog truncated')))
      r.on('data',(c:Buffer)=>{n+=c.length;if(n>1024*1024)req.destroy(new Error('local catalog too large'));else chunks.push(c)})
      r.on('end',()=>{try{ok(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{no(new Error('local catalog is not JSON'))}})
    })
    const timeout=setTimeout(()=>req.destroy(new Error('local catalog timed out')),3000)
    req.on('error',no);req.on('close',()=>clearTimeout(timeout))
  })
  const second=daemon()
  if(first.pid!==second.pid || first.inode!==second.inode) fail('local daemon changed during verification')
  const tag = verifyInstalledTag(model,payload)
  const manifest = '/audit/models/manifests/registry.ollama.ai/library/qwen2.5-coder/'+model.split(':')[1]
  const knownPrefix = model.endsWith(':1.5b') ? 'd7372fd82851' : '4ff64a7f502a'
  if (!lstatSync(manifest).isFile() || statSync(manifest).size > 1024*1024 ||
      !tag.digest.startsWith(knownPrefix) || createHash('sha256').update(readFileSync(manifest)).digest('hex')!==tag.digest) {
    fail('catalog digest does not match the mounted model manifest and published tag prefix')
  }
  return tag
}
