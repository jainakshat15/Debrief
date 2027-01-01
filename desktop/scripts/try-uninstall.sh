#!/usr/bin/env bash
# Installs the built app, updates it, and uninstalls it: an update keeps the downloaded models, uninstalling removes them.
#   scripts/try-uninstall.sh <folder with the public installers>     (GitHub Actions only: it changes this computer)
set -euo pipefail
fail() { echo "::error::$1"; exit 1; }
trap 'echo "::error::stopped at line $LINENO: $BASH_COMMAND"' ERR
[ -n "${GITHUB_ACTIONS:-}" ] || { echo "Only on GitHub: this installs and removes the real app"; exit 1; }
out=$1
id=com.yourwingmanai.debrief
case "$RUNNER_OS" in
  Windows) data="$(cygpath "$LOCALAPPDATA")/$id" ;;
  *) data="$HOME/.local/share/$id" ;;
esac
install() {
  if [ "$RUNNER_OS" = Windows ]; then
    MSYS2_ARG_CONV_EXCL='*' "$out/Debrief-Windows.exe" /S "$@"
  else
    sudo dpkg -i "$out/Debrief-Linux.deb" > /dev/null || sudo apt-get install -f -y > /dev/null
  fi
}
install
mkdir -p "$data/models/swift" "$data/ai/ai-quick" "$data/jobs/rec_1"
for f in models/swift/a ai/ai-quick/b jobs/rec_1/media state.json; do echo x > "$data/$f"; done

if [ "$RUNNER_OS" = Windows ]; then
  cp "$(cygpath "$SYSTEMROOT")/System32/ping.exe" "$data/ai/llama-server.exe" # the engine is running
  "$data/ai/llama-server.exe" -n 600 127.0.0.1 > /dev/null &
  install /UPDATE
  program="$(cygpath "$LOCALAPPDATA")/Debrief"
  [ -f "$program/uninstall.exe" ] || program="$(cygpath "$LOCALAPPDATA")/debrief"
else install; fi
for f in models/swift/a ai/ai-quick/b jobs/rec_1/media; do [ -f "$data/$f" ] || fail "an update removed $f"; done
echo "ok: an update keeps the models"

if [ "$RUNNER_OS" = Windows ]; then MSYS2_ARG_CONV_EXCL='*' "$program/uninstall.exe" /S; else sudo dpkg -r debrief; fi
for _ in $(seq 60); do [ -d "$data/models" ] || [ -d "$data/ai" ] || [ -d "$data/jobs" ] || break; sleep 1; done
for d in models ai jobs; do [ ! -e "$data/$d" ] || fail "still there: $(find "$data/$d" | head -5 | tr '\n' ' ')"; done
echo "ok: uninstalling removes the models"
