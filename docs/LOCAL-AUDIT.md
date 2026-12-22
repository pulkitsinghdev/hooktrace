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
git fetch "$HOME\Downloads\HookTrace-local-audit.bundle" refs/heads/local-tirion-audit:refs/heads/local-tirion-audit
git switch local-tirion-audit
git log -1 --oneline
```

If the branch already exists, do not force-overwrite it. Use a new clone or a
separate branch name. The bundle needs baseline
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
export HOOKTRACE_LOCAL_MODEL=qwen2.5-coder:1.5b
npm run local:preflight
npm run local:audit -- healthy
npm run local:audit -- faulty
```

Treat every failed gate as a stop. A successful preflight is non-generative,
and does not establish that your Tirion binary actually produces the expected
Ollama request and native result. The normal cloud environment rejected the
isolation checks and did not expose an enabled Landlock ABI for a positive test. Expect the healthy measurement to produce
`no-fault-observed` / `no-change` and the faulty sample to produce
`duplicate-credit` / `recommend-idempotency`. Both need two different native
session IDs, a single accounted local inference attempt per role, and a review
bound to the committed diagnosis and measured scenario. A cautious `block`
is a safe but non-passing smoke. No coding worker should run.

The parent CPU counter excludes Ollama and Tirion. The free-memory readings are
guest readings, not Windows-wide measurements or Ollama peak RSS. For actual
resource checks, record full cycle elapsed time, guest process RSS and paging
during the three trials; on Windows observe WSL memory and host committed bytes
at the same time. Keep 1 GB or more of memory headroom and reject sustained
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
