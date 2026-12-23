"""Owner-run scheduler. Only the existing isolated audit can produce receipts."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import sqlite3
import subprocess
import sys
import time

ROOT = Path("runs/local-native")
DB = Path("runs/local-audit/local-journal.sqlite")
DURATION = 21_600
INTERVAL = 1_800
SHA = re.compile(r"[0-9a-f]{64}")
SESSION = re.compile(r"sess_[A-Za-z0-9_-]{4,100}")
JOB = re.compile(r"(?m)^Local audit job ([0-9a-f-]{36})$")
DIGEST = "97558784bdc9175075a72655bf360b15da17df6b3b9e5182af9f8c0c8e58ba7c"
DEADLINE = dt.datetime(2026, 12, 23, 18, 29, tzinfo=dt.timezone.utc).timestamp()


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def durable(path, record):
    with path.open("x", encoding="utf-8") as f:
        f.write(json.dumps(record, sort_keys=True) + "\n")
        f.flush()
        os.fsync(f.fileno())
    fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def command(log, *args):
    # Node 22.18+ loads erasable TypeScript natively. The tsx compiler helper
    # keeps Unix sockets open, which the descriptor boundary correctly rejects.
    with log.open("xb") as out:
        p = subprocess.Popen(
            ["node", "src/local-audit.ts", *args],
            stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
        )
        try:
            code = p.wait(timeout=480)
        except subprocess.TimeoutExpired:
            # Do not continue the schedule. The namespace supervisor exits and
            # cleans up remaining children. In-flight intents remain on disk.
            p.kill()
            p.wait()
            raise RuntimeError(f"Timed out; do not retry ({log})") from None
        finally:
            out.flush()
            os.fsync(out.fileno())
    text = log.read_text()
    print(text, end="", flush=True)
    return code, text


def unpack(raw, digest):
    require(SHA.fullmatch(digest) and hashlib.sha256(raw.encode()).hexdigest() == digest,
            "Journal record digest mismatch")
    return json.loads(raw)


def snapshot(raw, digest, job, revision, name):
    record = unpack(raw, digest)
    require(isinstance(record, dict) and set(record) == {"v", "jobId", "revision", "name", "value"}
            and type(record["v"]) is int and record["v"] == 1 and record["jobId"] == job
            and record["revision"] == revision and record["name"] == name
            and isinstance(record["value"], dict), "Snapshot binding mismatch")
    return record["value"]


def journal(job, revision, fixture, finished, database=DB):
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        snapshots = dict((name, snapshot(b, d, job, revision, name)) for name, b, d in db.execute(
            "SELECT name,body,digest FROM snapshots WHERE job_id=?", (job,)))
        seed = snapshots.get("measurements", {})
        require(seed.get("fixture") == fixture and seed.get("modelDigest") == DIGEST
                and seed.get("ollamaVersion") == "0.40.25"
                and seed.get("cliSha256") == os.environ["HOOKTRACE_TIRION_SHA256"],
                "Measurement snapshot identity mismatch")
        frontier = snapshots.get("omega-finished" if finished else "omega-2", {}).get("checkpoint", {})
        require(frontier.get("phase") == ("finished" if finished else "after_superstep"),
                "Required checkpoint is missing")
        if not finished:
            require(frontier.get("nextNodeIds") == ["remediation"], "Wrong restart frontier")
        records = {}
        by_role = db.execute(
            "SELECT i.role,i.body,i.digest,r.session_id,r.body,r.digest FROM intents i "
            "LEFT JOIN receipts r USING(job_id,role) WHERE i.job_id=?", (job,)).fetchall()
        for role, ib, ih, session, rb, rh in by_role:
            require(rb is not None, "Unsettled intent; no retries permitted")
            intent, receipt = unpack(ib, ih), unpack(rb, rh)
            native = receipt["result"]
            require(intent["jobId"] == job and intent["revision"] == revision
                    and intent["role"] == role and receipt["intentDigest"] == ih
                    and native["promptSha256"] == intent["promptDigest"]
                    and native["model"] == intent["model"] == "gemma3:1b"
                    and native["modelDigest"] == DIGEST and native["ollamaVersion"] == "0.40.25"
                    and native["cliSha256"] == seed["cliSha256"]
                    and native["cliVersion"] == seed["cliVersion"]
                    and native["session"] == receipt["sessionId"] == session
                    and SESSION.fullmatch(session)
                    and native["provider"] == "ollama" and native["attempts"] == 1
                    and native["inputTokens"] > 0 and native["outputTokens"] > 0
                    and native["endedAt"] >= native["startedAt"]
                    and SHA.fullmatch(native["nativeRequestSha256"])
                    and SHA.fullmatch(native["nativeResponseSha256"]),
                    "Native evidence mismatch")
            records[role] = dict(session=session, receipt=rh, start=native["startedAt"],
                                 finish=native["endedAt"], request=native["nativeRequestSha256"],
                                 response=native["nativeResponseSha256"], prior=intent["priorReceiptDigest"])
    require(set(records) == ({"diagnosis", "remediation"} if finished else {"diagnosis"}),
            "Wrong number of native role receipts")
    if finished:
        d, r = records["diagnosis"], records["remediation"]
        require(d["session"] != r["session"] and r["prior"] == d["receipt"] and r["start"] >= d["finish"],
                "Invalid native handoff")
    return records


def verdict(text, fixture, expected_job=None):
    match = JOB.search(text)
    require(match is not None, "No audit job ID in native log")
    job = match[1]
    require(expected_job is None or job == expected_job, "Unexpected resumed job")
    result_at = text.find('\n{\n  "jobId":')
    require(result_at != -1, "Missing final audit JSON")
    result = json.JSONDecoder().raw_decode(text[result_at + 1:])[0]
    want = ("no-fault-observed", "no-change") if fixture == "healthy" else ("duplicate-credit", "recommend-idempotency")
    v = result["verdict"]
    require(result["jobId"] == job and result["fixture"] == fixture
            and (v["diagnosis"]["finding"], v["review"]["decision"]) == want, "Unexpected audit verdict")
    return job


def audit(folder, label, revision, fixture):
    log = folder / (label + ".log")
    code, text = command(log, "audit", fixture)
    require(code == 0, f"Native {fixture} audit failed ({log})")
    job = verdict(text, fixture)
    evidence = dict(job=job, fixture=fixture, roles=journal(job, revision, fixture, True),
                    log_sha256=hashlib.sha256(log.read_bytes()).hexdigest(), completed=utc())
    durable(folder / (label + ".json"), evidence)
    return job


def gate_summary(proof, revision, read=journal):
    require(proof["revision"] == revision, "Smoke proof is for another revision")
    h, f, r = (proof[k] for k in ("healthy", "faulty", "recovered"))
    require(len({h, f, r}) == 3, "Smoke gate needs three distinct jobs")
    read(h, revision, "healthy", True)
    read(f, revision, "faulty", True)
    rr = read(r, revision, "faulty", True)
    require(rr["diagnosis"] == proof["before"]["diagnosis"],
            "Recovery did not reuse the original diagnosis receipt")
    return h, f, r


def check_clock(start, wall_start):
    elapsed = time.monotonic() - start
    require(abs((time.time() - wall_start) - elapsed) < 90,
            "Guest sleep or clock discontinuity; this is not an uninterrupted run")
    require(time.time() < DEADLINE, "Submission deadline reached")
    return elapsed


def main():
    require(sys.argv[1:] in (["smoke"], ["night"]), "Expected smoke or night")
    mode = sys.argv[1]
    os.umask(0o077)
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    require(not subprocess.check_output(["git", "status", "--porcelain"]), "Checkout is not clean")
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(ROOT.resolve() == Path.cwd() / ROOT and ROOT.stat().st_uid == os.getuid()
            and ROOT.stat().st_mode & 0o077 == 0, "Unsafe evidence directory")
    if mode == "night":
        proof = json.loads((ROOT / (revision + "-smoke") / "smoke-proof.json").read_text())
        gate_summary(proof, revision)
        require(time.time() + DURATION + 1_800 < DEADLINE,
                "Insufficient time before submission: need six hours plus 30 minutes")
    # No duplicate concurrent run or silent restart. Any failed attempt is retained.
    folder = ROOT / (revision + "-" + mode)
    folder.mkdir(mode=0o700)
    boot = Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    durable(folder / "start.json", dict(revision=revision, mode=mode, started=utc(), linux_boot_id=boot))
    pre, pretext = command(folder / "preflight.log", "preflight")
    require(pre == 0, f"Non-generative preflight failed (child exit={pre}, output_bytes={len(pretext.encode())})")
    if mode == "smoke":
        healthy = audit(folder, "healthy", revision, "healthy")
        faulty = audit(folder, "faulty", revision, "faulty")
        code, text = command(folder / "interrupted.log", "drill", "faulty")
        match = JOB.search(text)
        require(code == -signal.SIGKILL and match and "Recovery drill: hard stop after committed diagnosis" in text,
                "Did not observe the intended SIGKILL")
        job = match[1]
        before = journal(job, revision, "faulty", False)
        durable(folder / "before-resume.json", dict(job=job, exit=code, roles=before, at=utc()))
        code, text = command(folder / "resumed.log", "resume", "faulty", job)
        require(code == 0 and "diagnosis reused committed receipt" in text, "Resume did not reuse diagnosis")
        verdict(text, "faulty", job)
        proof = dict(healthy=healthy, faulty=faulty, recovered=job, before=before, revision=revision, completed=utc())
        gate_summary(proof, revision)
        durable(folder / "smoke-proof.json", proof)
    else:
        require(time.time() + DURATION + 1_800 < DEADLINE, "Preflight exhausted the submission margin")
        start = time.monotonic()
        wall_start = time.time()
        durable(folder / "window.json", dict(utc=utc(), minimum_seconds=DURATION, interval_seconds=INTERVAL))
        jobs = []
        for n in range(DURATION // INTERVAL + 1):
            due = n * INTERVAL
            while True:
                remaining = due - check_clock(start, wall_start)
                if remaining <= 0:
                    break
                time.sleep(min(30, remaining))
            require(check_clock(start, wall_start) - due < 90, "Missed an unattended cycle")
            jobs.append(audit(folder, f"cycle-{n:02d}", revision, "healthy" if n % 2 == 0 else "faulty"))
            check_clock(start, wall_start)
        require(len(set(jobs)) == 13 and check_clock(start, wall_start) >= DURATION,
                "Incomplete unattended evidence window")
        durable(folder / "finished.json",
                dict(revision=revision, completed=utc(), jobs=jobs, elapsed_seconds=time.monotonic()-start,
                     repair_attempted=False, submission_eligibility_verified=False))
    print(f"Evidence saved: {folder}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"HookTrace stopped: {e}", file=sys.stderr, flush=True)
        sys.exit(1)
