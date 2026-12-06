#!/usr/bin/env bash
# Probe A part 1 (regression) — create a team root with a minted session and check ownership now.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
login || exit 1
WS=$(node -e 'const fs=require("fs");const p=process.argv[1];const s=JSON.parse(fs.readFileSync(p,"utf8"));const ws=Object.values(s.tables.workspaces);const m=ws.find(w=>String(w.path).endsWith("/r189-w3/trial-workspace"))||ws[0];console.log(m.path)' "$HOME_DIR/storages/workspace.json")
cp "$HOME_DIR/storages/workspace.json" "$HERE/A-workspace-before.json"
SID="session-$(new_uuid)"
P=$(jq -cn --arg s "$SID" --arg w "$WS" '{rootSessionId:$s,blueprintId:"trial-team",blueprintRevision:4,workspace:$w}')
echo "$P" > "$HERE/A-create-params.json"
echo "minted=$SID" > "$HERE/A-session.txt"
trpc team.create 2 "$P" "$HERE/A-create.json" >/dev/null
# immediately after create, before anything else
cp "$HOME_DIR/storages/workspace.json" "$HERE/A-workspace-after-create.json"
trpc team.listRoots 3 '{}' "$HERE/A-listroots-after-create.json" >/dev/null
api session/page "$(jq -cn --arg c "$SID" '{request:{address:{kind:"session",sessionId:$c},limit:100}}')" "$HERE/A-sessionpage-after-create.json" >/dev/null
jq -c '{ok:.result.ok,path:.result.value.data.path,root:.result.value.data.durable.teamSession.rootSessionId}' "$HERE/A-create.json"
jq -c --arg s "$SID" '.tables.workspaces|to_entries[].value|{path,sessionIds,has:([.sessionIds[]|select(.==$s)]|length>0)}' "$HERE/A-workspace-after-create.json"
jq -c --arg s "$SID" '.result.value.data.roots[]|select(.rootSessionId==$s)|{rootSessionId,live,memberCount,defaultWorkspace}' "$HERE/A-listroots-after-create.json"
jq -c '{ok:.result.ok,n:(.result.value.records|length),err:.result.error}' "$HERE/A-sessionpage-after-create.json"
