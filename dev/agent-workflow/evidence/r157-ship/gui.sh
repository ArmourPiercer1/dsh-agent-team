#!/usr/bin/env bash
# r154 GUI helpers (bsk). Every bash call must start with open_app: the scoped
# session binding does not survive between tool calls.
set -uo pipefail
ROOT="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut"
export BSK_HOME="$ROOT/.artifacts/bsk6"
export PATH="$ROOT/.artifacts/browser-skill2/bin:$PATH"
export BSK_SCOPE="${BSK_SCOPE:-r157}"
URL=$(cat "$ROOT/.artifacts/r157-url.txt")
VOMDIR="$ROOT/.artifacts/r157/gui"; mkdir -p "$VOMDIR"
open_app() {
  bsk open "$URL" >/dev/null 2>&1
  # the preview notice appears once per fresh browser profile
  local h
  h=$(bsk sync 2>/dev/null | grep -E 'button "继续"' | grep -o '@e[0-9]*' | head -1)
  if [ -n "$h" ]; then bsk click "$h" >/dev/null 2>&1; sleep 1; fi
}
syncv() { bsk sync 2>&1; }
ref() { syncv | grep -E "$1" | grep -o '@e[0-9]*' | head -1; }
clk() {
  local pat="$1" label="${2:-$1}" h
  h=$(ref "$pat")
  if [ -z "$h" ]; then echo "MISS: $label"; syncv | tail -20; return 1; fi
  echo "CLICK $label -> $h"
  bsk click "$h" 2>&1 | tail -2
}
fill() {
  local pat="$1" text="$2" h
  h=$(ref "$pat")
  if [ -z "$h" ]; then echo "MISS fill: $pat"; return 1; fi
  echo "FILL $pat -> $h"
  bsk fill "$h" "$text" 2>&1 | tail -2
}
dump() { syncv > "$VOMDIR/$1.txt" 2>&1; echo "dump $1 lines=$(wc -l < "$VOMDIR/$1.txt")"; }
shot() { bsk screenshot --out "$VOMDIR/$1.png" 2>&1 | tail -1; }
