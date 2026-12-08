#!/usr/bin/env bash
# r189-w1 probe transcript (replay record), tag v0.3.0-trial.45, host rc.5, port 13505.
# Not self-contained: needs the host booted by .artifacts/r189/boot-r189-w1.sh, a fresh token
# in the boot log, and the C/D fixtures copied into $HOME_DIR/blueprints/.
# A's restart is manual: kill the host job, verify port 000, reboot, re-login (new token).
# B/C/D/E/G below are in the order actually run. All output goes to this directory.
set -u
. "$(dirname "$0")/lib.sh"
LOG=${LOG:-$W/.artifacts/r189/logs/boot-r189-w1.log}

wait_token "$LOG" last || { echo "no token"; exit 1; }
echo "login=$(login)" >&2
WS="$HOME_DIR/trial-workspace"

# --- A (pre-restart) --------------------------------------------------------
A_ROOT="session-$(uuid)"; echo "$A_ROOT" > "$E/A-session-id.txt"
cp "$HOME_DIR/storages/workspace.json" "$E/A00-workspace-before.json"
trpc team.listRoots 3 '{}' "$E/A00b-listroots-before.json" >/dev/null
trpc team.create 2 '{"rootSessionId":"'"$A_ROOT"'","blueprintId":"trial-team","blueprintRevision":4,"workspace":"'"$WS"'"}' "$E/A01-team-create.json" >/dev/null
cp "$HOME_DIR/storages/workspace.json" "$E/A02-workspace-after-create.json"
trpc team.listRoots 3 '{}' "$E/A03-listroots-before-restart.json" >/dev/null
rpc session/page '{"request":{"address":{"kind":"session","sessionId":"'"$A_ROOT"'"}}}' "$E/A04-session-page-before-restart.json" >/dev/null
cp "$HOME_DIR/storages/workspace.json" "$E/A05-workspace-before-restart.json"
# >>> restart the host here (new boot, new token); re-source, re-login <<<
# cp workspace -> A06; listRoots -> A07; session/page -> A08

# --- C (fixture C-ask-unenforceable.yaml, id r186.ask.unenforceable rev 1) ---
trpc catalog.list 1 '{}' "$E/C00-catalog-list.json" >/dev/null
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' "$E/C01-catalog-get.json" >/dev/null
C_ROOT="session-$(uuid)"; echo "$C_ROOT" > "$E/C-session-id.txt"
TK_C="$(uuid)"; echo "$TK_C" > "$E/C-token.txt"
trpc team.create 2 '{"rootSessionId":"'"$C_ROOT"'","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"'"$WS"'"}' "$E/C02-team-create.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C00b-domain-before-member.json"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK_C"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C03-member-create.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C04-domain-immediately-after.json"
trpc team.getProjection 9 '{"teamSessionId":"'"$C_ROOT"'"}' "$E/C05-projection-after-reject.json" >/dev/null
trpc intervention.list 8 '{"teamSessionId":"'"$C_ROOT"'"}' "$E/C06-interventions.json" >/dev/null
{ ls -la /work/report.md; ls -la "$WS/report.md"; } > "$E/C07-file-absence.txt" 2>&1
rpc session/list '{"_request":{}}' "$E/C09-session-list.json" >/dev/null
# same-token replay (C11) and new-token retry (C13), each followed by a domain snapshot
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK_C"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C11-replay-same-token.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C12-domain-after-replay.json"
TK_C2="$(uuid)"; echo "$TK_C2" > "$E/C-token2.txt"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK_C2"'","delegationTemplateId":"worker","payload":{"label":"c-worker-2"}}' "$E/C13-new-token.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C14-domain-after-new-token.json"

# --- D (fixture D-ask-without-control.yaml, id r186.ask.without.control) ----
trpc catalog.get 1 '{"blueprintId":"r186.ask.without.control","blueprintRevision":1}' "$E/D01-catalog-get.json" >/dev/null
trpc catalog.list 1 '{}' "$E/D02-catalog-list.json" >/dev/null
D_ROOT="session-$(uuid)"; echo "$D_ROOT" > "$E/D-session-id.txt"
trpc team.create 2 '{"rootSessionId":"'"$D_ROOT"'","blueprintId":"r186.ask.without.control","blueprintRevision":1,"workspace":"'"$WS"'"}' "$E/D03-team-create.json" >/dev/null

