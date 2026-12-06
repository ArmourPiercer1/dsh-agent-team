#!/usr/bin/env bash
# Probe D (regression) — ask lane but envelope lacks request-control => load-time reject.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
login || exit 1
FIX=$WT/.artifacts/r188/fixtures/D-ask-without-control.yaml
install -m 0644 "$FIX" "$HOME_DIR/blueprints/D-ask-without-control.yaml"
sha256sum "$FIX" "$HOME_DIR/blueprints/D-ask-without-control.yaml" > "$HERE/D-fixture-sha256.txt"
trpc catalog.list 1 '{}' "$HERE/D-catalog-list.json" >/dev/null
jq -c '[.result.value.data.blueprints[].blueprintId]' "$HERE/D-catalog-list.json"
trpc catalog.get 1 '{"blueprintId":"r186.ask.without.control","blueprintRevision":1}' "$HERE/D-catalog-get.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,cause:.result.error.details.cause.details.code,path:.result.error.details.cause.details.path,msg:.result.error.message}' "$HERE/D-catalog-get.json"
S="session-$(new_uuid)"
echo "D-root=$S" > "$HERE/D-root.txt"
trpc team.create 2 "$(jq -cn --arg s "$S" --arg w "$HOME_DIR/trial-workspace" '{rootSessionId:$s,blueprintId:"r186.ask.without.control",blueprintRevision:1,workspace:$w}')" "$HERE/D-create.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,cause:.result.error.details.cause.details.code,msg:.result.error.message}' "$HERE/D-create.json"
