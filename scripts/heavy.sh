#!/bin/bash
# usage: scripts/heavy.sh <command...>
# At most two heavy commands at a time over all worktrees (8 cores, 8 GB).
# HEAVY_ALONE=1 takes both places: whole suites, builds and e2e.
D="$(cd "$(git rev-parse --git-common-dir)" && pwd)/factory-heavy"
mkdir -p "$D"
take() { # $1 = lock dir
  if mkdir "$1" 2>/dev/null; then echo $$ > "$1/pid"; return 0; fi
  p=$(cat "$1/pid" 2>/dev/null)
  if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then rm -f "$1/pid"; rmdir "$1" 2>/dev/null; fi
  return 1
}
A="$D/a"; B="$D/b"; mine=""
trap 'for l in $mine; do rm -f "$l/pid"; rmdir "$l"; done' EXIT
trap 'exit 130' INT TERM
if [ -n "$HEAVY_ALONE" ]; then
  until take "$A"; do sleep 2; done; mine="$A"
  until take "$B"; do sleep 2; done; mine="$A $B"
else
  while :; do take "$A" && { mine="$A"; break; }; take "$B" && { mine="$B"; break; }; sleep 2; done
fi
"$@"
