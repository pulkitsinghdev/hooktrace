#!/bin/bash
# Guest shell, as the intended unprivileged user; do not run the whole block as root.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
mode=${1:-}
[[ $# -eq 1 && ( "$mode" == smoke || "$mode" == night ) ]] || { echo 'Usage: supervisor.sh smoke|night' >&2; exit 2; }
U=$(id -u); G=$(id -g); test "$U" -ne 0
P=/srv/hooktrace/project; M=/srv/hooktrace/gemma-models
test -d "$P/node_modules" && test -d "$M/blobs"
test -x /usr/local/bin/tirion
test -x /usr/local/bin/ollama
test "$(stat -c '%u:%a' /usr/local/lib/hooktrace-native.sha256)" = '0:444'
sha256sum --strict --check /usr/local/lib/hooktrace-native.sha256
test "$(realpath "$P")" = "$P"
test "$(realpath "$M")" = "$M"
test "$(findmnt -n -T "$P" -o FSTYPE)" = ext4
test "$(findmnt -n -T "$M" -o FSTYPE)" = ext4
test -z "$(git -C "$P" status --porcelain)"
test ! -e /run/netns/hooktrace-audit
test ! -e /run/hooktrace-audit-supervisor
test "$(ps -p 1 -o comm= | xargs)" = systemd
test "$(uname -m)" = x86_64
# Use a new, empty home and keep it; no cleanup of existing data.
H=$(mktemp -d /tmp/hooktrace-audit-home.XXXXXXXX)
mkdir -m 700 "$H/ollama" "$H/runner"
test ! -e /run/netns/hooktrace-audit
# Pin PID1's namespace at a real file before bwrap resolves its source paths.
# mkdir must succeed as a NEW root-owned directory; never reuse someone else's marker.
sudo /usr/bin/mkdir -m 0755 /run/hooktrace-audit-supervisor
sudo /usr/bin/install -o root -g root -m 0444 /dev/null /run/hooktrace-audit-supervisor/outer-pid
cleanup(){
  # Only remove resources created by this invocation, never a live namespace.
  if [[ ${have_net:-0} = 1 ]]; then
    local pids
    pids=$(sudo /usr/sbin/ip netns pids hooktrace-audit) || return
    [[ -z "$pids" ]] || { echo 'Namespace retained: processes are still active.' >&2; return; }
    sudo /usr/sbin/ip netns del hooktrace-audit || return
  fi
  if [[ ${have_bind:-0} = 1 ]]; then
    sudo /usr/bin/umount /run/hooktrace-audit-supervisor/outer-pid || return
  fi
  sudo /usr/bin/unlink /run/hooktrace-audit-supervisor/outer-pid || return
  sudo /usr/bin/rmdir /run/hooktrace-audit-supervisor
}
trap cleanup EXIT
sudo /usr/bin/mount --bind /proc/1/ns/pid /run/hooktrace-audit-supervisor/outer-pid
have_bind=1
sudo /usr/sbin/ip netns add hooktrace-audit
have_net=1
sudo /usr/sbin/ip -n hooktrace-audit link set dev lo up
sudo /usr/sbin/ip -n hooktrace-audit -brief link   # exactly lo
sudo /usr/sbin/ip -n hooktrace-audit route        # empty

# Only the service sees this non-recursive read-only bind. Do not import
# WSL driver, module, GPU or other host submounts through bwrap's /usr bind.
sudo /usr/bin/systemd-run --unit=hooktrace-local-audit --collect --wait --pipe \
  -p 'BindReadOnlyPaths=/usr:/usr:norbind' \
  -p 'RuntimeMaxSec=7h' \
  -p 'SystemCallArchitectures=native' \
  -p 'RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK' \
  -p 'SystemCallFilter=~io_uring_setup io_uring_enter io_uring_register' \
  -p 'SystemCallErrorNumber=EPERM' \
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
  /bin/bash --noprofile --norc /audit/project/scripts/night-native/inside.sh "$mode" </dev/null
