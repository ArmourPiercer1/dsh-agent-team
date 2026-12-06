#!/usr/bin/env bash
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
source "$(dirname "$0")/lib.sh"
TS=team-root; INST=inst-0rw2bzi15up9; CHILD=session-team-child-eac7eb4cc77e6b34487af13957e076bd
TOK="req-$(cat /proc/sys/kernel/random/uuid)"
PROMPT="Do not call any tools. Write an exhaustive 4000-word analysis in 20 numbered sections about distributed coordination. Be very thorough and do not stop early."
jq_get() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1" 2>/dev/null; }
echo "=== followup ==="
curl -sS -b "$JAR" -X POST "$BASEURL/team-remote/member.followup" -H 'content-type: application/json' \
 -d "{\"type\":\"client-request\",\"rpcId\":\"r1\",\"method\":\"member.followup\",\"payload\":{\"version\":9,\"params\":{\"teamSessionId\":\"$TS\",\"targetInstanceId\":\"$INST\",\"requestToken\":\"$TOK\",\"caller\":{\"kind\":\"human\",\"humanId\":\"team-root\"},\"payload\":{\"prompt\":\"$PROMPT\"}}}}" \
 -o /tmp/b-followup2.json; cat /tmp/b-followup2.json | head -c 400; echo
echo "=== wait running ==="
for i in $(seq 1 12); do
  ST=$(curl -sS -b "$JAR" -X POST "$BASEURL/api/session/state" -H 'content-type: application/json' \
    -d "{\"type\":\"client-request\",\"rpcId\":\"s$i\",\"method\":\"session/state\",\"payload\":{\"args\":{\"request\":{\"sessionId\":\"$CHILD\"}}}}")
  RUN=$(echo "$ST" | grep -o '"running":[a-z]*')
  echo "poll $i $RUN"
  [ "$RUN" = '"running":true' ] && break
  sleep 1
done
MUT="mut-$(cat /proc/sys/kernel/random/uuid)"
BODY="{\"type\":\"client-request\",\"rpcId\":\"r2\",\"method\":\"override.mutatePermission\",\"payload\":{\"version\":7,\"params\":{\"teamSessionId\":\"$TS\",\"memberInstanceId\":\"$INST\",\"kind\":\"grant_instance\",\"mutationId\":\"$MUT\",\"reason\":\"probe2\",\"actor\":{\"kind\":\"human\"},\"rules\":[{\"operationClass\":\"bash\",\"matcher\":{\"kind\":\"exec\",\"intent\":{\"tool\":\"bash\",\"command\":\"echo probe2\"}},\"effect\":\"allow\"}]}}}"
echo "=== mutate1 ==="
M1=$(curl -sS -b "$JAR" -X POST "$BASEURL/team-remote/override.mutatePermission" -H 'content-type: application/json' -d "$BODY")
echo "$M1" | head -c 400; echo
echo "=== intervention.list+act ==="
IL=$(curl -sS -b "$JAR" -X POST "$BASEURL/team-remote/intervention.list" -H 'content-type: application/json' \
  -d "{\"type\":\"client-request\",\"rpcId\":\"r3\",\"method\":\"intervention.list\",\"payload\":{\"version\":8,\"params\":{\"teamSessionId\":\"$TS\"}}}")
echo "$IL" | head -c 500; echo
IV=$(echo "$IL" | python3 -c "import sys,json; d=json.load(sys.stdin); items=d['result']['value']['data']['items']; o=[i for i in items if i['status']=='open']; print(o[0]['interventionId'] if o else '')")
echo "IV=$IV"
if [ -n "$IV" ]; then
  curl -sS -b "$JAR" -X POST "$BASEURL/team-remote/intervention.act" -H 'content-type: application/json' \
   -d "{\"type\":\"client-request\",\"rpcId\":\"r4\",\"method\":\"intervention.act\",\"payload\":{\"version\":8,\"params\":{\"teamSessionId\":\"$TS\",\"interventionId\":\"$IV\",\"action\":\"allow\",\"note\":\"probe allow\"}}}" \
   -o /tmp/b-act2.json; cat /tmp/b-act2.json; echo
fi
echo "=== resend ==="
M2=$(curl -sS -b "$JAR" -X POST "$BASEURL/team-remote/override.mutatePermission" -H 'content-type: application/json' -d "$BODY")
echo "$M2" | head -c 400; echo
echo "=== state at changed ==="
curl -sS -b "$JAR" -X POST "$BASEURL/api/session/state" -H 'content-type: application/json' \
 -d "{\"type\":\"client-request\",\"rpcId\":\"r5\",\"method\":\"session/state\",\"payload\":{\"args\":{\"request\":{\"sessionId\":\"$CHILD\"}}}}"
echo
