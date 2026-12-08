#!/usr/bin/env bash
# Probe D (regression) — ask lane but envelope lacks request-control → load-time reject.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r188-w3.sh"
BOOTLOG=${BOOTLOG:-$LOGDIR/w3-boot-2.log}
login || exit 1
FIX=/home/armourpiercer/projects/dsh-agent-team/.artifacts/r186/fixtures/D-ask-without-control.yaml
install -m 0644 "$FIX" "$WT/tests/homes/r188-w3/blueprints/D-ask-without-control.yaml"
sha256sum "$FIX" "$WT/tests/homes/r188-w3/blueprints/D-ask-without-control.yaml" > "$HERE/D-fixture-sha256.txt"
trpc catalog.list 1 '{}' "$HERE/D-catalog-list.json" >/dev/null
trpc catalog.get 1 '{"blueprintId":"r186.ask.without.control","revision":1}' "$HERE/D-catalog-get.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,cause:.result.error.details.cause.details.code,path:.result.error.details.cause.details.path}' "$HERE/D-catalog-get.json"
S="session-$(new_uuid)"
trpc team.create 2 "$(jq -cn --arg s "$S" --arg w "$WT/tests/homes/r188-w3/trial-workspace" '{rootSessionId:$s,blueprintId:"r186.ask.without.control",blueprintRevision:1,workspace:$w}')" "$HERE/D-create.json" >/dev/null
printf 'D-root=%s\n' "$S" > "$HERE/D-root.txt"
jq -c '{ok:.result.ok,code:.result.error.code,cause:.result.error.details.cause.details.code}' "$HERE/D-create.json"
