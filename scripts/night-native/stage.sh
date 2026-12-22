#!/bin/bash
(
set -eu
test "$#" -eq 1
E=$1
test -d "$E"
test "$(id -u)" -ne 0
D=/srv/hooktrace/gemma-models
cd /srv/hooktrace/project
npm run local:verify-store -- "$E" gemma3:1b
test ! -e "$D"
test ! -L "$D"
test "$(realpath /srv/hooktrace)" = /srv/hooktrace
test "$(stat -c %u /srv/hooktrace)" = 0
test ! -w /srv/hooktrace
# Make sure /srv/hooktrace is on the dedicated native Linux disk, not DrvFS.
findmnt -T /srv/hooktrace -o TARGET,FSTYPE
# If this is not the intended guest disk, stop before copying.
case $(findmnt -n -T /srv/hooktrace -o FSTYPE) in ext4|xfs|btrfs) ;; *) echo 'Expected a native guest disk'; exit 1;; esac
S=$(sudo mktemp -d /srv/hooktrace/.gemma-models.XXXXXXXX)
sudo install -d -m 0755 "$S/blobs" "$S/manifests-v2" "$S/manifests/registry.ollama.ai/library/gemma3"
R=manifests/registry.ollama.ai/library/gemma3/1b
sudo cp --no-dereference -- "$E/$R" "$S/$R"
# Enumerate only the five known registry objects, not the entire host cache.
for digest in \
  76a6b777faea7a8fda1d339bfc81ea919ed429c64ed0d7c1b0617bc14afc76b6 \
  2f8c3d137f2496dcb4019e17a50f2974b89c1be1a742db3c80cc86f91cafeeef \
  e0a42594d802e5d31cdc786deb4823edb8adff66094d49de8fffe976d753e348 \
  dd084c7d92a3c1c14cc09ae77153b903fd2024b64a100a0cc8ec9316063d2dbc \
  3116c52250752e00dd06b16382e952bd33c34fd79fc4fe3a5d2c77cf7de1b14b
do
  sudo cp --no-dereference -- "$E/blobs/sha256-$digest" "$S/blobs/sha256-$digest"
done
sudo find "$S" -type f -exec chmod 0444 {} +
sudo find "$S" -type d -exec chmod 0555 {} +
npm run local:verify-store -- "$S" gemma3:1b
sudo mv -nT -- "$S" "$D"
test ! -e "$S"
npm run local:verify-store -- "$D" gemma3:1b
)
