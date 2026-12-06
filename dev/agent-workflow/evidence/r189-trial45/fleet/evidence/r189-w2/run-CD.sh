#!/usr/bin/env bash
# Probes C (permanent member.create refusal + durable ledger wrap-up) and D (ask without control).
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/CD-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }

WS=$(workspace_path)
ensure_up CD1 || { say "ENSURE-UP FAILED"; exit 1; }
say "host up, workspace=$WS"

# ---- fixtures: brief points at .artifacts/r189/fixtures, which does not exist; r189 README says
# ---- fixtures rolled to .artifacts/r188/fixtures. Copy those bytes verbatim and record hashes.
CFIX_SRC="$WT/.artifacts/r188/fixtures/C-ask-unenforceable.yaml"
DFIX_SRC="$WT/.artifacts/r188/fixtures/D-ask-without-control.yaml"
sha256sum "$CFIX_SRC" "$DFIX_SRC" > "$EV/fixtures-sha256.txt"
cp "$CFIX_SRC" "$H/blueprints/C-ask-unenforceable.yaml"
cp "$DFIX_SRC" "$H/blueprints/D-ask-without-control.yaml"
sha256sum "$H/blueprints/C-ask-unenforceable.yaml" "$H/blueprints/D-ask-without-control.yaml" >> "$EV/fixtures-sha256.txt"
say "fixtures copied: $(tr '\n' ' ' < "$EV/fixtures-sha256.txt")"

say "catalog.list $(rpc team catalog.list '{}' C-catalog-list.json 1 | tee -a "$LOG")"
say "C record: $(jget "$EV/C-catalog-list.json" 'JSON.stringify((j.result.value.data.blueprints||[]).find(b=>b.blueprintId==="r186.ask.unenforceable"))')"
say "D record: $(jget "$EV/C-catalog-list.json" 'JSON.stringify((j.result.value.data.blueprints||[]).find(b=>b.blueprintId==="r186.ask.without.control"))')"

# ---- C ----
say "C catalog.get $(rpc team catalog.get '{"blueprintId":"r186.ask.unenforceable"}' C-catalog-get.json 1 | tee -a "$LOG")"
say "C catalog.get ok=$(jget "$EV/C-catalog-get.json" 'j.result.ok')"
CROOT="session-$(uuid)"; echo "$CROOT" > "$EV/C-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"%s"}' "$CROOT" "$WS" > "$EV/C-create-args.json"
say "C team.create $(rpc team team.create "$EV/C-create-args.json" C-create.json 2 | tee -a "$LOG")"
say "C create ok=$(jget "$EV/C-create.json" 'j.result.ok') code=$(jget "$EV/C-create.json" 'j.result.error&&j.result.error.code')"
say "C root=$CROOT"

ops_of_root "$CROOT" > "$EV/C-ledger-before.json"
say "C ledger before: $(cat "$EV/C-ledger-before.json" | tr '\n' ' ')"

TKC=$(uuid); echo "$TKC" > "$EV/C-token.txt"
say "C TK-C=$TKC"
printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"%s","delegationTemplateId":"worker","payload":{"label":"worker-c"}}' "$CROOT" "$TKC" > "$EV/C-member-create-args.json"
say "C member.create $(rpc team member.create "$EV/C-member-create-args.json" C-member-create.json 9 | tee -a "$LOG")"
say "C member.create body: $(cat "$EV/C-member-create.json" | head -c 4000)"
say "C code=$(jget "$EV/C-member-create.json" 'j.result.error&&j.result.error.code') causeCode=$(jget "$EV/C-member-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeCode') causeName=$(jget "$EV/C-member-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeName')"

# ---- item 5: ledger wrap-up, read immediately ----
ops_of_root "$CROOT" > "$EV/C-ledger-after-create.json"
say "C ledger after: $(cat "$EV/C-ledger-after-create.json" | tr '\n' ' ')"

# raw operation bytes, exact row
node -e '
const fs=require("fs");
const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const root=process.argv[2];
const ops=j.tables.operations||{};
const rows=[];
for(const [k,v] of Object.entries(ops)){
  let o; try{o=typeof v==="string"?JSON.parse(v):v}catch(e){continue}
  const p=(o.intent||{}).payload||{};
  if(p.rootSessionId===root) rows.push({key:k,raw:o});
}
fs.writeFileSync(process.argv[3],JSON.stringify(rows,null,2));
console.log("ops rows for root="+rows.length+" phases="+rows.map(r=>r.raw.phase).join(","));
' "$H/storages/team_domain.json" "$CROOT" "$EV/C-operations-raw.json" | tee -a "$LOG"

# member_instances check
node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const root=process.argv[2];
const rows=Object.entries(j.tables.member_instances||{}).map(([k,v])=>typeof v==="string"?JSON.parse(v):v).filter(r=>r.rootSessionId===root);
console.log(JSON.stringify(rows));
' "$H/storages/team_domain.json" "$CROOT" > "$EV/C-member-instances.json"
say "C member_instances: $(cat "$EV/C-member-instances.json")"

