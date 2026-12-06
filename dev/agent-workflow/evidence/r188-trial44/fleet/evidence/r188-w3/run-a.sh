#!/usr/bin/env bash
# Probe A (regression) — new team ownership + survives host restart.
# Run against a booted host: BOOTLOG=<boot log with launch URL> ./run-a.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r188-w3.sh"
BOOTLOG=${BOOTLOG:-$LOGDIR/w3-boot-2.log}
login || exit 1
WS=$(node -e 'const fs=require("fs");const p=process.argv[1];const s=JSON.parse(fs.readFileSync(p,"utf8"));console.log(Object.values(s.tables.workspaces)[0].path)' "$WT/tests/homes/r188-w3/storages/workspace.json")
cp "$WT/tests/homes/r188-w3/storages/workspace.json" "$HERE/A-workspace-before.json"
SID="session-$(new_uuid)"
P=$(jq -cn --arg s "$SID" --arg w "$WS" '{rootSessionId:$s,blueprintId:"trial-team",blueprintRevision:4,workspace:$w}')
echo "$P" > "$HERE/A-create-params.json"
trpc team.create 2 "$P" "$HERE/A-create.json" >/dev/null
echo "minted=$SID" > "$HERE/A-session.txt"
cp "$WT/tests/homes/r188-w3/storages/workspace.json" "$HERE/A-workspace-after-create.json"
trpc team.listRoots 3 '{}' "$HERE/A-listroots-after-create.json" >/dev/null
api session/page "$(jq -cn --arg c "$SID" '{request:{address:{kind:"session",sessionId:$c},limit:100}}')" "$HERE/A-sessionpage-after-create.json" >/dev/null
jq -c '{create:.result.ok}' "$HERE/A-create.json"
jq -c --arg s "$SID" '.tables.workspaces|to_entries[].value|{path,sessionIds,has:([.sessionIds[]|select(.==$s)]|length>0)}' "$HERE/A-workspace-after-create.json"
jq -c --arg s "$SID" '.result.value.data.roots[]|select(.rootSessionId==$s)|{rootSessionId,live,memberCount,defaultWorkspace}' "$HERE/A-listroots-after-create.json"
# Restart step is manual: kill host, boot again, new login, then re-read 4/5/6:
#   trpc team.listRoots 3 {} A-listroots-after-restart.json
#   cp workspace.json A-workspace-after-restart.json
#   api session/page request{address{kind:session,sessionId}} A-sessionpage-after-restart.json
