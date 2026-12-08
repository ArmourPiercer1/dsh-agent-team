#!/usr/bin/env bash
# Probe C (the round's fix target) — an ask lane the ceiling cannot enforce must
# reject with a typed, self-describing policy error; never silent success.
# Fixture is read-only in the main checkout; we copy it into THIS world's blueprints/.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r188-w3.sh"
BOOTLOG=${BOOTLOG:-$LOGDIR/w3-boot-2.log}
login || exit 1
FIX=/home/armourpiercer/projects/dsh-agent-team/.artifacts/r186/fixtures/C-ask-unenforceable.yaml
BP=$WT/tests/homes/r188-w3/blueprints
install -m 0644 "$FIX" "$BP/C-ask-unenforceable.yaml"
sha256sum "$FIX" "$BP/C-ask-unenforceable.yaml" > "$HERE/C-fixture-sha256.txt"
trpc catalog.list 1 '{}' "$HERE/C-catalog-list.json" >/dev/null
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","revision":1}' "$HERE/C-catalog-get.json" >/dev/null
jq -c '{ok:.result.ok,rev:(.result.value.data.blueprint.revision // null),err:.result.error.code}' "$HERE/C-catalog-get.json"
WS=$WT/tests/homes/r188-w3/trial-workspace
# attempt 1 and attempt 2 (different root session each) — the extra boundary the user asked for
S1="session-$(new_uuid)"; S2="session-$(new_uuid)"
trpc team.create 2 "$(jq -cn --arg s "$S1" --arg w "$WS" '{rootSessionId:$s,blueprintId:"r186.ask.unenforceable",blueprintRevision:1,workspace:$w}')" "$HERE/C-create.json" >/dev/null
trpc team.create 2 "$(jq -cn --arg s "$S2" --arg w "$WS" '{rootSessionId:$s,blueprintId:"r186.ask.unenforceable",blueprintRevision:1,workspace:$w}')" "$HERE/C-create-second.json" >/dev/null
printf 'C-root=%s\nC-root2=%s\n' "$S1" "$S2" > "$HERE/C-root.txt"
jq -c '{ok:.result.ok,path:.result.value.data.path,root:.result.value.data.durable.teamSession.rootSessionId}' "$HERE/C-create.json"
jq -c '{ok:.result.ok,path:.result.value.data.path,root:.result.value.data.durable.teamSession.rootSessionId}' "$HERE/C-create-second.json"
# the activation surface that actually compiles the ask lane
trpc member.create 9 "$(jq -cn --arg s "$S1" '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},payload:{label:"w-ask"},delegationTemplateId:"worker"}')" "$HERE/C-member-create.json" >/dev/null
trpc member.create 9 "$(jq -cn --arg s "$S1" '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},payload:{label:"w-ask-2"},delegationTemplateId:"worker"}')" "$HERE/C-member-create2.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode,causeName:.result.error.details.cause.details.causeName,providerCode:.result.error.details.cause.details.providerCode}' "$HERE/C-member-create2.json"
trpc team.getProjection 9 "$(jq -cn --arg s "$S1" '{teamSessionId:$s}')" "$HERE/C-projection-first-root.json" >/dev/null
trpc team.getProjection 9 "$(jq -cn --arg s "$S2" '{teamSessionId:$s}')" "$HERE/C-projection-second-root.json" >/dev/null
trpc intervention.list 8 "$(jq -cn --arg s "$S1" '{teamSessionId:$s}')" "$HERE/C-interventions-first-root.json" >/dev/null
echo "members(first/second): $(jq -c '.result.value.data.projection.members|length' "$HERE/C-projection-first-root.json") / $(jq -c '.result.value.data.projection.members|length' "$HERE/C-projection-second-root.json")"
test -e /work/report.md && echo "/work/report.md present" || echo "/work/report.md absent"
DOMAIN=$WT/tests/homes/r188-w3/storages/team_domain.json
jq -r '.tables.operations|to_entries[]|.value|fromjson|{operationId,phase,childSessionId,updatedAt,key:.idempotencyKey,label:.intent.payload.label,root:.intent.payload.rootSessionId}' "$DOMAIN" > "$HERE/C-operations-after.json"
jq -c 'select(.phase=="PREPARED")' "$HERE/C-operations-after.json"
