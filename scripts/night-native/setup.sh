#!/bin/bash
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
usage(){ echo 'Usage (as nonroot): setup.sh fetch|verify|install /absolute/new-or-existing-release-directory' >&2; exit 2; }
[[ $# == 2 && $2 = /* && $EUID != 0 ]] || usage
mode=$1; d=$2
case $mode in fetch|verify|install) ;; *) usage;; esac
o=ollama-linux-amd64.tar.zst
t=tirion-x86_64-unknown-linux-musl.tar.gz
if [[ $mode = fetch ]]; then
  mkdir -- "$d"
  curl -fL --proto '=https' --proto-redir '=https' --retry 2 -o "$d/$o" "https://github.com/ollama/ollama/releases/download/v0.40.25/$o"
  for f in "$t" "$t.asc" "$t.sha256"; do
    curl -fL --proto '=https' --proto-redir '=https' --retry 2 -o "$d/$f" "https://github.com/tirioncode/tirion/releases/download/v0.5.0.983/$f"
  done
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -m700 "$work/gnupg"
verify(){
  local dir=$1
  (cd "$dir"; sha256sum --strict --check "$here/releases.sha256")
  gpg --batch --homedir "$work/gnupg" --dearmor < "$here/tirion-release-key.asc" > "$work/tirion.gpg"
  gpg --batch --homedir "$work/gnupg" --show-keys --with-colons "$work/tirion.gpg" | awk -F: '$1=="fpr"{print $10; exit}' | grep -Fx '679F1EE92B19609DE816FDE81DB198F93525EC1A'
  gpg --batch --no-autostart --homedir "$work/gnupg" --no-default-keyring --keyring "$work/tirion.gpg" \
    --status-fd 1 --verify "$dir/$t.asc" "$dir/$t" > "$work/signature.txt"
  grep -Eq '^\[GNUPG:\] VALIDSIG .* 679F1EE92B19609DE816FDE81DB198F93525EC1A$' "$work/signature.txt"
  cat "$work/signature.txt"
}
verify "$d"
if [[ $mode != install ]]; then exit 0; fi
test ! -e "$d/tirion-verified-signature.txt"
test ! -L "$d/tirion-verified-signature.txt"
command -v zstd >/dev/null
# Archive extraction as non-root. Never run publisher installers or registration.
mkdir "$work/ollama" "$work/tirion"
tar -I zstd -xf "$d/$o" --no-same-owner --no-same-permissions -C "$work/ollama"
tar -xzf "$d/$t" --no-same-owner --no-same-permissions -C "$work/tirion" tirion
for f in "$work/ollama/bin/ollama" "$work/tirion/tirion"; do test -f "$f"; test ! -L "$f"; done
test -d "$work/ollama/lib/ollama"
test ! -L "$work/ollama/lib/ollama"
# Recheck archives after extraction, and calculate executable pins from the verified payload.
(cd "$d"; sha256sum --strict --check "$here/releases.sha256")
os=$(sha256sum "$work/ollama/bin/ollama"); os=${os%% *}
ts=$(sha256sum "$work/tirion/tirion"); ts=${ts%% *}
test "$ts" = '22a1619cc370d24c17693130c14bf692a53ee1a862beb4b0b7d73aa11a35b919'
# First and only privileged phase. No network, no executable launch, no overwrites.
# This is a dedicated-guest operator install; do not run with an untrusted local writer.
sudo /bin/bash -s -- "$work" "$os" "$ts" "$(id -g)" <<'ROOT'
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
w=$1; os=$2; ts=$3; operator_gid=$4
for d in /usr/local/bin /usr/local/lib; do
  test "$(realpath "$d")" = "$d"
  test "$(stat -c %u "$d")" = 0
done
for f in /usr/local/bin/ollama /usr/local/bin/tirion /usr/local/lib/ollama /usr/local/lib/hooktrace-native.sha256; do
  test ! -e "$f"; test ! -L "$f"
done
install -m0755 "$w/ollama/bin/ollama" /usr/local/bin/ollama
install -m0755 "$w/tirion/tirion" /usr/local/bin/tirion
cp -a --no-preserve=ownership "$w/ollama/lib/ollama" /usr/local/lib/ollama
chmod -R go-w /usr/local/lib/ollama
# Extraction under umask 077 leaves the CPU runtime root-only. Give only
# the operator group access to the CPU runner and its libraries.
cpu=/usr/local/lib/ollama
test "$(realpath "$cpu")" = "$cpu"
test -f "$cpu/llama-server" && test ! -L "$cpu/llama-server"
test "$(stat -c %u "$cpu")" = 0
test "$(stat -c %u "$cpu/llama-server")" = 0
test "$operator_gid" -gt 0
chgrp "$operator_gid" "$cpu" "$cpu/llama-server"
chmod 0750 "$cpu/llama-server"
find "$cpu" -maxdepth 1 -type f -user root -name 'lib*.so*' -exec chgrp "$operator_gid" {} + -exec chmod g+r,go-w {} +
chmod 0750 "$cpu"

printf '%s  %s\n' "$os" /usr/local/bin/ollama "$ts" /usr/local/bin/tirion > /usr/local/lib/hooktrace-native.sha256
chmod 0444 /usr/local/lib/hooktrace-native.sha256
sha256sum --strict --check /usr/local/lib/hooktrace-native.sha256
ROOT
(umask 077; set -o noclobber; cat "$work/signature.txt" > "$d/tirion-verified-signature.txt")
