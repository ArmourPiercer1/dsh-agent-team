#!/usr/bin/env bash
# Probe D: install-time MEMBER_ASK_WITHOUT_CONTROL -> catalog.get + team.create rejected, no side effects.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$(dirname "$0")"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
export DSH_TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' "$WT/.artifacts/r189/logs/boot-r189-w4.log" | tail -1 | cut -d= -f2)
RPC="python3 ./rpc.py http://127.0.0.1:3297"
H="$WT/tests/homes/r189-w4"
WS="$H/trial-workspace"
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a D-run.log; }

# 0. baseline
jq -c '{teams:(.tables.team_sessions|length),ops:(.tables.operations|length),inst:(.tables.member_instances|length),overlays:(.tables.permission_overlays|length)}' "$H/storages/team_domain.json" > D-baseline-counts.json
ls "$H/sessions" > D-sessions-before.txt
log "baseline $(cat D-baseline-counts.json)"

# 1. fixture copy (r189 fixtures/ dir does not exist; r188 path per README-infra)
FIX=$WT/.artifacts/r188/fixtures/D-ask-without-control.yaml
install -m 0644 "$FIX" "$H/blueprints/D-ask-without-control.yaml"
sha256sum "$FIX" "$H/blueprints/D-ask-without-control.yaml" > D-fixture-sha256.txt
log "fixture installed"

# 2. catalog.list: identity present
echo '{}' > /tmp/empty.json
$RPC team-remote catalog.list /tmp/empty.json D-catalog-list.json 1 | tee -a D-run.log
jq -c '.result.value.data.blueprints[] | select(.blueprintId=="r186.ask.without.control")' D-catalog-list.json | tee -a D-run.log

# 3. catalog.get must be rejected
echo '{"blueprintId":"r186.ask.without.control","blueprintRevision":1}' > D-catalog-get-args.json
$RPC team-remote catalog.get D-catalog-get-args.json D-catalog-get.json 1 | tee -a D-run.log
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:(.result.error.details.cause.details.code//null),causeName:(.result.error.details.cause.details.causeName//null),message:(.result.error.message//.result.error.details.cause.message//null)}' D-catalog-get.json | tee -a D-run.log

# 4. team.create must be rejected for the same reason
DROOT="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"; echo "$DROOT" > D-root.txt
jq -cn --arg s "$DROOT" --arg w "$WS" '{rootSessionId:$s,blueprintId:"r186.ask.without.control",blueprintRevision:1,workspace:$w}' > D-create-args.json
$RPC team-remote team.create D-create-args.json D-create.json 2 | tee -a D-run.log
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:(.result.error.details.cause.details.code//null),message:(.result.error.message//null)}' D-create.json | tee -a D-run.log

# 5. absence checks
jq -c '{teams:(.tables.team_sessions|length),ops:(.tables.operations|length),inst:(.tables.member_instances|length),overlays:(.tables.permission_overlays|length)}' "$H/storages/team_domain.json" > D-after-counts.json
ls "$H/sessions" > D-sessions-after.txt
diff D-sessions-before.txt D-sessions-after.txt > D-sessions-diff.txt; echo "sessionsDiffExit=$?" | tee -a D-run.log
ls -l "$WS/work/report.md" > D-report-md.txt 2>&1; echo "reportMdLsExit=$?" | tee -a D-run.log
jq -c --slurpfile a D-baseline-counts.json --slurpfile b D-after-counts.json '{same:($a[0]==$b[0]),before:$a[0],after:$b[0]}' /dev/null | tee -a D-run.log
log "done"
