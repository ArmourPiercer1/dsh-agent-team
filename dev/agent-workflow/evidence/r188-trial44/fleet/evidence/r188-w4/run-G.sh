#!/usr/bin/env bash
# Probe G: 6 samples x 10s after E's bash task completed; does the badge data source go stale?
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$W/.artifacts/r169/r188-w4/host-2.log" || exit 1
RS=$(cat "$EV/E-rootid.txt")
: > "$EV/G-samples.jsonl"
for i in $(seq 1 6); do
  TS=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  trpc "$JAR" "$EV/G0-projection-$i.json" team.getProjection 9 "{\"teamSessionId\":\"$RS\"}" >/dev/null
  rpc "$JAR" "$EV/G0-session-list-$i.json" session/list '{"_request":{}}' >/dev/null
  trpc "$JAR" "$EV/G0-listroots-$i.json" team.listRoots 3 '{}' >/dev/null
  python3 - "$EV" "$i" "$TS" "$RS" >> "$EV/G-samples.jsonl" <<'PY'
import json,sys
E,i,ts,RS=sys.argv[1],sys.argv[2],sys.argv[3],sys.argv[4]
p=json.load(open(f'{E}/G0-projection-{i}.json'))['result']['value']['data']['projection']
members=[{ 'instanceId':m.get('instanceId'),'label':m.get('label'),'lifecycle':m.get('lifecycle'),
           'liveActivity':m.get('liveActivity'),'childSessionId':m.get('childSessionId')} for m in p['members']]
sl=json.load(open(f'{E}/G0-session-list-{i}.json'))['result']['value']['items']
sess=[{'sessionId':s.get('sessionId'),'running':s.get('running'),'asOfSeq':s.get('projections',{}).get('asOfSeq')} for s in sl]
roots=json.load(open(f'{E}/G0-listroots-{i}.json'))['result']['value']['data']['roots']
root=[r for r in roots if r.get('teamSessionId')==RS]
print(json.dumps({'sample':int(i),'at':ts,'members':members,'sessions':sess,'root':root},ensure_ascii=False))
PY
  echo "sample $i done $TS"
  [ "$i" -lt 6 ] && sleep 10
done
echo "== G done"
