#!/usr/bin/env bash
# Probe A — fresh-team ownership + visibility across a full host restart (r189-w2).
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/A-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }

say "A start"
cp "$H/storages/workspace.json" "$EV/A-workspace-before.json"
WS=$(workspace_path)
say "workspace id=$(workspace_id) path=$WS"
ROOT="session-$(uuid)"
echo "$ROOT" > "$EV/A-root.txt"
say "minted root=$ROOT (no session/create)"

ensure_up A1 || { say "BOOT1 FAILED"; exit 1; }
say "boot1 ok"
cp "$H/storages/team_domain.json" "$EV/baseline-team-domain.json"

printf '{"rootSessionId":"%s","blueprintId":"trial-team","blueprintRevision":4,"workspace":"%s"}' "$ROOT" "$WS" > "$EV/A-create-args.json"
say "team.create $(rpc team team.create "$EV/A-create-args.json" A-create.json 2 | tee -a "$LOG")"
say "create result: $(jget "$EV/A-create.json" 'JSON.stringify(j.result)')"

cp "$H/storages/workspace.json" "$EV/A-workspace-after-create.json"
say "workspace after-create sessionIds=$(jget "$EV/A-workspace-after-create.json" 'j.tables.workspaces[j.global.workspaceIds[0]].sessionIds')"

say "listRoots $(rpc team team.listRoots '{}' A-listroots-after.json 3 | tee -a "$LOG")"
say "listRoots hit: $(jget "$EV/A-listroots-after.json" 'JSON.stringify(j.result.value.data.roots.find(r=>r.rootSessionId==="'"$ROOT"'"))')"

printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":2,"maxMessages":100}}' "$ROOT" > "$EV/A-page-args.json"
say "session/events(404 expected on rc.2) $(rpc api session/events '{"request":{"address":{"kind":"session","sessionId":"'"$ROOT"'"},"afterSeq":0}}' A-events-before-restart.json | tee -a "$LOG")"
say "session/page $(rpc api session/page "$EV/A-page-args.json" A-page-before-restart.json | tee -a "$LOG")"
say "page-before records=$(jget "$EV/A-page-before-restart.json" '(j.result.value&&j.result.value.records||[]).length')"

say "A restart now"
stop
boot A2 || { say "BOOT2 FAILED"; exit 1; }
say "boot2 (restart) ok"
cp "$H/storages/workspace.json" "$EV/A-workspace-after-restart.json"
say "workspace after-restart sessionIds=$(jget "$EV/A-workspace-after-restart.json" 'j.tables.workspaces[j.global.workspaceIds[0]].sessionIds')"
say "listRoots2 $(rpc team team.listRoots '{}' A-listroots-after-restart.json 3 | tee -a "$LOG")"
say "listRoots2 hit: $(jget "$EV/A-listroots-after-restart.json" 'JSON.stringify(j.result.value.data.roots.find(r=>r.rootSessionId==="'"$ROOT"'"))')"
say "session/page2 $(rpc api session/page "$EV/A-page-args.json" A-page-after-restart.json | tee -a "$LOG")"
say "page-after records=$(jget "$EV/A-page-after-restart.json" '(j.result.value&&j.result.value.records||[]).length')"

say "A done (host left running for later probes)"
