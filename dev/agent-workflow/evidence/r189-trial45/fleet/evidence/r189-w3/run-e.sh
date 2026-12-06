#!/usr/bin/env bash
# Probe E — shipped trial-team rev4 real delegation chain (bash ask lane + control) and
# both plugin-shipped team presets.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
login || exit 1
# ---- E2: preset catalog
api agentPresets/list '{}' "$HERE/E-presets-list.json" >/dev/null
jq -c '[.result.value.presets[]|.id]' "$HERE/E-presets-list.json"
api agentPresets/read '{"agentPreset":"team-standard"}' "$HERE/E-preset-team-standard.json" >/dev/null
api agentPresets/read '{"agentPreset":"team-cordis"}' "$HERE/E-preset-team-cordis.json" >/dev/null
jq -r '"team-standard chars=" + (((.result.value.content // "")|length)|tostring) + " ok=" + (.result.ok|tostring)' "$HERE/E-preset-team-standard.json"
jq -r '"team-cordis chars=" + (((.result.value.content // "")|length)|tostring) + " ok=" + (.result.ok|tostring)' "$HERE/E-preset-team-cordis.json"

# ---- E1: real control chain
TEAM=$(sed -E 's/minted=//' "$HERE/A-session.txt")
DOMAIN=$HOME_DIR/storages/team_domain.json
PROMPT='You are the Leader. Do exactly this, once, in order:
1. Call team_create_member with template "worker" and label "w-1".
2. Call team_delegate targeting the new worker instance with the task: run the bash command `echo hello` and report its exact stdout.
Use the default asynchronous delegation. Do not run bash yourself. When both calls are accepted, reply with one short status line.'
api session/prompt "$(jq -cn --arg s "$TEAM" --arg rid "$(new_uuid)" --arg m "$PROMPT" '{request:{requestId:$rid,sessionId:$s,mode:"queue",content:[{type:"text",text:$m}]}}')" "$HERE/E-prompt-1.json" >/dev/null
jq -c '{ok:.result.ok,err:.result.error}' "$HERE/E-prompt-1.json"

LOCAL=""
for i in $(seq 1 40); do
  trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/E-proj-poll.json" >/dev/null
  trpc team.getLedgerPage 8 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s,afterSequence:0,limit:200}')" "$HERE/E-ledger-poll.json" >/dev/null
  LOCAL=$(jq -r '.result.value.data.projection.members[]|select(.templateId=="worker")|.instanceId' "$HERE/E-proj-poll.json" | head -1)
  decided=$(jq -r '[.result.value.data.entries[]?|select(.factType=="control-decision-recorded")]|length' "$HERE/E-ledger-poll.json")
  settled=$(jq -r --arg m "$LOCAL" '[.result.value.data.projection.members[]|select(.instanceId==$m and .lifecycle=="SETTLED")]|length' "$HERE/E-proj-poll.json" 2>/dev/null)
  echo "poll $i worker=${LOCAL:-none} decisions=$decided settled=$settled"
  [[ -n "$LOCAL" && "$decided" -ge 1 && "$settled" -ge 1 ]] && { sleep 4; break; }
  sleep 5
done

cp "$HERE/E-proj-poll.json" "$HERE/E-projection-final.json"
cp "$HERE/E-ledger-poll.json" "$HERE/E-ledger.json"
jq -r '.result.value.data.entries[]|"\(.sequence) \(.factType) kind=\(.payload.kind // "") action=\(.payload.action // "") decision=\(.payload.decision // "") requestId=\(.payload.requestId // "")"' "$HERE/E-ledger.json"
echo "worker=$LOCAL"
# worker child session from the durable binding
CHILD=$(jq -r --arg s "$TEAM" '.tables.session_bindings|to_entries[]|.value|fromjson|select(.rootSessionId==$s and .kind=="team-member")|.sessionId' "$DOMAIN" | head -1)
echo "child=$CHILD" | tee "$HERE/E-worker-ids.txt"
echo "worker=$LOCAL" >> "$HERE/E-worker-ids.txt"
if [[ -n "$CHILD" ]]; then
  api session/page "$(jq -cn --arg c "$CHILD" '{request:{address:{kind:"session",sessionId:$c},limit:400}}')" "$HERE/E-worker-page.json" >/dev/null
  jq -r '.result.value.records[]|select(.type=="event" and .event.type=="tool/result")|"seq=\(.event.seq) \(.event.data|tostring|.[0:400])"' "$HERE/E-worker-page.json" | tail -4
fi
jq -c --arg m "$LOCAL" '.result.value.data.projection.members[]|select(.instanceId==$m)|{instanceId,lifecycle,residency}' "$HERE/E-projection-final.json"
# operations for this team
jq -r --arg s "$TEAM" '.tables.operations|to_entries[]|.value|fromjson|select(.intent.payload.rootSessionId==$s)|{operationId,phase,label:.intent.payload.label}' "$DOMAIN" > "$HERE/E-operations.json"
echo "E-team-ops:"; cat "$HERE/E-operations.json"
