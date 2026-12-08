#!/usr/bin/env bash
# lib.sh — r189-w2 probe helpers (port 3295, DSH 0.2.0-rc.2 host, plugin trial.45)
# No secret is ever written to evidence: host log excerpts are redacted before copy.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY

WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
EV="$WT/.artifacts/r189/fleet/evidence/r189-w2"
H="$WT/tests/homes/r189-w2"
LOGD="$WT/.artifacts/r189/logs"
BLOG="$LOGD/boot-r189-w2.log"
PIDFILE="$LOGD/boot-r189-w2.pid"
BASE=http://127.0.0.1:3295
COOKIES="$H/.probe/cookies.txt"
mkdir -p "$EV" "$LOGD" "$H/.probe"

PORT_FREE=0
HOST_PID=""

stamp() { date -u +%FT%T.%3NZ; }

boot() { # $1 = tag/label
  local tag=$1
  local off
  # The probe host is killed when the invoking bash call ends, so its pidfile can
  # be stale while the port is free. Drop it before the boot guard reads it.
  if ! ss -ltn 2>/dev/null | grep -q ':3295'; then rm -f "$PIDFILE"; fi
  off=$(wc -l < "$BLOG" 2>/dev/null || echo 0)
  setsid nohup bash "$WT/.artifacts/r189/boot-r189-w2.sh" </dev/null >/dev/null 2>&1 &
  HOST_PID=$!
  disown 2>/dev/null || true
  local i token=""
  for i in $(seq 1 90); do
    if ss -ltn 2>/dev/null | grep -q ':3295'; then
      token=$(tail -n +$((off+1)) "$BLOG" 2>/dev/null | grep -o 'token=[A-Za-z0-9._-]*' | head -1 | cut -d= -f2)
      [ -n "$token" ] && break
    fi
    sleep 1
  done
  if [ -z "${token:-}" ]; then
    echo "BOOT-FAIL no token (tag=$tag)"; tail -20 "$BLOG" | sed -E 's/token=[A-Za-z0-9._-]+/token=REDACTED/g'; return 1
  fi
  rm -f "$COOKIES"
  local code
  code=$(curl -sS -L -m 20 -c "$COOKIES" -o /dev/null -w '%{http_code}' "$BASE/?token=$token")
  tail -n +$((off+1)) "$BLOG" | sed -E 's/token=[A-Za-z0-9._-]+/token=REDACTED/g' > "$EV/host-$tag.log"
  echo "boot tag=$tag listen_pidfile=$(cat "$PIDFILE" 2>/dev/null) login_http=$code at=$(stamp)"
  [ "$code" = "200" ]
}

ensure_up() { # boot only if port is down; refresh cookie either way by reading last token
  local i token
  if ! ss -ltn 2>/dev/null | grep -q ':3295'; then
    boot "$1"
    return $?
  fi
  token=$(grep -o 'token=[A-Za-z0-9._-]*' "$BLOG" | tail -1 | cut -d= -f2)
  if [ -z "${token:-}" ]; then echo "ENSURE-UP: port up but no token in log"; return 1; fi
  rm -f "$COOKIES"
  local code
  code=$(curl -sS -L -m 20 -c "$COOKIES" -o /dev/null -w '%{http_code}' "$BASE/?token=$token")
  echo "ensure_up login_http=$code at=$(stamp)"
  [ "$code" = "200" ]
}

stop() {
  local pid=""
  [ -s "$PIDFILE" ] && pid=$(cat "$PIDFILE")
  if [ -z "${pid:-}" ]; then pid=$(ss -ltnp 2>/dev/null | awk '$4 ~ /:3295$/' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2); fi
  if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
    local i
    for i in $(seq 1 40); do
      ss -ltn 2>/dev/null | grep -q ':3295' || break
      sleep 0.5
    done
    kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null
  fi
  sleep 1
  rm -f "$PIDFILE"
  echo "stop at=$(stamp) listen=$(ss -ltn 2>/dev/null | grep ':3295' || echo EMPTY)"
}

# rpc <api|team> <method> <args-file-or-inline-json> <outfile> [version]
rpc() {
  local kind=$1 method=$2 arg=$3 out=$4 version=${5:-1}
  local args payload path
  [ -f "$arg" ] && args=$(cat "$arg") || args=$arg
  if [ "$kind" = api ]; then
    payload=$(printf '{"args":%s}' "$args"); path="/api/$method"
  else
    payload=$(printf '{"version":%s,"params":%s}' "$version" "$args"); path="/team-remote/$method"
  fi
  local rpcid="rpc-$(date +%s%N)-$$"
  local body
  body=$(printf '{"type":"client-request","rpcId":"%s","method":"%s","payload":%s}' "$rpcid" "$method" "$payload")
  local code
  code=$(curl -sS -m 300 -b "$COOKIES" -H 'content-type: application/json' \
    --data-binary "$body" "$BASE$path" -o "$EV/$out" -w '%{http_code}')
  echo "http=$code out=$out"
}

# node expression over a JSON file: jget <file> <js-expr-on-j> ; prints value or ERR
jget() {
  node -e '
    const fs=require("fs");
    try{const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
      const v=(function(j){ return eval(process.argv[2]); })(j);
      console.log(typeof v==="string"?v:JSON.stringify(v));
    }catch(e){console.log("ERR:"+e.message)}' "$1" "$2"
}

uuid() { node -e 'console.log(crypto.randomUUID())'; }

workspace_path() { jget "$H/storages/workspace.json" 'j.tables.workspaces[j.global.workspaceIds[0]].path'; }
workspace_id()   { jget "$H/storages/workspace.json" 'j.global.workspaceIds[0]'; }

# operations summary: phase / intent / diagnostic for rows of one root
ops_of_root() { # $1 root -> prints JSON array
  node -e '
    const fs=require("fs");
    const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
    const root=process.argv[2];
    const ops=j.tables.operations||{};
    const out=[];
    for(const [k,v] of Object.entries(ops)){
      let o; try{o=typeof v==="string"?JSON.parse(v):v}catch(e){continue}
      const intent=o.intent||{};
      const payload=intent.payload||{};
      if(payload.rootSessionId===root||JSON.stringify(intent).includes(root)){
        out.push({key:k,id:o.id||k,phase:o.phase,generation:o.generation,childSessionId:o.childSessionId??null,
          operationType:intent.operationType||intent.type||null,payload,
          failureDiagnostic:o.failureDiagnostic??null,updatedAt:o.updatedAt});
      }
    }
    console.log(JSON.stringify(out,null,1));
  ' "$H/storages/team_domain.json" "$1"
}
