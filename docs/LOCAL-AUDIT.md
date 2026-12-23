# HookTrace local audit: owner-run smoke test

This is a separate, read-only audit for the repository's own synthetic receiver.
It is not an accepted code repair, a production-run integration, or a Night Shift
submission. Old commands and the hosted-dispatch lock are unchanged. The local
entry point cannot invoke the coding worker.

## Get the branch (PowerShell)

Obtain the supplied Git bundle. In an existing **clean** clone that already has
the released baseline, run the following. Neither command updates public main
or pushes to GitHub.

```powershell
git status --short
$Bundle = "$HOME\Downloads\HookTrace-local-gemma.bundle"
git bundle verify $Bundle
if ($LASTEXITCODE -ne 0) { throw 'Bundle prerequisite or integrity check failed.' }
git fetch $Bundle refs/heads/local-tirion-audit:refs/heads/local-tirion-audit-gemma
if ($LASTEXITCODE -ne 0) { throw 'Bundle import failed; do not force it.' }
git switch local-tirion-audit-gemma
git log -1 --oneline
```

The bundle advertises `local-tirion-audit`; the destination name above preserves an older local branch. Check the commit against the SHA supplied with the bundle. If the destination already exists and cannot fast-forward, use an unused local branch name, not a force update. The bundle needs baseline
`7fad8fc71e6959ebc370b4261751e63d64f74a56` to be present.

## Check WSL availability (PowerShell)

```powershell
wsl.exe --list --verbose
```

Native Windows cannot attest this branch's isolation boundary. Do not run
Tirion prompts or network diagnostics in the home that holds your hosted
profile. The live path requires a dedicated isolated Linux environment (e.g.
WSL2 with the prerequisites in [LOCAL-ISOLATION.md](LOCAL-ISOLATION.md)). A
Windows Tirion executable is not the Linux binary. Linux Landlock network ABI 4 or
newer must be enabled; some WSL kernels or container policies cannot provide it. Pin the independently
verified Linux build's checksum and exact version before entering the isolated
environment. There is no automatic installer, model download, firewall change,
or credential import. Obtain approval before downloading any model.

## Export the already-installed model on Windows

No Ollama process, account, subscription, or download is needed. Close any
model installer/pull first. The script hashes the original manifest and every
referenced source and copied blob. It exports only the exact pinned local
model, not your Ollama home or any key. It refuses existing destinations.

Run this in the imported checkout:

```powershell
$Distro = 'Ubuntu' # Exact name of the dedicated x86-64 WSL2 guest, not your daily-use distro
$Export = Join-Path $env:LOCALAPPDATA ('HookTrace-Gemma-' + [guid]::NewGuid().ToString('N'))
& .\scripts\stage-gemma.ps1 -Source "$env:USERPROFILE\.ollama\models" -Export $Export
$GuestExport = wsl.exe -d $Distro --exec /usr/bin/wslpath -a "$Export"
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($GuestExport)) { throw 'WSL cannot map the export folder.' }
$GuestExport
wsl.exe -d $Distro --exec /bin/bash --noprofile --norc
```

If PowerShell blocks the script, follow your normal local review/signing
policy; don't weaken the machine-wide policy. The Windows model path above is
the standard path for this request. If the export fails, stop; do not copy an
unverified file or retry into the partial export. See the [isolation
guide](LOCAL-ISOLATION.md) for the exact native-Linux staging copy and the
supervisor commands. **The model daemon must never read directly from
`/mnt/c`**; that path is only a one-time transfer source before isolation.

## Smoke sequence inside the approved, loopback-only shell

Set the full paths and exact version from your verified Linux release, and keep
Ollama in the same isolated network namespace. Keep the repo on a Linux
filesystem, not /mnt/c. Prepare the checkout and lockfile dependencies outside
the isolated session as documented in the isolation guide; the isolated shell
must not attempt package downloads.

```bash
export HOOKTRACE_TIRION_BIN=/usr/local/bin/tirion
export HOOKTRACE_TIRION_VERSION=EXACT_VERIFIED_LINUX_VERSION_LINE
export HOOKTRACE_TIRION_SHA256=TRUSTED_LINUX_ARTIFACT_SHA256
export HOOKTRACE_LOCAL_MODEL=gemma3:1b
npm run local:preflight
# Only after the previous command succeeds, run each once:
npm run local:audit -- healthy
npm run local:audit -- faulty
```

Treat every failed gate as a stop. A successful preflight is non-generative,
and does not establish that your Tirion binary actually produces the expected
Ollama request and native result. The delivered build was tested without model weights or a native Tirion/Ollama run. The Windows staging script itself was not run against your machine. A real guest preflight checks the Ollama version and Gemma identity without generating. Expect the healthy measurement to produce
`no-fault-observed` / `no-change` and the faulty sample to produce
`duplicate-credit` / `recommend-idempotency`. Each needs two different native
session IDs, a single accounted local inference attempt per role, and a review
bound to the committed diagnosis and measured scenario. A cautious `block`
is a safe but non-passing smoke. No coding worker should run.

The parent CPU counter excludes Ollama and Tirion. The free-memory readings are
guest readings, not Windows-wide measurements or Ollama peak RSS. For actual
resource checks, record full cycle elapsed time, Ollama and Tirion peak RSS, and paging
during both smoke fixtures and the optional restart drill; on Windows observe WSL memory and host committed bytes
at the same time. Start with the enforced 16,384-token context. Keep 1 GB or more of memory headroom and reject sustained
paging or evidence that the complete prompt was truncated. No machine
measurements are bundled with this branch.

For a separate restart drill, use the explicit drill command. It hard-stops its own
runner after the real diagnosis and its checkpoint have committed, without killing
the isolated Ollama daemon. Resume with the job UUID printed before the stop:

```bash
npm run local:drill -- faulty # expected hard stop, not a completed audit
npm run local:resume -- faulty <printed-job-uuid>
```

Use the same fixture, branch, model and pinned binaries. A durably completed
call is not redispatched. If a call began without a committed receipt, the path
must refuse to retry it; a kill during such a call is a separate failure test,
not a successful continuation demonstration. Do not confuse a restored report
or rehydrated checkpoint with a second inference.

There is intentionally no six-hour launcher in this branch. Prepare one only
after the local, isolation and restart gates have actually passed. Do not
publish raw receipts without inspection or claim competition eligibility from
the deterministic suite.
