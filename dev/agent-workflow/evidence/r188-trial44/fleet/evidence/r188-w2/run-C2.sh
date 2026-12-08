#!/usr/bin/env bash
# Probe C part 2 — instantiate the worker of the C team and capture the refusal.
set -uo pipefail
cd "$(dirname "$0")"; . ./lib.sh
LOG="$EV/C2-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }
CROOT=$(cat C-root.txt)
boot 4 || { say "BOOT FAILED"; exit 1; }
say "boot4 ok C root=$CROOT"
printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"%s"},"requestToken":"probe-c-member-1","delegationTemplateId":"worker","payload":{"label":"worker-c"}}' "$CROOT" "$CROOT" > C-member-create-args.json
say "C member.create $(rpc team member.create C-member-create-args.json C-member-create.json 9 | tee -a "$LOG")"
say "C member.create body: $(cat C-member-create.json)"
printf '{"teamSessionId":"%s"}' "$CROOT" > C-projection-args.json
say "C projection $(rpc team team.getProjection C-projection-args.json C-after-projection.json 9 | tee -a "$LOG")"
say "C members: $(jget C-after-projection.json 'JSON.stringify((j.result.value&&j.result.value.data&&j.result.value.data.projection.members||[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,lifecycle:m.lifecycle})))')"
printf '{"teamSessionId":"%s"}' "$CROOT" > C-intervention2-args.json
say "C interventions $(rpc team intervention.list C-intervention2-args.json C-after-interventions.json 8 | tee -a "$LOG")"
say "C interventions body: $(cat C-after-interventions.json)"
{ echo "checked at $(stamp)"; echo "C rootSessionId=$CROOT";
  for p in /work/report.md "$(workspace_path)/report.md" "$(workspace_path)/work/report.md"; do [ -e "$p" ] && echo "EXISTS $p" || echo "ABSENT $p"; done; } > C2-absence-check.txt
say "C2 absence: $(tr '\n' ' ' < C2-absence-check.txt)"
stop
CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 3 "$BASE/" 2>/dev/null); CODE=${CODE:-000}
SS=$(ss -ltnp 2>/dev/null | grep ':3291' || echo EMPTY)
printf 'portAfter=%s\nss=%s\ntime=%s\n' "$CODE" "$SS" "$(stamp)" > C2-port-after.txt
say "C2 done portAfter=$CODE ss=$SS"
