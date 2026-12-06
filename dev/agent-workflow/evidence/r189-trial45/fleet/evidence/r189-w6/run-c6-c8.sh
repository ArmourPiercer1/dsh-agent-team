#!/usr/bin/env bash
# C6-C8: quota not consumed by the terminal rejection; retryable path still PREPARED-free;
# orphan child-session inventory (known boundary, record only).
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib.sh"
login || exit 1
WS=$HOME_DIR/trial-workspace

# --- C6: second team, same blueprint, another worker must also be REJECTED (not quota) ---
S2="session-$(new_uuid)"
TK3=$(new_uuid)
printf 'S2=%s\nTK-3=%s\n' "$S2" "$TK3" >> "$HERE/C-tokens.txt"
trpc team.create 2 "$(jq -cn --arg s "$S2" --arg w "$WS" \
  '{rootSessionId:$s,blueprintId:"r186.ask.unenforceable",blueprintRevision:1,workspace:$w}')" \
  "$HERE/C6-team-create.json" >/dev/null
ROOT2=$(jq -r '.result.value.data.durable.teamSession.rootSessionId // empty' "$HERE/C6-team-create.json"); [[ -n "$ROOT2" ]] || ROOT2=$S2
trpc member.create 9 "$(jq -cn --arg s "$ROOT2" --arg tk "$TK3" \
  '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-ask-tk3"}}')" \
  "$HERE/C6-member-create.json" >/dev/null
jq -c '{createOk:(input.result.ok),ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode,isQuota:((.result.error.code // "")|test("QUOTA"))}' \
  "$HERE/C6-team-create.json" "$HERE/C6-member-create.json" 2>/dev/null || \
  jq -c '{ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode}' "$HERE/C6-member-create.json"

# --- C7: normal flow on trial-team rev 4; a successfully created worker leaves no PREPARED row ---
S3="session-$(new_uuid)"
trpc team.create 2 "$(jq -cn --arg s "$S3" --arg w "$WS" \
  '{rootSessionId:$s,blueprintId:"trial-team",blueprintRevision:4,workspace:$w}')" \
  "$HERE/C7-team-create.json" >/dev/null
ROOT3=$(jq -r '.result.value.data.durable.teamSession.rootSessionId // empty' "$HERE/C7-team-create.json"); [[ -n "$ROOT3" ]] || ROOT3=$S3
TK4=$(new_uuid)
trpc member.create 9 "$(jq -cn --arg s "$ROOT3" --arg tk "$TK4" \
  '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-normal"}}')" \
  "$HERE/C7-member-create.json" >/dev/null
printf 'S3=%s\nTK-4=%s\n' "$S3" "$TK4" >> "$HERE/C-tokens.txt"
jq -c '{ok:.result.ok,code:.result.error.code,instanceId:(.result.value.data.instance.instanceId // .result.value.data.instanceId),childSessionId:(.result.value.data.instance.childSessionId // .result.value.data.childSessionId)}' "$HERE/C7-member-create.json"
dump_ops > "$HERE/C7-operations.jsonl"
python3 - "$HERE/C7-operations.jsonl" "$ROOT3" <<'PY'
import json,sys
ops=[json.loads(l) for l in open(sys.argv[1])]
mine=[o for o in ops if o.get('intent',{}).get('payload',{}).get('rootSessionId')==sys.argv[2]]
print('ops_for_C7_team=',len(mine))
for o in mine: print(' ',o.get('operationId'),o.get('phase'),o.get('intent',{}).get('payload',{}).get('label'))
print('PREPARED_rows_all=',sum(1 for o in ops if o.get('phase')=='PREPARED'))
PY

# --- C8: orphan child-session inventory ---
SESS=$HOME_DIR/storages/session_projcache/sessions
ls -1 "$SESS" | grep '^session-team-child-' | sed 's/\.json$//' | sort > "$HERE/C8-files.txt"
python3 - "$HOME_DIR/storages/team_domain.json" "$HOME_DIR/storages/workspace.json" "$HERE/C8-bound.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
bound=set()
def walk(x):
    if isinstance(x,dict):
        for k,v in x.items():
            if k in ('childSessionId','sessionId') and isinstance(v,str): bound.add(v)
            walk(v)
    elif isinstance(x,list):
        for v in x: walk(v)
    elif isinstance(x,str):
        try:
            o=json.loads(x)
            if isinstance(o,(dict,list)): walk(o)
        except Exception: pass
walk(d.get('tables',{}))
try:
    w=json.load(open(sys.argv[2])); ws=set(w.get('sessionIds',[]))
except Exception: ws=set()
json.dump({'bound':sorted(bound),'workspaceSessionIds':sorted(ws)},open(sys.argv[3],'w'),indent=1)
print('bound_ids=',len(bound),'workspace_ids=',len(ws))
PY
python3 - "$HERE/C8-files.txt" "$HERE/C8-bound.json" "$SESS" <<'PY'
import json,sys,os
files=[l.strip() for l in open(sys.argv[1]) if l.strip()]
b=json.load(open(sys.argv[2])); bound=set(b['bound']); ws=set(b['workspaceSessionIds'])
orph=[f for f in files if f not in bound]
print('child_files=',len(files),'orphans=',len(orph))
for f in orph:
    p=os.path.join(sys.argv[3],f+'.json')
    size=os.path.getsize(p) if os.path.exists(p) else -1
    try: j=json.load(open(p))
    except Exception: j={}
    seqs=[]
    def seqw(x):
        if isinstance(x,dict):
            if 'seq' in x: seqs.append(x['seq'])
            for v in x.values(): seqw(v)
        elif isinstance(x,list):
            for v in x: seqw(v)
    seqw(j)
    print('ORPHAN',f,'bytes=',size,'seqs=',sorted(set(map(str,seqs)))[:6],'inWorkspace=',f in ws)
PY
