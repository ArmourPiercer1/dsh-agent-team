#!/usr/bin/env bash
# Probe A part 2 — after a cold host restart and a fresh login, ownership must still hold.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
rm -f "$JAR"
login || exit 1
SID=$(sed -E 's/minted=//' "$HERE/A-session.txt")
cp "$HOME_DIR/storages/workspace.json" "$HERE/A-workspace-after-restart.json"
trpc team.listRoots 3 '{}' "$HERE/A-listroots-after-restart.json" >/dev/null
api session/page "$(jq -cn --arg c "$SID" '{request:{address:{kind:"session",sessionId:$c},limit:100}}')" "$HERE/A-sessionpage-after-restart.json" >/dev/null
echo "SID=$SID"
jq -c --arg s "$SID" '.tables.workspaces|to_entries[].value|{path,sessionIds,has:([.sessionIds[]|select(.==$s)]|length>0)}' "$HERE/A-workspace-after-restart.json"
jq -c --arg s "$SID" '.result.value.data.roots[]|select(.rootSessionId==$s)|{rootSessionId,live,memberCount,defaultWorkspace}' "$HERE/A-listroots-after-restart.json"
jq -c '{ok:.result.ok,n:(.result.value.records|length),types:[.result.value.records[]?.type]|unique,err:.result.error}' "$HERE/A-sessionpage-after-restart.json"
