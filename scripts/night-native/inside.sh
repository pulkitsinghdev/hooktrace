#!/bin/bash
set -euo pipefail
umask 077
export HOOKTRACE_LOCAL_MODEL=gemma3:1b
sha256sum --strict --check /usr/local/lib/hooktrace-native.sha256
# Independently measured from the signed Linux x86-64 archive.
# Keep the alternatives tree outside the sandbox: use Bash builtins instead
# of awk to require one matching entry in the already-verified hash list.
export HOOKTRACE_TIRION_SHA256='22a1619cc370d24c17693130c14bf692a53ee1a862beb4b0b7d73aa11a35b919'
tirion_pin_seen=0
while read -r sum path; do
  if [[ "$path" == /usr/local/bin/tirion ]]; then
    [[ "$tirion_pin_seen" == 0 && "$sum" == "$HOOKTRACE_TIRION_SHA256" ]]
    tirion_pin_seen=1
  fi
done < /usr/local/lib/hooktrace-native.sha256
[[ "$tirion_pin_seen" == 1 ]]
unset sum path tirion_pin_seen
# Existing preflight rechecks the actual binary, under its Landlock guard.
export HOOKTRACE_TIRION_VERSION='tirion 0.5.0.983+a793bae22837'
/usr/bin/env -i HOME=/audit/home/ollama PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 \
  OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MODELS=/audit/models OLLAMA_NO_CLOUD=1 OLLAMA_NOPRUNE=1 \
  OLLAMA_NUM_PARALLEL=1 OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_CONTEXT_LENGTH=16384 \
  /usr/local/bin/ollama serve >/audit/home/ollama/server.log 2>&1 &
daemon=$!
trap 'kill "$daemon" 2>/dev/null || true; wait "$daemon" 2>/dev/null || true' EXIT
# Check listener existence without sending an HTTP request. Real preflight still attests the owner.
for i in {1..30}; do
  kill -0 "$daemon"
  if grep -q '0100007F:2CAA.* 0A ' /proc/self/net/tcp; then break; fi
  sleep 1
done
exec_status=0
/usr/bin/python3 -I /audit/project/scripts/night-native/run.py "$1" || exec_status=$?
exit "$exec_status"
