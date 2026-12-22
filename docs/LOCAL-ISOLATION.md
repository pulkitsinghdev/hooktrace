# Local inference without trusting a firewall checkbox

**Scope.** This is an operator-run recipe for a dedicated Linux x86-64 guest, including a suitably configured WSL2 distro launched from PowerShell. Native Windows, WSL1, the ordinary host network, a desktop Ollama daemon, and a user-supplied “firewall OK” variable are **not supported evidence**. This repository does not install WSL, modify Windows Firewall, download models, or run these privileged commands automatically. These instructions are not a record that somebody ran them.

**What is proven at runtime:** the audit process has the named network namespace; only loopback is present; no outside IPv4 gateway/interface is configured; all five capability sets are empty; UID is nonroot, `NoNewPrivs` and seccomp are active. Its PID namespace differs from the supervisor's pinned PID namespace. Process socket descriptors are checked against the isolated TCP table so changing namespaces cannot leave a usable inherited outside connection. A fresh, allowlisted mount namespace excludes the normal host home, drives, system bus and broker sockets. The model store and installed executables are mounted read-only. A family probe opens and closes *unconnected* descriptors, without sending traffic. The socket inode on `127.0.0.1:11434` must belong to a same-UID, same-net-and-mount-namespace Ollama binary at a trusted immutable path, with no inherited keys/proxies, cloud disabled, and one parallel request / loaded model. The tag digest is matched to the SHA-256 of the actual mounted manifest and the applicable published tag prefix. `GET /api/tags` is non-generative; a positive result corroborates installation and configuration, not a completed model handoff.

**Trust assumptions.** Use an operator-controlled guest, trusted kernel, root-owned binaries, unmodified dependencies, and dedicated offline input directories. The runner applies a separate Landlock TCP domain to Tirion before every exec, including metadata checks. Only its already-bound witness port may receive Tirion TCP connections; TCP binds and direct connections to port 11434 are denied in that process and its descendants. Linux x86-64 with enabled Landlock network ABI 4 or later is required; runtime failure is a hard stop. This does not replace the namespace and socket policy. No guest root administrator may add networking or a host proxy during the run. Do not bind an account home, writable executable distribution, host socket, Docker daemon, Windows drive, credentials or another user's directory. The seccomp checks observe filter mode and denied socket families; they do not reconstruct or attest the entire installed BPF program. The root-owned service definition must actually enforce the documented system-call/ABI settings. This is not remote attestation, a defense against a malicious kernel, or a quota guarantee for an arbitrary modified Tirion binary. The validator reads only the identified dedicated model daemon's environment and does not print it. Positive on-device verification, including installed CLI compatibility, must happen on the intended machine. A failed check is a stop, not an invitation to disable the check.

## 1. Inventory only, no installation

PowerShell (informational; replace the distro name if necessary):

```powershell
wsl.exe --list --verbose
wsl.exe -d Ubuntu -- bash --noprofile --norc
```

The rest runs **inside Linux**, not against Windows' native Ollama or Tirion. Use an offline-staged copy of this checkout and its Linux-built dependencies, root-installed Linux Node (supported repo version), npm, the original native Tirion binary and its runtime, Ollama, `ip`, `bwrap`, `setpriv`, Python 3 and systemd. Check the distro runs systemd and has a native x86-64 ABI. Do not accept an install/pull prompt or relax system policy just to make the sample work. If prerequisites are absent, stop. An isolated, preprovisioned Linux VM can use the same recipe. Keep staging separate from user files; the example expects a trusted `/srv/hooktrace` tree on a native Linux filesystem.

