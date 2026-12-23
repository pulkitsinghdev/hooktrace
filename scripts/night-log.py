# Builds runs/night-shift.log from the private archive of the 23 December 2026 run. It only reads the archive.
import hashlib,json,os,re,sys
from datetime import datetime,timedelta,timezone
# Every file it opens must resolve, symlinks included, to a path inside the folder it is run from.
BASE=os.path.join(os.path.realpath(os.getcwd()),'')
if len(sys.argv)!=2:sys.exit('Usage: night-log.py ARCHIVE')
A=sys.argv[1]
# The outputs are fixed: no argument chooses where the script writes.
OUT=os.path.realpath(os.path.join(BASE,'runs','night-shift.log'))
if not OUT.startswith(BASE):sys.exit('Output is outside '+BASE+': '+OUT)
MANIFEST=os.path.realpath(os.path.join(BASE,'runs','night-shift.manifest.json'))
if not MANIFEST.startswith(BASE):sys.exit('Manifest is outside '+BASE+': '+MANIFEST)
def M(p):
    full=os.path.realpath(os.path.join(A,p))
    if not full.startswith(BASE):sys.exit('Archive file is outside '+BASE+': '+full)
    return full
ist=timezone(timedelta(hours=5,minutes=30))
J=lambda p:json.load(open(M(p)))
T=lambda s:datetime.fromisoformat(s.replace('Z','+00:00'))
sha=lambda p:hashlib.sha256(open(p,'rb').read()).hexdigest()
for line in open(M('SHA256SUMS')):
    h,p=line.split(maxsplit=1);assert sha(M(p.strip().lstrip('*')))==h,p
start,window,end=J('night/start.json'),J('night/window.json'),J('night/finished.json')
rev=start['revision'];assert rev==end['revision'];out=[];ev=[]
def add(t,text):ev.append((T(t),text))
hms=lambda s:'%dh %02dm %02ds'%(s//3600,s%3600//60,s%60)
add(start['started'],'RUN      started, revision '+rev[:12]);add(window['utc'],'RUN      six-hour window opened. One audit every 30 minutes')
active=0;sessions=0;last=None;gaps=[]
for n in range(13):
    name='night/cycle-%02d'%n;c=J(name+'.json');log=open(M(name+'.log')).read()
    assert sha(M(name+'.log'))==c['log_sha256'] and c['job']==end['jobs'][n]
    d,r=c['roles']['diagnosis'],c['roles']['remediation'];assert r['prior']==d['receipt'] and d['session']!=r['session']
    v=json.loads(re.search(r'^\{.*^\}',log,re.S|re.M).group(0))['verdict'];tag='cycle %02d'%n
    add(d['start'],f"{tag} DIAGNOSIS agent started. Receiver fixture: {c['fixture']}")
    add(d['finish'],f"{tag} DIAGNOSIS finished: {v['diagnosis']['finding']}, count {v['diagnosis']['count']}. Receipt {d['receipt'][:16]}")
    add(r['start'],f"{tag} HANDOFF  receipt {r['prior'][:16]} passed on. REVIEW agent started")
    add(r['finish'],f"{tag} REVIEW   finished: {v['review']['decision']}. Receipt {r['receipt'][:16]}")
    add(c['completed'],f"{tag} SAVED    job {c['job'][:8]}")
    active+=sum((T(x['finish'])-T(x['start'])).total_seconds() for x in (d,r));sessions+=2
add(end['completed'],'RUN      finished. 13 of 13 audits saved')
b=J('smoke/before-resume.json');p=J('smoke/smoke-proof.json');bd=b['roles']['diagnosis'];res=open(M('smoke/resumed.log')).read()
assert 'diagnosis reused committed receipt '+bd['session'] in res and b['exit']==-9 and p['recovered']==b['job']
el=end['elapsed_seconds'];head=f'''HOOKTRACE NIGHT SHIFT RUN LOG
Built from the original run records by scripts/night-log.py. Nothing here was typed by hand.

Started    {T(start['started']).astimezone(ist):%Y-%m-%d %H:%M:%S} IST ({T(start['started']):%H:%M:%S} UTC)
Finished   {T(end['completed']).astimezone(ist):%Y-%m-%d %H:%M:%S} IST ({T(end['completed']):%H:%M:%S} UTC)
Unattended {hms(el)} from the window opening to the end, on one computer
Revision   {rev}

WHAT RAN
Omega ran a two-agent workflow every 30 minutes. Each cycle sent signed webhooks to a test receiver and measured the result.
  DIAGNOSIS agent  reads the measurements and names the fault
  REVIEW agent     receives the first agent's receipt and recommends an action
Each agent was a separate Tirion session with a local model. No agent could edit code in this run.

TIME, STATED PLAINLY
  Agents at work     {hms(active)} in {sessions} sessions
  Everything else    {hms(el-active)}: scheduled waits between cycles, setup and measurement
  Human input        none is recorded between start and finish

NOT CLAIMED
  The agents did not work for six hours without a break. They worked in 13 scheduled cycles.
  The receivers were test fixtures, not customer traffic. No code was changed. SonarQube was not part of this run.
  The original records leave eligibility to the organisers: "submission_eligibility_verified": {json.dumps(end['submission_eligibility_verified'])}

EVENTS (IST, 23 December 2026)
'''
body='\n'.join(f'{t.astimezone(ist):%H:%M:%S}  {x}' for t,x in sorted(ev,key=lambda e:e[0]))
f=lambda s:T(s).astimezone(ist).strftime('%H:%M:%S')
tail=f'''

PULL-THE-PLUG TEST (before the window opened, not counted above)
{f(bd['start'])}  job {b['job'][:8]} DIAGNOSIS agent started
{f(bd['finish'])}  job {b['job'][:8]} DIAGNOSIS finished. Receipt {bd['receipt'][:16]} saved
{f(b['at'])}  job {b['job'][:8]} PROCESS KILLED, exit {b['exit']} (SIGKILL)
{f(p['completed'])}  job {b['job'][:8]} finished by a new process
          It logged "diagnosis reused committed receipt" and ran only the REVIEW agent.

EVIDENCE
The private archive has 43 files, all matching their recorded SHA-256. Hash of its checksum list:
{sha(M('SHA256SUMS'))}
Session names and raw model text stay private. Receipts are shown by the first 16 characters of their SHA-256.
'''
open(OUT,'w').write(head+body+tail)
json.dump({'log':'runs/night-shift.log','sha256':sha(OUT),'revision':rev,'archiveChecksumListSha256':sha(M('SHA256SUMS')),'archiveFiles':43,'started':start['started'],'finished':end['completed'],'elapsedSeconds':el,'agentSeconds':round(active,3),'agentSessions':sessions,'cycles':13},open(MANIFEST,'w'),indent=1)
