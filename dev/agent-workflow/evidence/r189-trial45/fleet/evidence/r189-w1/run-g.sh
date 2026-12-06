#!/usr/bin/env bash
# G: 6 samples, 10s apart, after E's delegated bash has completed.
set -u
. "$(dirname "$0")/lib.sh"
wait_token "$W/.artifacts/r189/logs/boot-r189-w1.log" last || exit 1
login >/dev/null
ROOT=$(cat "$E/E-session-id.txt")
: > "$E/G-samples.jsonl"
for n in 1 2 3 4 5 6; do
  trpc team.getProjection 9 '{"teamSessionId":"'"$ROOT"'"}' "$E/G-proj-$n.json" >/dev/null
  rpc session/list '{"_request":{}}' "$E/G-sessions-$n.json" >/dev/null
  trpc team.listRoots 3 '{}' "$E/G-roots-$n.json" >/dev/null
  cp "$HOME_DIR/storages/team_domain.json" "$E/G-domain-$n.json"
  python3 - "$n" "$ROOT" <<'PY' >> "$E/G-samples.jsonl"
import json,sys
n,root=sys.argv[1],sys.argv[2]
p=json.load(open(f'G-proj-{n}.json'))['result']['value']['data']['projection']
members=[{'instanceId':m['instanceId'],'label':m.get('label'),'lifecycle':m.get('lifecycle'),'activity':m.get('activity'),'childSessionId':m.get('childSessionId')} for m in p['members']]
sl=json.load(open(f'G-sessions-{n}.json'))['result']
sessions=[]
if sl.get('ok'):
    v=sl.get('value',{})
    arr=v.get('sessions') or v.get('items') or []
    for s in arr:
        sid=s.get('sessionId') or s.get('id')
        sessions.append({'sessionId':sid,'running':s.get('running'),'active':s.get('active'),'status':s.get('status'),'title':s.get('title')})
r=json.load(open(f'G-roots-{n}.json'))['result']['value']['data']['roots']
roots=[x for x in r if x['rootSessionId']==root]
dom=json.load(open(f'G-domain-{n}.json'))
ops=[json.loads(v) for v in dom['tables']['operations'].values() if json.loads(v).get('intent',{}).get('payload',{}).get('rootSessionId')==root]
print(json.dumps({'sample':int(n),'at_ms':__import__('time').time()*1000,'projectionGeneration':p.get('generation'),
 'generatedAt':p.get('generatedAt'),'members':members,'roots':roots,
 'operations':[{'id':o.get('operationId'),'phase':o.get('phase')} for o in ops],
 'sessions':sessions},ensure_ascii=False))
PY
  [ "$n" -lt 6 ] && sleep 10
done
