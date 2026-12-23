# HookTrace: native setup, live smoke, and unattended audit

Run these in the dedicated WSL2 Ubuntu guest, not in PowerShell or on your
normal Windows Ollama instance. This package changes no hosted provider,
application, dependency lockfile, Sonar gate or public branch. Do not run it
from an unattended account that has personal credentials. Do not enter a
Tirion sign-in flow.

## 1. Import once

From the existing **clean** checkout at `/srv/hooktrace/project`, point
`BUNDLE` at the downloaded artifact via its WSL path. This fetches from a
local file, preserves the existing branch, and pushes nothing.

```bash
cd /srv/hooktrace/project
BUNDLE='/mnt/d/HookTrace-native-night.bundle' # use the actual downloaded path
git status --short
git bundle verify "$BUNDLE"
git fetch "$BUNDLE" refs/heads/local-night-execution:refs/heads/local-night-execution
git switch local-night-execution
git rev-parse HEAD
```

Compare HEAD with the SHA supplied with the bundle. The prerequisite is
`306718f8667cfad61ce912f300ad20b060495778`. Reuse the existing Linux
`node_modules`; this update does not change the lockfile.

## 2. Download, review, install and stage

These commands are separate on purpose. Stop if any one fails. Check
`df -h /srv/hooktrace /usr/local /tmp`: reserve at least 10 GiB free across
the relevant volumes for release downloads, extraction, verified model and
logs. Check `command -v zstd gpg curl` first. If a tool is missing,
install it yourself from your guest's trusted packages before proceeding.
Fetch downloads the **Linux programs** only, never model weights.

```bash
ASSETS="$HOME/hooktrace-native-releases"
bash scripts/night-native/setup.sh fetch "$ASSETS"
less scripts/night-native/setup.sh
bash scripts/night-native/setup.sh install "$ASSETS"
bash scripts/night-native/stage.sh '/mnt/d/HookTrace-Gemma-Normalized-7eee3e54fb714d00bd790cb4ea050a29'
```

[Ollama release v0.40.25](https://github.com/ollama/ollama/releases/tag/v0.40.25):
the pinned Linux AMD64 archive hash comes from the [exact release asset
record](https://api.github.com/repos/ollama/ollama/releases/tags/v0.40.25).
No detached publisher signature is listed for this archive. The upstream
verified source commit is not a signature on the binary archive. This
package verifies the archive against the official release asset digest
and the extracted binary against its installed copy. If you require a
publisher signature on **both** binary archives, stop before installation;
the Ollama archive does not meet that policy.

[Tirion release v0.5.0.983](https://github.com/tirioncode/tirion/releases/tag/v0.5.0.983):
the script verifies the archive, detached signature and checksum-file
asset digests, then verifies the detached signature with the SonarSource
key from the [tagged official installer](https://github.com/tirioncode/tirion/blob/v0.5.0.983/install.sh),
primary fingerprint `679F1EE92B19609DE816FDE81DB198F93525EC1A`.
I verified the actual detached signature and ran the extracted Linux CLI's
`--version` and `--help` with socket syscalls denied. It reported
`tirion 0.5.0.983+a793bae22837` and advertises all required flag names.
The exact extracted executable is pinned, not merely its version string.
That check does not prove Gemma inference. No installer code from the
vendors is executed. Preserve the downloaded
assets and `tirion-verified-signature.txt`. The root step installs only a
verified native binary pair, Ollama's shipped libraries, and the
root-owned executable hash list. It will not replace an existing install
or enable an Ollama service. An interrupted install needs review, not a
blind retry.

Staging reads the Windows export only as a transfer source. It verifies
the exact five manifest objects, copies only those files to ext4, verifies
the result, and leaves root-owned, read-only files. In the sandbox the
model tree is also mounted read-only. No Windows drive is mounted there.

## 3. Get actual smoke and crash evidence

```bash
bash scripts/night-native/supervisor.sh smoke
```

This runs metadata-only preflight first, then the healthy and faulty
audits through the real two-agent Omega path. It next kills the audit PID
after committing a genuine diagnosis, checks the single committed
receipt, and resumes the same UUID. The original diagnosis must be
reused and only the remediation role may issue a new request. A failing
or uncertain run stops; do not retry a pending intent or remove the SQLite
journal. The first smoke on your CPU also establishes whether 16,384
context fits and both roles finish within the existing per-turn bounds.
Pause if Windows starts sustained paging, even if the guest script hasn't
failed. A safe model rejection is not a pass.

A successful smoke writes `runs/local-native/<commit>-smoke/smoke-proof.json`.
The private raw files include the native stdout/stderr, receipt digests,
session IDs, provider counts and restart evidence. Keep
`runs/local-audit/local-journal.sqlite` together with these files. The
supervisor uses the same mount, seccomp and network boundaries as
[the isolation guide](LOCAL-ISOLATION.md). If you see an isolation
failure or a non-matching receipt, stop; don't bypass the gate. Send the
first error and the relevant sanitized log excerpt, not all raw logs.

## 4. Only after smoke passes, explicitly start the six-hour window

```bash
bash scripts/night-native/supervisor.sh night
```

Keep Windows on AC and awake; don't close the WSL guest, terminate the
unit, suspend the PC or answer an agent. The runner uses input-free commands
and launches 13 **real** two-agent audits: one now, one every 30 minutes,
and one starting at or after the six-hour mark. Each audit requires fresh
native receipts and a committed Omega checkpoint. There is no shortening
flag, automatic retry, fake inference, or continuation of an interrupted
window as if it were continuous. The restart drill is separate. Success
writes `runs/local-native/<commit>-night/finished.json`; missing
`finished.json` means the window did not complete. These are operator-owned
logs, not tamper-proof third-party attestation. A new attempt following a
failure requires explicit review of the preserved evidence and unresolved
intents, not just removing the guard directory.

[Official deadline](https://www.wemakedevs.org/hackathons/nightshift/rules):
**23 December 2026, 11:59 p.m. IST**. The runner requires a further 30-minute
submission margin, so start **before 5:29 p.m. IST**, preferably by **4:30
p.m.** to leave time for launch and reporting. It will not call a shorter
run a success. This package audits the synthetic webhook receiver. It
does not produce a code repair or a new passing SonarQube Cloud gate,
publish a repo, upload a demo or submit the feedback form. Confirm the
remaining contest requirements separately before claiming eligibility.
