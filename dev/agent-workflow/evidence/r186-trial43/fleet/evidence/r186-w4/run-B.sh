#!/usr/bin/env bash
# Probe B: M1 — is a permission change announced inside the running member's own record?
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$EV/host-2.log" || exit 1
JAR="$W/tests/homes/r186-w4/.probe/cookie2.jar"
ROOT=${1:-team-root}
INST=${2:?instanceId required}
CHILD=${3:?childSessionId required}
mutation() { # $1 = label suffix
  local mid="mut-$(python3 -c 'import uuid;print(uuid.uuid4())')"
  local params
  params=$(python3 - "$ROOT" "$INST" "$mid" <<'PY'
import json,sys
print(json.dumps({"teamSessionId":sys.argv[1],"memberInstanceId":sys.argv[2],
 "kind":"grant_instance","mutationId":sys.argv[3],"reason":"probe",
 "actor":{"kind":"human"},
 "rules":[{"operationClass":"bash",
           "matcher":{"kind":"exec","intent":{"tool":"bash","command":"echo probe"}},
           "effect":"allow"}]}))
PY
)
  trpc "$JAR" "$EV/B-mutate-$1.json" override.mutatePermission 7 "$params"
  python3 - "$EV/B-mutate-$1.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))['result']
print('ok=',r['ok'])
print(json.dumps(r.get('value',r.get('error')),indent=1)[:1200])
PY
}
echo "== send long turn =="
TOK="r186-b-long-$(python3 -c 'import uuid;print(uuid.uuid4())')"
P=$(python3 -c "import json,sys;print(json.dumps({'teamSessionId':sys.argv[1],'caller':{'kind':'human','humanId':sys.argv[1]},'recipientInstanceId':sys.argv[2],'body':'Write a detailed 300-word essay about the history of the shipping container. Do not call any tools. Produce the full essay in your final answer.','subject':'probe-long','requestToken':sys.argv[3]}))" "$ROOT" "$INST" "$TOK")
trpc "$JAR" "$EV/B-member-send-long.json" member.send 9 "$P" >/dev/null
echo "sent"
RAN=0
for i in $(seq 1 20); do
  rpc "$JAR" "$EV/B-running-poll.json" session/list '{"_request":{}}' >/dev/null
  R=$(python3 - "$EV/B-running-poll.json" "$CHILD" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
for s in d['result']['value']['items']:
    if s['sessionId']==sys.argv[2]: print(s.get('running'))
PY
)
  echo "poll $i child running=$R"
  if [ "$R" = "True" ]; then RAN=1; cp "$EV/B-running-poll.json" "$EV/B-running-at-mutation.json"; break; fi
  sleep 1
done
echo "ran_at_mutation=$RAN"
echo "== first mutation =="
mutation try1
R1=$(python3 - "$EV/B-mutate-try1.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))['result']
print(json.dumps(r.get('value',{})) if r['ok'] else 'ERR')
PY
)
echo "try1_result=$R1"