# --- B (on the A root, shipped trial-team rev 4) ----------------------------
A_ROOT=$(cat "$E/A-session-id.txt")
trpc member.create 9 '{"teamSessionId":"'"$A_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$(uuid)"'","delegationTemplateId":"worker","payload":{"label":"b-worker"}}' "$E/B00-member-create-worker.json" >/dev/null
# extract inst + child from B00, then:
trpc member.send 9 '{"teamSessionId":"'"$A_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"recipientInstanceId":"inst-1vz38ol1hcmx","subject":"probe-b","body":"sleep 45","requestToken":"'"$(uuid)"'"}' "$E/B01-member-send.json" >/dev/null
rpc session/state '{"request":{"sessionId":"session-team-child-16ef7d477f88a92b4bfa63bc48656fb9"}}' "$E/B02-state-running.json" >/dev/null
MUT="$(uuid)"; echo "$MUT" > "$E/B-mutation-id.txt"
RULES='[{"operationClass":"bash","matcher":{"kind":"exec","intent":{"tool":"bash","command":"echo probe"}},"effect":"allow"}]'
trpc override.mutatePermission 7 '{"teamSessionId":"'"$A_ROOT"'","memberInstanceId":"inst-1vz38ol1hcmx","kind":"grant_instance","mutationId":"'"$MUT"'","reason":"probe","actor":{"kind":"human"},"rules":'"$RULES"'}' "$E/B03-mutate-1.json" >/dev/null
rpc session/state '{"request":{"sessionId":"session-team-child-16ef7d477f88a92b4bfa63bc48656fb9"}}' "$E/B04-state-at-mutate.json" >/dev/null
trpc intervention.list 8 '{"teamSessionId":"'"$A_ROOT"'"}' "$E/B05-interventions.json" >/dev/null
# IID from B05; act allow, then resend the SAME mutation:
trpc intervention.act 8 '{"teamSessionId":"'"$A_ROOT"'","interventionId":"int-case-0sxl0qi0dts94v0jso3ro09r","action":"allow","note":"probe"}' "$E/B06-intervention-act.json" >/dev/null
trpc override.mutatePermission 7 '{"teamSessionId":"'"$A_ROOT"'","memberInstanceId":"inst-1vz38ol1hcmx","kind":"grant_instance","mutationId":"'"$MUT"'","reason":"probe","actor":{"kind":"human"},"rules":'"$RULES"'}' "$E/B07-mutate-2.json" >/dev/null
rpc session/state '{"request":{"sessionId":"session-team-child-16ef7d477f88a92b4bfa63bc48656fb9"}}' "$E/B08-state-at-changed.json" >/dev/null
rpc session/page '{"request":{"address":{"kind":"session","sessionId":"session-team-child-16ef7d477f88a92b4bfa63bc48656fb9"}}}' "$E/B09-worker-page-after-mutation.json" >/dev/null

# --- E (fresh trial-team rev 4 root; real model) ----------------------------
E_ROOT="session-$(uuid)"; echo "$E_ROOT" > "$E/E-session-id.txt"
trpc team.create 2 '{"rootSessionId":"'"$E_ROOT"'","blueprintId":"trial-team","blueprintRevision":4,"workspace":"'"$WS"'"}' "$E/E00-team-create.json" >/dev/null
rpc session/prompt '{"request":{"requestId":"'"$(uuid)"'","sessionId":"'"$E_ROOT"'","mode":"queue","content":[{"type":"text","text":"Create one worker with team_create_member, then delegate exactly: bash echo hello. Use team_delegate."}],"clientTimeZone":"UTC"}}' "$E/E01-prompt-leader.json" >/dev/null
# poll team.getLedgerPage / team.getProjection until worker turn ends (~90s), then capture:
# E03/E05/E06/E07/E08/E09, then E10/E11/E11b as in this directory.
rpc agentPresets/list '{}' "$E/E10-presets-list.json" >/dev/null
rpc agentPresets/read '{"agentPreset":"team-standard"}' "$E/E11-preset-team-standard.json" >/dev/null
rpc agentPresets/read '{"agentPreset":"team-cordis"}' "$E/E11-preset-team-cordis.json" >/dev/null

# --- G ----------------------------------------------------------------------
bash "$E/run-g.sh"

# --- teardown ---------------------------------------------------------------
# host job stopped; port confirmed 000; shipped teardown script run -> port-after.txt
