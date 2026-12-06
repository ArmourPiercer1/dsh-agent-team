#!/usr/bin/env bash
# r188-w1 probe transcript (replay record), tag v0.3.0-trial.44, host rc.5, port 13501.
# Not self-contained: needs the host booted by boot-r188-w1-fixed.sh, a fresh token in
# $LOG, and the C/D fixtures already copied into $HOME_DIR/blueprints/.
# A's restart is manual: kill the boot job, verify port 000, reboot, re-login.
set -u
. "$(dirname "$0")/lib.sh"
LOG=${LOG:-$W/.artifacts/r188/logs/boot-w1-3.log}

wait_token "$LOG" || { echo "no token"; exit 1; }
echo "login=$(login)" >&2

# --- A ----------------------------------------------------------------------
A_ROOT="session-$(uuid)"; echo "$A_ROOT" > "$E/A-session-id.txt"
cp "$HOME_DIR/storages/workspace.json" "$E/A00-workspace-before.json"
trpc team.listRoots 3 '{}' "$E/A00b-listroots-before.json"
trpc team.create 2 '{"rootSessionId":"'"$A_ROOT"'","blueprintId":"trial-team","blueprintRevision":4,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/A01-team-create.json"
cp "$HOME_DIR/storages/workspace.json" "$E/A02-workspace-after-create.json"
trpc team.listRoots 3 '{}' "$E/A03-listroots-before-restart.json"
rpc session/page '{"request":{"address":{"kind":"session","sessionId":"'"$A_ROOT"'"}}}' "$E/A04-session-page-before-restart.json"
cp "$HOME_DIR/storages/workspace.json" "$E/A05-workspace-before-restart.json"
# >>> restart host here, then re-source and re-login <<<
# cp workspace -> A06; listRoots -> A07; session/page -> A08

# --- C (fixture C-ask-unenforceable.yaml, id r186.ask.unenforceable rev 1) ---
trpc catalog.list 1 '{}' "$E/C00-catalog-list.json"
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' "$E/C01-catalog-get.json"
C_ROOT="session-$(uuid)"; echo "$C_ROOT" > "$E/C-session-id.txt"
trpc team.create 2 '{"rootSessionId":"'"$C_ROOT"'","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/C02-team-create.json"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$(uuid)"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C03-member-create.json"
trpc team.getProjection 9 '{"teamSessionId":"'"$C_ROOT"'"}' "$E/C05b-projection-after-member-reject.json"
trpc intervention.list 8 '{"teamSessionId":"'"$C_ROOT"'"}' "$E/C06b-interventions.json"
trpc team.listRoots 3 '{}' "$E/C08-listroots.json"
rpc session/list '{"_request":{}}' "$E/C09-session-list.json"
{ ls -la /work/report.md; ls -la "$HOME_DIR/trial-workspace/report.md"; } > "$E/C07-file-absence.txt" 2>&1

# --- D (fixture D-ask-without-control.yaml, id r186.ask.without.control) -----
trpc catalog.get 1 '{"blueprintId":"r186.ask.without.control","blueprintRevision":1}' "$E/D01-catalog-get.json"
trpc catalog.list 1 '{}' "$E/D02-catalog-list.json"
D_ROOT="session-$(uuid)"; echo "$D_ROOT" > "$E/D-session-id.txt"
trpc team.create 2 '{"rootSessionId":"'"$D_ROOT"'","blueprintId":"r186.ask.without.control","blueprintRevision":1,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/D03-team-create.json"

# --- B (on the A root, shipped trial-team rev 4) ----------------------------
trpc member.create 9 '{"teamSessionId":"'"$A_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$(uuid)"'","delegationTemplateId":"worker","payload":{"label":"b-worker"}}' "$E/B00-member-create-worker.json"
trpc member.send 9 '{"teamSessionId":"'"$A_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"recipientInstanceId":"inst-0sqjz7d1vc03","subject":"probe-b","body":"sleep 45","requestToken":"'"$(uuid)"'"}' "$E/B01-member-send.json"
# poll session/state until running:true, then:
MUT="$(uuid)"; echo "$MUT" > "$E/B-mutation-id.txt"
RULES='[{"operationClass":"bash","matcher":{"kind":"exec","intent":{"tool":"bash","command":"echo probe"}},"effect":"allow"}]'
trpc override.mutatePermission 7 '{"teamSessionId":"'"$A_ROOT"'","memberInstanceId":"inst-0sqjz7d1vc03","kind":"grant_instance","mutationId":"'"$MUT"'","reason":"probe","actor":{"kind":"human"},"rules":'"$RULES"'}' "$E/B03-mutate-1.json"
rpc session/state '{"request":{"sessionId":"session-team-child-cc14f0201a85c4a532c954a33939d5f9"}}' "$E/B04-state-at-mutate.json"
trpc intervention.list 8 '{"teamSessionId":"'"$A_ROOT"'"}' "$E/B05-interventions.json"
trpc intervention.act 8 '{"teamSessionId":"'"$A_ROOT"'","interventionId":"int-case-0al4rq111jqd7g0hrrwj70gl","action":"allow","note":"probe"}' "$E/B06-intervention-act.json"
trpc override.mutatePermission 7 '{"teamSessionId":"'"$A_ROOT"'","memberInstanceId":"inst-0sqjz7d1vc03","kind":"grant_instance","mutationId":"'"$MUT"'","reason":"probe","actor":{"kind":"human"},"rules":'"$RULES"'}' "$E/B07-mutate-2.json"
rpc session/state '{"request":{"sessionId":"session-team-child-cc14f0201a85c4a532c954a33939d5f9"}}' "$E/B08-state-at-changed.json"
rpc session/page '{"request":{"address":{"kind":"session","sessionId":"session-team-child-cc14f0201a85c4a532c954a33939d5f9"}}}' "$E/B09-worker-page-after-mutation.json"

# --- E (fresh trial-team rev 4 root; real model) ----------------------------
E_ROOT="session-$(uuid)"; echo "$E_ROOT" > "$E/E-session-id.txt"
trpc team.create 2 '{"rootSessionId":"'"$E_ROOT"'","blueprintId":"trial-team","blueprintRevision":4,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/E00-team-create.json"
rpc session/prompt '{"request":{"requestId":"'"$(uuid)"'","sessionId":"'"$E_ROOT"'","mode":"queue","content":[{"type":"text","text":"Create one worker with team_create_member, then delegate exactly: bash echo hello. Use team_delegate."}],"clientTimeZone":"UTC"}}' "$E/E01-prompt-leader.json"
# poll team.getProjection / team.getLedgerPage until the worker turn ends (~90s), then capture
# E03/E05/E06/E07/E08/E09/E10/E11 as in this directory.
bash "$E/run-g.sh"

# --- teardown ---------------------------------------------------------------
# kill the boot job's process group; confirm portAfter=000 and ss empty; rm -rf "$HOME_DIR/.probe"