# projection / interventions / files / bindings
printf '{"teamSessionId":"%s"}' "$CROOT" > "$EV/C-projection-args.json"
say "C getProjection $(rpc team team.getProjection "$EV/C-projection-args.json" C-after-projection.json 9 | tee -a "$LOG")"
say "C members: $(jget "$EV/C-after-projection.json" 'JSON.stringify((j.result.value&&j.result.value.data&&j.result.value.data.projection.members||[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,lifecycle:m.lifecycle})))')"
printf '{"teamSessionId":"%s"}' "$CROOT" > "$EV/C-intervention-args.json"
say "C intervention.list $(rpc team intervention.list "$EV/C-intervention-args.json" C-after-interventions.json 8 | tee -a "$LOG")"
say "C interventions: $(cat "$EV/C-after-interventions.json" | head -c 800)"

{
  echo "checked at $(stamp)"
  echo "C rootSessionId=$CROOT"
  for p in /work/report.md "$WS/report.md" "$WS/work/report.md"; do
    if [ -e "$p" ]; then echo "EXISTS $p"; else echo "ABSENT $p"; fi
  done
  node -e '
    const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
    const binds=Object.entries(j.tables.session_bindings||{}).map(([k,v])=>typeof v==="string"?JSON.parse(v):v);
    const root=process.argv[2];
    console.log("bindings for root: "+JSON.stringify(binds.filter(b=>b.rootSessionId===root||b.sessionId===root)));
  ' "$H/storages/team_domain.json" "$CROOT"
  echo "orphan-child dirs (session-team-child-*):"
  find "$H/sessions" -maxdepth 2 -name 'session-team-child-*' -type d 2>/dev/null
} > "$EV/C-absence-check.txt"
say "C absence: $(tr '\n' ' ' < "$EV/C-absence-check.txt")"

# ---- item 6: same-token replay ----
BEFORE_ERR=$(grep -c 'TeamServiceInstallError' "$BLOG" 2>/dev/null || true); BEFORE_ERR=${BEFORE_ERR:-0}
BEFORE_OPS=$(jget "$EV/C-ledger-after-create.json" 'length')
say "C replay pre: TeamServiceInstallError lines=$BEFORE_ERR ops=$BEFORE_OPS"
say "C replay same token $(rpc team member.create "$EV/C-member-create-args.json" C-replay.json 9 | tee -a "$LOG")"
say "C replay body: $(cat "$EV/C-replay.json" | head -c 4000)"
AFTER_ERR=$(grep -c 'TeamServiceInstallError' "$BLOG" 2>/dev/null || true); AFTER_ERR=${AFTER_ERR:-0}
ops_of_root "$CROOT" > "$EV/C-ledger-after-replay.json"
AFTER_OPS=$(jget "$EV/C-ledger-after-replay.json" 'length')
say "C replay: code=$(jget "$EV/C-replay.json" 'j.result.error&&j.result.error.code') diagPresent=$(jget "$EV/C-replay.json" '!!(j.result.error&&j.result.error.details&&j.result.error.details.failureDiagnostic)') errLinesBefore=$BEFORE_ERR errLinesAfter=$AFTER_ERR opsBefore=$BEFORE_OPS opsAfter=$AFTER_OPS"
say "C replay diag: $(jget "$EV/C-replay.json" 'j.result.error&&j.result.error.details&&j.result.error.details.failureDiagnostic')"

# ---- item 7: new token ----
TKC2=$(uuid); echo "$TKC2" > "$EV/C-token2.txt"
say "C TK-C2=$TKC2"
printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"%s","delegationTemplateId":"worker","payload":{"label":"worker-c-2"}}' "$CROOT" "$TKC2" > "$EV/C-member-create-2-args.json"
say "C member.create new token $(rpc team member.create "$EV/C-member-create-2-args.json" C-member-create-2.json 9 | tee -a "$LOG")"
say "C new token body: $(cat "$EV/C-member-create-2.json" | head -c 3000)"
ops_of_root "$CROOT" > "$EV/C-ledger-after-newtoken.json"
say "C new token: code=$(jget "$EV/C-member-create-2.json" 'j.result.error&&j.result.error.code') causeCode=$(jget "$EV/C-member-create-2.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeCode') ops=$(jget "$EV/C-ledger-after-newtoken.json" 'length') phases=$(jget "$EV/C-ledger-after-newtoken.json" 'JSON.stringify(j.map(o=>o.phase))')"

# ---- D ----
say "D catalog.get $(rpc team catalog.get '{"blueprintId":"r186.ask.without.control"}' D-catalog-get.json 1 | tee -a "$LOG")"
say "D catalog.get body: $(cat "$EV/D-catalog-get.json" | head -c 3000)"
DROOT="session-$(uuid)"; echo "$DROOT" > "$EV/D-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"r186.ask.without.control","blueprintRevision":1,"workspace":"%s"}' "$DROOT" "$WS" > "$EV/D-create-args.json"
say "D team.create $(rpc team team.create "$EV/D-create-args.json" D-create.json 2 | tee -a "$LOG")"
say "D create body: $(cat "$EV/D-create.json" | head -c 3000)"
say "D create code=$(jget "$EV/D-create.json" 'j.result.error&&j.result.error.code') causeCode=$(jget "$EV/D-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.code')"
{ echo "checked at $(stamp)"; echo "D rootSessionId=$DROOT"; echo -n "domain occurrences: "; grep -c "$DROOT" "$H/storages/team_domain.json" 2>/dev/null || echo 0; } > "$EV/D-absence-check.txt"
say "D absence: $(tr '\n' ' ' < "$EV/D-absence-check.txt")"

# keep a raw domain snapshot for later PREPARED scan
cp "$H/storages/team_domain.json" "$EV/CD-team-domain-after.json"
say "CD done (host left running)"
