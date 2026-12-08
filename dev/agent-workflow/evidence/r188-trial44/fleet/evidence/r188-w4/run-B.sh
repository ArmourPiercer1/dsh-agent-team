#!/usr/bin/env bash
# Probe B: is a permission change announced inside the running member's own record?
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$W/.artifacts/r169/r188-w4/host-2.log" || exit 1
ROOT=team-root
INST=$(cat "$EV/B-inst.txt")
CHILD=$(cat "$EV/B-child.txt")
ev() { echo "$EV/$1"; }

running_of() {
  rpc "$JAR" "$(ev B0-session-list-tmp.json)" session/list '{"_request":{}}' >/dev/null
  python3 - "$(ev B0-session-list-tmp.json)" "$CHILD" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
for s in d['result']['value']['items']:
    if s['sessionId']==sys.argv[2]: print(str(s.get('running')).lower())
PY
}

mutate() { # $1 label, $2 mutationId
  local p
  p=$(python3 - "$ROOT" "$INST" "$2" <<'PY'
import json,sys
print(json.dumps({"teamSessionId":sys.argv[1],"memberInstanceId":sys.argv[2],
 "kind":"grant_instance","mutationId":sys.argv[3],"reason":"probe",
 "actor":{"kind":"human"},
 "rules":[{"operationClass":"bash",
           "matcher":{"kind":"exec","intent":{"tool":"bash","command":"echo probe"}},
           "effect":"allow"}]}))
PY
)
  echo "$p" > "$(ev B-mutate-$1-params.json)"
  trpc "$JAR" "$(ev B-mutate-$1.json)" override.mutatePermission 7 "$p" >/dev/null
  python3 - "$(ev B-mutate-$1.json)" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))['result']
print(json.dumps(r.get('value',r.get('error'))))
PY
}

echo "== 1. send long no-tool turn =="
TOK="b-long-$(python3 -c 'import uuid;print(uuid.uuid4())')"
P=$(python3 -c "import json,sys;print(json.dumps({'teamSessionId':sys.argv[1],'caller':{'kind':'human','humanId':sys.argv[1]},'recipientInstanceId':sys.argv[2],'body':'Write a very detailed 800-word essay on the history of the shipping container, in full, in your final answer. Do not call any tools.','subject':'probe-long','requestToken':sys.argv[3]}))" "$ROOT" "$INST" "$TOK")
trpc "$JAR" "$(ev B02-member-send-long.json)" member.send 9 "$P" >/dev/null
echo "sent"

echo "== 2. wait until child running =="
for i in $(seq 1 40); do
  R=$(running_of); echo "  poll$i running=$R"
  [ "$R" = "true" ] && break
  sleep 1
done

echo "== 3. mutation #1 =="
M1="mut-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$M1" > "$EV/B-retry-mutation-id.txt"
R1=$(mutate try1 "$M1"); echo "  $R1"
echo "  running_after_try1=$(running_of)"

echo "== 4. approve the case =="
for i in $(seq 1 15); do
  trpc "$JAR" "$(ev B-intervention-list.json)" intervention.list 8 '{"teamSessionId":"team-root"}' >/dev/null
  IID=$(python3 - "$(ev B-intervention-list.json)" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))['result']['value']['data']['items']
op=[x for x in d if x.get('status')=='open' and x.get('kind')=='approval']
print(op[-1]['interventionId'] if op else '')
PY
)
  [ -n "$IID" ] && break
  sleep 1
done
echo "  intervention=$IID"
[ -z "$IID" ] && exit 1
ACT=$(python3 -c "import json,sys;print(json.dumps({'teamSessionId':'team-root','interventionId':sys.argv[1],'action':'allow','note':'probe allow'}))" "$IID")
trpc "$JAR" "$(ev B-intervention-act.json)" intervention.act 8 "$ACT" >/dev/null
python3 - "$(ev B-intervention-act.json)" <<'PY'
import json,sys
print('  act:',json.dumps(json.load(open(sys.argv[1]))['result'].get('value'))[:400])
PY

echo "== 5. redeliver mutation =="
R2=$(mutate retry "$M1"); echo "  $R2"
echo "  running_at_changed=$(running_of)"
cp "$(ev B0-session-list-tmp.json)" "$(ev B-session-list-at-changed.json)"

echo "== 6. read child page, look for [team-perm-changed =="
for i in $(seq 1 20); do
  rpc "$JAR" "$(ev B-session-list-now.json)" session/list '{"_request":{}}' >/dev/null
  SEQ=$(python3 - "$(ev B-session-list-now.json)" "$CHILD" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
for s in d['result']['value']['items']:
    if s['sessionId']==sys.argv[2]: print(s.get('projections',{}).get('asOfSeq'))
PY
)
  rpc "$JAR" "$(ev B-child-page.json)" session/page "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$CHILD\"},\"throughSeq\":$SEQ}}" >/dev/null
  N=$(grep -c 'team-perm-changed' "$(ev B-child-page.json)" || true)
  echo "  poll$i seq=$SEQ perm-changed-hits=$N"
  [ "$N" != "0" ] && break
  sleep 2
done
python3 - "$(ev B-child-page.json)" <<'PY'
import json,sys
v=json.load(open(sys.argv[1]))['result']['value']
print('records',len(v['records']))
for rec in v['records']:
    e=rec.get('event',rec); s=str(e)
    if 'team-perm-changed' in s or 'agent/inbox/spliced' in s:
        print(e.get('seq'),e.get('type'),s[:700].replace('\n',' '))
PY