```bash
uname -m
uname -r
# Read-only kernel query. It must print ABI 4 or newer; otherwise stop.
python3 -I -S - <<'PYABI'
import ctypes
libc = ctypes.CDLL(None, use_errno=True)
libc.syscall.restype = ctypes.c_long
abi = libc.syscall(444, 0, 0, 1)
print('Landlock ABI:', abi)
raise SystemExit(0 if abi >= 4 else 1)
PYABI
ps -p 1 -o comm=
for c in node npm tirion ollama ip bwrap setpriv python3 systemd-run; do command -v "$c" || break; done
# Size/metadata only. No daemon, model-generation request, or download.
test -x /usr/local/bin/ollama && test -x /usr/local/bin/tirion
test -f /srv/hooktrace/project/package.json
ls -l /srv/hooktrace/models/manifests/registry.ollama.ai/library/qwen2.5-coder/
```

The default is the local [1.5B Q4_K_M](https://ollama.com/library/qwen2.5-coder:1.5b) (~986 MB download size, **not** a RAM estimate); the only alternative is the explicitly selected [0.5B Q4_K_M](https://ollama.com/library/qwen2.5-coder:0.5b) (~398 MB). No automatic fallback or pull. Inspect owner/provenance of `/usr` binaries, including their interpreters. Model blobs and manifests must be staged offline, complete and readable. The recipe mounts that store read-only and disables model pruning. Do not mount the whole normal `~/.ollama` (can contain credentials).

## 2. One isolated session

This **privileged**, temporary setup is for a guest you own. A root supervisor creates a new named network namespace and raises only its loopback device. Never add veth, Wi-Fi, NAT or a route. Use a dedicated non-root audit user. Replace only the explicitly marked paths with fresh, credential-free, staged equivalents. URLs, remote binaries, named pipes, sockets and additional host mounts are not substitutes. Do not reuse an existing namespace; if the test below fails, inspect it and stop. The scoped service uses CPU-only devices and no graphical/GPU or desktop bridge.

```bash
# Guest shell, as the intended unprivileged user; do not run the whole block as root.
set -eu
U=$(id -u); G=$(id -g); test "$U" -ne 0
P=/srv/hooktrace/project; M=/srv/hooktrace/models
test -d "$P/node_modules" && test -d "$M/blobs"
test -x /usr/local/bin/tirion && test -x /usr/local/bin/ollama
test "$(ps -p 1 -o comm= | xargs)" = systemd && test "$(uname -m)" = x86_64
# Use a new, empty home and keep it; no cleanup of existing data.
H=$(mktemp -d /tmp/hooktrace-audit-home.XXXXXXXX)
mkdir -m 700 "$H/ollama" "$H/runner"
test ! -e /run/netns/hooktrace-audit
# Pin PID1's namespace at a real file before bwrap resolves its source paths.
# mkdir must succeed as a NEW root-owned directory; never reuse someone else's marker.
sudo /usr/bin/mkdir -m 0755 /run/hooktrace-audit-supervisor
sudo /usr/bin/install -o root -g root -m 0444 /dev/null /run/hooktrace-audit-supervisor/outer-pid
sudo /usr/bin/mount --bind /proc/1/ns/pid /run/hooktrace-audit-supervisor/outer-pid
sudo /usr/sbin/ip netns add hooktrace-audit
sudo /usr/sbin/ip -n hooktrace-audit link set dev lo up
sudo /usr/sbin/ip -n hooktrace-audit -brief link   # exactly lo
sudo /usr/sbin/ip -n hooktrace-audit route        # empty

sudo /usr/bin/systemd-run --unit=hooktrace-local-audit --collect --wait --pty \
  -p 'SystemCallArchitectures=native' \
  -p 'RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK' \
  -p 'SystemCallFilter=~io_uring_setup io_uring_enter io_uring_register' \
  /usr/sbin/ip netns exec hooktrace-audit /usr/bin/bwrap \
  --die-with-parent --unshare-pid --unshare-ipc --unshare-uts \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/sbin /sbin \
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --proc /proc --dev /dev --perms 01777 --tmpfs /tmp \
  --dir /run --dir /run/netns --dir /audit \
  --ro-bind /run/netns/hooktrace-audit /run/netns/hooktrace-audit \
  --ro-bind /run/hooktrace-audit-supervisor/outer-pid /run/netns/hooktrace-supervisor-pid \
  --bind "$P" /audit/project --bind "$H" /audit/home --ro-bind "$M" /audit/models \
  --chdir /audit/project --clearenv \
  --cap-add CAP_SETUID --cap-add CAP_SETGID --cap-add CAP_SETPCAP \
  /usr/bin/setpriv --reuid="$U" --regid="$G" --clear-groups \
    --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
  /usr/bin/env -i HOME=/audit/home/runner PATH=/usr/local/bin:/usr/bin:/bin \
    LANG=C.UTF-8 HOOKTRACE_TIRION_BIN=/usr/local/bin/tirion \
  /bin/bash --noprofile --norc
```

Inside the new unprivileged shell, explicitly start the **guest** daemon. It and HookTrace must be in the same private sandbox; port forwarding to a host daemon is deliberately rejected. The stock `ollama serve` binary must remain in the foreground of its child process; keep this shell alive. Limit context and avoid parallel generations. No `ollama run` or `ollama pull` is needed.

```bash
umask 077
/usr/bin/env -i HOME=/audit/home/ollama PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 \
  OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MODELS=/audit/models OLLAMA_NO_CLOUD=1 OLLAMA_NOPRUNE=1 \
  OLLAMA_NUM_PARALLEL=1 OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_CONTEXT_LENGTH=16384 \
  /usr/local/bin/ollama serve >/audit/home/ollama/server.log 2>&1 &
ollama_pid=$!
trap 'kill "$ollama_pid" 2>/dev/null || true' EXIT

# These are independent trust inputs from the staging record or verified publisher release.
# Do NOT derive the expected hash/version from whichever executable happens to be on PATH.
# Replace placeholders before running; if trusted values are unavailable, stop here.
export HOOKTRACE_TIRION_VERSION='<exact line from verified release, including any tirion prefix>'
export HOOKTRACE_TIRION_SHA256='<64 lowercase hex characters from verified release>'
# Run only the read-only preflight first; consult the main guide for audit/resume invocation.
npm run local:preflight
```

The preflight makes TCP handshakes only to test that the restricted child can reach its witness and receives an OS permission denial when it tries direct port 11434. No HTTP inference request is issued. If the daemon is not ready, only repeat the **non-generative preflight** after it becomes ready; do not repeat an unresolved generation. Never point the client to another host if this fails. Some guest configurations do not support a required namespace, systemd property, immutable filesystem layout or readable process ownership; they are **blocked**. No Windows/WSL, full protected mode, third-party native CLI, or model run is inferred from unit tests.

To exit, type `exit` in the inner shell. In the outer guest shell, confirm there are **no PIDs** before removing only the just-created namespace. Keep failure logs private and preserve the audit evidence directory; this recipe never deletes project data or the model store.

```bash
if ! sudo /usr/sbin/ip netns pids hooktrace-audit | grep -q .; then
  sudo /usr/sbin/ip netns del hooktrace-audit
  sudo /usr/bin/umount /run/hooktrace-audit-supervisor/outer-pid
  sudo /usr/bin/unlink /run/hooktrace-audit-supervisor/outer-pid
  sudo /usr/bin/rmdir /run/hooktrace-audit-supervisor
fi
```

Sources for the OS mechanisms: [iproute2 network namespaces](https://man7.org/linux/man-pages/man8/ip-netns.8.html), [bubblewrap's manual](https://github.com/containers/bubblewrap/blob/main/bwrap.xml), [systemd sandbox properties](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html), [setpriv](https://man7.org/linux/man-pages/man1/setpriv.1.html), [Ollama model listing](https://docs.ollama.com/api/tags), [Ollama local-only mode](https://docs.ollama.com/faq), [Linux Landlock network API](https://docs.kernel.org/userspace-api/landlock.html).
