#!/usr/bin/env bash
# rpc.sh <api|team> <method> <json-args-file-or-inline> <outfile> [version]
# api  -> POST /api/<m>          payload {"args": <json>}
# team -> POST /team-remote/<m>  payload {"version": N, "params": <json>}
set -uo pipefail
EV="$(cd "$(dirname "$0")" && pwd)"
kind=$1; method=$2; arg=$3; out=$4; version=${5:-1}
base="http://127.0.0.1:3271"
if [ -f "$arg" ]; then args=$(cat "$arg"); else args=$arg; fi
if [ "$kind" = api ]; then
  payload=$(printf '{"args":%s}' "$args")
  path="/api/$method"
else
  payload=$(printf '{"version":%s,"params":%s}' "$version" "$args")
  path="/team-remote/$method"
fi
rpcid="rpc-$(date +%s%N)-$$"
body=$(printf '{"type":"client-request","rpcId":"%s","method":"%s","payload":%s}' "$rpcid" "$method" "$payload")
code=$(curl -sS -m 120 -b "$EV/cookies.txt" -H 'content-type: application/json' --data-binary "$body" "$base$path" -o "$EV/$out" -w '%{http_code}')
echo "http=$code out=$out"
