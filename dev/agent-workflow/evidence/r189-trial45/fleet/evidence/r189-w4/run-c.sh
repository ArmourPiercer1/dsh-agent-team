#!/usr/bin/env bash
# Probe C: permanent MEMBER_ASK_UNENFORCEABLE at member.create -> typed refusal + ledger FAILED tail.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$(dirname "$0")"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
export DSH_TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' "$WT/.artifacts/r189/logs/boot-r189-w4.log" | tail -1 | cut -d= -f2)
RPC="python3 ./rpc.py http://127.0.0.1:3297"
H="$WT/tests/homes/r189-w4"
WS="$H/trial-workspace"
LOG=$WT/.artifacts/r189/logs/boot-r189-w4.log
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a C-run.log; }

# 1. fixture copy (from r188 fixtures: r189 fixtures/ dir does not exist; noted in report)
FIX=$WT/.artifacts/r188/fixtures/C-ask-unenforceable.yaml
install -m 0644 "$FIX" "$H/blueprints/C-ask-unenforceable.yaml"
sha256sum "$FIX" "$H/blueprints/C-ask-unenforceable.yaml" > C-fixture-sha256.txt
log "fixture installed $(cat C-fixture-sha256.txt | tr '\n' ' ')"

# 2. catalog list/get must load
echo '{}' > /tmp/empty.json
$RPC team-remote catalog.list /tmp/empty.json C-catalog-list.json 1 | tee -a C-run.log
jq -c '.result.value.data.blueprints[] | select(.blueprintId=="r186.ask.unenforceable")' C-catalog-list.json | tee -a C-run.log
echo '{"blueprintId":"r186.ask.unenforceable","revision":1}' > C-catalog-get-args.json
$RPC team-remote catalog.get C-catalog-get-args.json C-catalog-get.json 1 | tee -a C-run.log
jq -c '{ok:.result.ok,code:.result.error.code,nested:(.result.error.details.cause.details.code // null),rev:(.result.value.data.blueprint.revision // null)}' C-catalog-get.json | tee -a C-run.log

# 3. team.create should succeed
CROOT="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"; echo "$CROOT" > C-root.txt
jq -cn --arg s "$CROOT" --arg w "$WS" '{rootSessionId:$s,blueprintId:"r186.ask.unenforceable",blueprintRevision:1,workspace:$w}' > C-create-args.json
$RPC team-remote team.create C-create-args.json C-create.json 2 | tee -a C-run.log
jq -c '{ok:.result.ok,code:.result.error.code,root:(.result.value.data.durable.teamSession.rootSessionId // null)}' C-create.json | tee -a C-run.log

# durable operations before member.create
jq -r '.tables.operations | to_entries[] | .value | fromjson | [.operationId,.phase,(.intent.payload.label // "-"),(.intent.payload.requestToken // "-")] | @tsv' "$H/storages/team_domain.json" > C-operations-before.tsv
log "operations before: $(wc -l < C-operations-before.tsv)"

# 4. fixed requestToken TK-C
TK_C="TK-C-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$TK_C" > C-token.txt
jq -cn --arg t "$CROOT" --arg tk "$TK_C" '{teamSessionId:$t,caller:{kind:"human",humanId:$t},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-ask-C"}}' > C-member-create-args.json
$RPC team-remote member.create C-member-create-args.json C-member-create.json 9 | tee -a C-run.log

# 5. ledger tail immediately
jq -r '.tables.operations | to_entries[] | .value | fromjson | {operationId,phase,childSessionId,generation,requestToken:(.intent.payload.requestToken // null),label:(.intent.payload.label // null),instanceId:(.intent.payload.instanceId // null),failureDiagnostic}' "$H/storages/team_domain.json" > C-operations-after-create.json
jq -c 'select(.requestToken=="'"$TK_C"'")' C-operations-after-create.json | tee -a C-run.log
jq -c --arg tk "$TK_C" 'select(.requestToken==$tk)' C-operations-after-create.json > C-operation-TK-C.json

# side effects: members / interventions / report.md / child sessions bound
jq -cn --arg t "$CROOT" '{teamSessionId:$t}' > C-projection-args.json
$RPC team-remote team.getProjection C-projection-args.json C-projection.json 9 >/dev/null
jq -c '{members:[.result.value.data.projection.members[]|{instanceId,templateId,label,lifecycle,childSessionId}],memberCount:(.result.value.data.projection.members|length)}' C-projection.json | tee -a C-run.log
$RPC team-remote intervention.list C-projection-args.json C-interventions.json 8 >/dev/null
jq -c '{items:(.result.value.data.items|length? // 0),cases:(.result.value.data.cases|length? // 0)}' C-interventions.json | tee -a C-run.log
{ for p in /work/report.md "$WS/report.md" "$WS/work/report.md"; do [ -e "$p" ] && echo "EXISTS $p" || echo "ABSENT $p"; done; } > C-absence-check.txt
cat C-absence-check.txt | tee -a C-run.log

# 6. replay the SAME token, byte-identical args
ERR_BEFORE=$(grep -c 'TeamServiceInstallError' "$LOG")
$RPC team-remote member.create C-member-create-args.json C-member-create-replay.json 9 | tee -a C-run.log
ERR_AFTER=$(grep -c 'TeamServiceInstallError' "$LOG")
echo "installErrorsBefore=$ERR_BEFORE after=$ERR_AFTER" | tee -a C-run.log
jq -r '.tables.operations | to_entries[] | .value | fromjson | {operationId,phase,requestToken:(.intent.payload.requestToken // null),failureDiagnostic}' "$H/storages/team_domain.json" > C-operations-after-replay.json
echo "operations after replay: $(wc -l < C-operations-after-replay.json)" | tee -a C-run.log
jq -c 'select(.requestToken=="'"$TK_C"'")' C-operations-after-replay.json | tee -a C-run.log

# 7. new token TK-C2 -> same policy refusal, one more FAILED row
TK_C2="TK-C2-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$TK_C2" > C-token2.txt
jq -cn --arg t "$CROOT" --arg tk "$TK_C2" '{teamSessionId:$t,caller:{kind:"human",humanId:$t},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-ask-C2"}}' > C-member-create2-args.json
$RPC team-remote member.create C-member-create2-args.json C-member-create2.json 9 | tee -a C-run.log
jq -r '.tables.operations | to_entries[] | .value | fromjson | {operationId,phase,requestToken:(.intent.payload.requestToken // null),failureDiagnostic}' "$H/storages/team_domain.json" > C-operations-after-token2.json
jq -c 'select(.requestToken=="'"$TK_C2"'")' C-operations-after-token2.json | tee -a C-run.log
echo "operations final: $(wc -l < C-operations-after-token2.json)" | tee -a C-run.log

# diagnostics text shortcut
jq -r --arg tk "$TK_C" 'select(.requestToken==$tk) | .failureDiagnostic' C-operation-TK-C.json > C-failureDiagnostic.txt
