#!/usr/bin/env bash
# Probe C (round 45 fix target) — permanently rejected member.create must be typed,
# self-describing, and the durable operation row must close to FAILED.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
login || exit 1
FIX=$WT/.artifacts/r188/fixtures/C-ask-unenforceable.yaml
BP=$HOME_DIR/blueprints
install -m 0644 "$FIX" "$BP/C-ask-unenforceable.yaml"
sha256sum "$FIX" "$BP/C-ask-unenforceable.yaml" > "$HERE/C-fixture-sha256.txt"
trpc catalog.list 1 '{}' "$HERE/C-catalog-list.json" >/dev/null
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","revision":1}' "$HERE/C-catalog-get.json" >/dev/null
jq -c '{ok:.result.ok,rev:(.result.value.data.blueprint.revision // null),id:(.result.value.data.blueprint.blueprintId // null),err:.result.error.code}' "$HERE/C-catalog-get.json"

WS=$HOME_DIR/trial-workspace
S1="session-$(new_uuid)"
echo "C-root=$S1" > "$HERE/C-root.txt"
trpc team.create 2 "$(jq -cn --arg s "$S1" --arg w "$WS" '{rootSessionId:$s,blueprintId:"r186.ask.unenforceable",blueprintRevision:1,workspace:$w}')" "$HERE/C-create.json" >/dev/null
jq -c '{ok:.result.ok,path:.result.value.data.path,root:.result.value.data.durable.teamSession.rootSessionId,members:[.result.value.data.durable.memberInstances[]?.instanceId]}' "$HERE/C-create.json"

DOMAIN=$HOME_DIR/storages/team_domain.json
ops_before=$(jq '.tables.operations|length' "$DOMAIN")
echo "C-ops-before=$ops_before" | tee "$HERE/C-ops-counts.txt"

TK_C=c1890000-0000-4000-8000-0000000000c1
TK_C2=c1890000-0000-4000-8000-0000000000c2
printf 'TK-C=%s\nTK-C2=%s\n' "$TK_C" "$TK_C2" > "$HERE/C-tokens.txt"

MKPARAMS=$(jq -cn --arg s "$S1" --arg t "$TK_C" '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$t,delegationTemplateId:"worker",payload:{label:"w-ask"}}')
echo "$MKPARAMS" > "$HERE/C-member-create-params.json"
log_before=$(grep -ac 'TeamServiceInstallError' "$BOOTLOG" 2>/dev/null || true); log_before=${log_before:-0}
echo "C-log-install-errors-before=$log_before" | tee -a "$HERE/C-ops-counts.txt"

# --- attempt 1: fixed requestToken TK-C
trpc member.create 9 "$MKPARAMS" "$HERE/C-member-create.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode,causeName:.result.error.details.cause.details.causeName,providerCode:.result.error.details.cause.details.providerCode,instanceId:.result.error.details.cause.details.instanceId}' "$HERE/C-member-create.json"
jq -r '.result.error.message // "NO MESSAGE"' "$HERE/C-member-create.json" > "$HERE/C-member-create-message.txt"

# --- ledger right after the rejection
sleep 1
cp "$DOMAIN" "$HERE/C-domain-after-attempt1.json"
jq -r '.tables.operations|to_entries[]|.value|fromjson|{operationId,phase,generation,childSessionId,updatedAt,label:.intent.payload.label,instanceId:.intent.payload.instanceId,root:.intent.payload.rootSessionId,token:.idempotencyKey,failureDiagnostic}' "$HERE/C-domain-after-attempt1.json" > "$HERE/C-operations-after-attempt1.json"
MEMINST=$(jq -r '.result.error.details.cause.details.instanceId // empty' "$HERE/C-member-create.json")
if [[ -n "$MEMINST" ]]; then
  jq -c --arg m "$MEMINST" '.tables.operations|to_entries[]|.value|fromjson|select(.intent.payload.instanceId==$m)|{operationId,phase,generation,childSessionId,updatedAt,failureDiagnostic}' "$HERE/C-domain-after-attempt1.json" > "$HERE/C-op-matched.json"
  jq -c --arg m "$MEMINST" '[.tables.member_instances|to_entries[]|.value|fromjson|select(.instanceId==$m)]|length' "$HERE/C-domain-after-attempt1.json" > "$HERE/C-member-rows-for-instance.txt"
else
  echo '{}' > "$HERE/C-op-matched.json"; echo -1 > "$HERE/C-member-rows-for-instance.txt"
fi
cat "$HERE/C-op-matched.json"
echo "member-rows-for-rejected-instance=$(cat "$HERE/C-member-rows-for-instance.txt")"
# zero side effects: bindings, members, pending interventions, report.md
trpc team.getProjection 9 "$(jq -cn --arg s "$S1" '{teamSessionId:$s}')" "$HERE/C-projection.json" >/dev/null
trpc intervention.list 8 "$(jq -cn --arg s "$S1" '{teamSessionId:$s}')" "$HERE/C-interventions.json" >/dev/null
echo "C-members=$(jq -c '[.result.value.data.projection.members[].instanceId]' "$HERE/C-projection.json") interventions=$(jq -c '.result.value.data.items|length' "$HERE/C-interventions.json")"
[[ -e /work/report.md ]] && echo 'REPORT-PRESENT' || echo 'REPORT-ABSENT'
jq -c --arg s "$S1" '[.tables.session_bindings|to_entries[]|.value|fromjson|select(.rootSessionId==$s and .kind=="team-member")]|length' "$HERE/C-domain-after-attempt1.json" | sed 's/^/member-bindings-for-root=/'

# --- attempt 2: replay the SAME requestToken
trpc member.create 9 "$MKPARAMS" "$HERE/C-member-create-replay.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,failureDiagnostic:.result.error.details.failureDiagnostic,causeCode:.result.error.details.cause.details.causeCode}' "$HERE/C-member-create-replay.json"
sleep 1
cp "$DOMAIN" "$HERE/C-domain-after-replay.json"
echo "ops-after-replay=$(jq '.tables.operations|length' "$HERE/C-domain-after-replay.json")" | tee -a "$HERE/C-ops-counts.txt"
log_after=$(grep -ac 'TeamServiceInstallError' "$BOOTLOG" 2>/dev/null || true); log_after=${log_after:-0}
echo "C-log-install-errors-after-replay=$log_after" | tee -a "$HERE/C-ops-counts.txt"

# --- attempt 3: a NEW requestToken
MKPARAMS2=$(jq -cn --arg s "$S1" --arg t "$TK_C2" '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$t,delegationTemplateId:"worker",payload:{label:"w-ask-2"}}')
trpc member.create 9 "$MKPARAMS2" "$HERE/C-member-create-newtoken.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode,causeName:.result.error.details.cause.details.causeName,instanceId:.result.error.details.cause.details.instanceId}' "$HERE/C-member-create-newtoken.json"
sleep 1
cp "$DOMAIN" "$HERE/C-domain-after-newtoken.json"
jq -r '.tables.operations|to_entries[]|.value|fromjson|{operationId,phase,childSessionId,label:.intent.payload.label,instanceId:.intent.payload.instanceId,failureDiagnostic}' "$HERE/C-domain-after-newtoken.json" > "$HERE/C-operations-final.json"
echo "ops-final=$(jq '.tables.operations|length' "$HERE/C-domain-after-newtoken.json")" | tee -a "$HERE/C-ops-counts.txt"
jq -c 'select(.phase=="FAILED")|{operationId,label,instanceId,childSessionId,diag:(.failureDiagnostic|tostring|.[0:120])}' "$HERE/C-operations-final.json"
