#!/usr/bin/env bash
# Probe E1/E2 — real shipped flow (control chain + member presets) must not regress.
# E1: shipped trial-team rev4: create -> leader creates worker -> delegate `echo hello`
#     (ask lane) -> Officer control -> leader resolves allow -> worker runs, output hello.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r188-w3.sh"
BOOTLOG=${BOOTLOG:-$LOGDIR/w3-boot-2.log}
login || exit 1
# E2 — both plugin-shipped team presets exist and read real content
api agentPresets/list '{}' "$HERE/E-presets-list.json" >/dev/null
jq -c '[.result.value.presets[]|.id]' "$HERE/E-presets-list.json"
api agentPresets/read '{"agentPreset":"team-standard"}' "$HERE/E-preset-team-standard.json" >/dev/null
api agentPresets/read '{"agentPreset":"team-cordis"}' "$HERE/E-preset-team-cordis.json" >/dev/null
jq -r '"team-standard chars=" + ((.result.value.content|length)|tostring)' "$HERE/E-preset-team-standard.json"
jq -r '"team-cordis chars=" + ((.result.value.content|length)|tostring)' "$HERE/E-preset-team-cordis.json"
# E1 — reuse the A team (its root is the team this probe's ledger reads)
TEAM=${TEAM:-$(grep '^minted=' "$HERE/A-session.txt" | cut -d= -f2)}
api session/prompt "$(jq -cn --arg s "$TEAM" --arg rid "$(new_uuid)" '{request:{requestId:$rid,sessionId:$s,mode:"queue",content:[{type:"text",text:"You are the Leader. Do exactly this, once, in order:\n1. Call team_create_member with template \"worker\" and label \"w-1\".\n2. Call team_delegate targeting the new worker instance with the task: run the bash command `echo hello` and report its exact stdout.\nUse the default asynchronous delegation. Do not run bash yourself. When both calls are accepted, reply with one short status line."}]}}')" "$HERE/E-prompt-1.json" >/dev/null
jq -c '.result' "$HERE/E-prompt-1.json"
trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/E-projection-2.json" >/dev/null
trpc team.getLedgerPage 8 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s,afterSequence:0,limit:200}')" "$HERE/E-ledger.json" >/dev/null
jq -r '.result.value.data.entries[]|"\(.sequence) \(.factType) \(.payload.kind // .payload.action // .payload.decision // "")"' "$HERE/E-ledger.json"
