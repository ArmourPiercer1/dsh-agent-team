#!/usr/bin/env bash
# Probe B (timed): keep worker RUNNING across approval+redelivery, then hunt for
# the M1 in-record notice "[team-perm-changed".
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$EV/host-2.log" || exit 1
JAR="$W/tests/homes/r186-w4/.probe/cookie2.jar"
ROOT=team-root
INST=inst-1rz8l0y0ac9x
CHILD=session-team-child-b6948e68c1c3d1b4926ed4c3b859e5d8
ev() { echo "$EV/$1"; }

running_of() {
  rpc "$JAR" "$(ev B2-session-list-tmp.json)" session/list '{"_request":{}}' >/dev/null
  python3 - "$(ev B2-session-list-tmp.json)" "$CHILD" <<'PY'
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
  echo "$p" > "$(ev B2-mutate-$1-params.json)"
  trpc "$JAR" "$(ev B2-mutate-$1.json)" override.mutatePermission 7 "$p" >/dev/null
  python3 - "$(ev B2-mutate-$1.json)" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))['result']
print(json.dumps(r.get('value',r.get('error'))))
PY
}

echo "== 1. send long turn =="
TOK="r186-b2-$(python3 -c 'import uuid;print(uuid.uuid4())')"
P=$(python3 -c "import json,sys;print(json.dumps({'teamSessionId':sys.argv[1],'caller':{'kind':'human','humanId':sys.argv[1]},'recipientInstanceId':sys.argv[2],'body':'Write a very detailed 800-word essay on the history of the shipping container, in full, in your final answer. Do not call any tools.','subject':'probe-long-2','requestToken':sys.argv[3]}))" "$ROOT" "$INST" "$TOK")
trpc "$JAR" "$(ev B2-member-send.json)" member.send 9 "$P" >/dev/null
echo "sent"

echo "== 2. wait until running =="
for i in $(seq 1 30); do
  R=$(running_of); echo "  poll$i running=$R"
  [ "$R" = "true" ] && break
  sleep 1
done

echo "== 3. mutation #1 (creates the approval case) =="
M1="mut-$(python3 -c 'import uuid;print(uuid.uuid4())')"
R1=$(mutate try1 "$M1"); echo "  $R1"
echo "  running_after_try1=$(running_of)"

echo "== 4. approve the case =="
for i in $(seq 1 10); do
  trpc "$JAR" "$(ev B2-intervention-list.json)" intervention.list 8 '{"teamSessionId":"team-root"}' >/dev/null
  IID=$(python3 - "$(ev B2-intervention-list.json)" <<'PY'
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
ACT=$(python3 -c "import json,sys;print(json.dumps({'teamSessionId':'team-root','interventionId':sys.argv[1],'action':'allow','note':'probe allow'}))" "$IID")
trpc "$JAR" "$(ev B2-intervention-act.json)" intervention.act 8 "$ACT" >/dev/null
python3 - "$(ev B2-intervention-act.json)" <<'PY'
import json,sys
print('  act:',json.dumps(json.load(open(sys.argv[1]))['result'].get('value')))
PY

echo "== 5. redeliver mutation =="
R2=$(mutate retry "$M1"); echo "  $R2"
echo "  running_at_changed=$(running_of)"
cp "$(ev B2-session-list-tmp.json)" "$(ev B2-session-list-at-changed.json)"

echo "== 6. read child events, look for [team-perm-changed =="
for i in $(seq 1 15); do
  rpc "$JAR" "$(ev B2-session-list-now.json)" session/list '{"_request":{}}' >/dev/null
  SEQ=$(python3 - "$(ev B2-session-list-now.json)" "$CHILD" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
for s in d['result']['value']['items']:
    if s['sessionId']==sys.argv[2]: print(s.get('projections',{}).get('asOfSeq'))
PY
)
  rpc "$JAR" "$(ev B2-child-page.json)" session/page "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$CHILD\"},\"throughSeq\":$SEQ}}" >/dev/null
  N=$(grep -c 'team-perm-changed' "$(ev B2-child-page.json)" || true)
  echo "  poll$i seq=$SEQ perm-changed-hits=$N"
  [ "$N" != "0" ] && break
  sleep 2
done
python3 - "$(ev B2-child-page.json)" <<'PY'
import json,sys
v=json.load(open(sys.argv[1]))['result']['value']
print('records',len(v['records']))
for rec in v['records']:
    e=rec.get('event',rec)
    s=str(e)
    if 'team-perm-changed' in s or 'agent/inbox/spliced' in s:
        print(e.get('seq'),e.get('type'),s[:600].replace('\n',' '))
PY
