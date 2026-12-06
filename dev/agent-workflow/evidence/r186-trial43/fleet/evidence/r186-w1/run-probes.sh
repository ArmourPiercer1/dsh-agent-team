#!/usr/bin/env bash
# r186-w1 probe transcript (replay record).
# This is the command sequence that produced the files in this directory, replayed
# against a live world. It is NOT self-contained: it needs
#   - the host booted on 127.0.0.1:13301 by .artifacts/r169/boot-r186-w1.sh
#   - the two blueprints copied into $HOME_DIR/blueprints/ (see below)
#   - a fresh token in $LOG (the host log)
# Nothing here starts or stops the host; teardown is described at the bottom.
set -u
. "$(dirname "$0")/lib.sh"        # sets W, E, HOME_DIR, PORT, BASE, CJ + rpc/trpc/jqget/login/wait_token
LOG=${LOG:-$E/host-1.log}
A_ROOT=$(cat "$E/A-session-id.txt")
C_ROOT=$(cat "$E/C-session-id.txt")
D_ROOT=$(cat "$E/D-session-id.txt")
MUT=$(cat "$E/B-mutation-id.txt")

# --- fixture load (C/D) -------------------------------------------------------
# cp $W/.artifacts/r186/fixtures/C-ask-unenforceable.yaml   "$HOME_DIR/blueprints/"
# cp $W/.artifacts/r186/fixtures/D-ask-without-control.yaml "$HOME_DIR/blueprints/"

wait_token "$LOG" || { echo "no token in $LOG"; exit 1; }
echo "login=$(login)" >&2

# --- A: ownership + visibility across restart --------------------------------
rpc  team/listRoots    '{"_request":{}}'                                   "$E/A03-listroots-before-restart.json"
# session id minted client-side, written to A-session-id.txt
trpc team.create       2 '{"rootSessionId":"'"$A_ROOT"'","blueprintId":"trial-team","blueprintRevision":4,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/A01-team-create.json"
cp "$HOME_DIR/storages/workspace.json" "$E/A02-workspace-after-create.json"
rpc  team/listRoots    '{"_request":{}}'                                   "$E/A03-listroots-before-restart.json"
rpc  session/events    '{"request":{"address":{"kind":"session","sessionId":"'"$A_ROOT"'"}}}' "$E/A04-session-events-before-restart.json"
cp "$HOME_DIR/storages/workspace.json" "$E/A05-workspace-before-restart.json"
# --- restart the host here (kill job, re-boot, re-login) ---
cp "$HOME_DIR/storages/workspace.json" "$E/A06-workspace-after-restart.json"
rpc  team/listRoots    '{"_request":{}}'                                   "$E/A07-listroots-after-restart.json"
rpc  session/events    '{"request":{"address":{"kind":"session","sessionId":"'"$A_ROOT"'"}}}' "$E/A08-session-events-after-restart.json"

# --- B: running member sees the human approval ------------------------------
trpc member.send       9 '{"teamSessionId":"'"$A_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"recipientInstanceId":"inst-0l9fxy51sri6","subject":"probe-b","body":"sleep 45","requestToken":"'"$(cat /proc/sys/kernel/random/uuid)"'"}' "$E/B01-member-send.json"
rpc  session/state     '{"request":{"sessionId":"'"$A_ROOT"'"}}'           "$E/B02-state-1.json"
trpc override.mutatePermission 7 '{"teamSessionId":"'"$A_ROOT"'","memberInstanceId":"inst-0l9fxy51sri6","kind":"grant_instance","mutationId":"'"$MUT"'","reason":"probe","actor":{"kind":"human"},"rules":[{"operationClass":"bash","matcher":{"kind":"exec","intent":{"tool":"bash","command":"ls"}},"effect":"allow"}]}' "$E/B03-mutate-1.json"
rpc  session/state     '{"request":{"sessionId":"'"$A_ROOT"'"}}'           "$E/B04-state-at-mutate.json"
trpc intervention.list 8 '{"teamSessionId":"'"$A_ROOT"'"}'                 "$E/B05-interventions.json"
trpc intervention.act  8 '{"teamSessionId":"'"$A_ROOT"'","interventionId":"int-case-18bkvpx1tr9y5w16utgkz0na","action":"allow","note":"probe"}' "$E/B06-intervention-act.json"
trpc override.mutatePermission 7 '{"teamSessionId":"'"$A_ROOT"'","memberInstanceId":"inst-0l9fxy51sri6","kind":"grant_instance","mutationId":"'"$MUT"'","reason":"probe","actor":{"kind":"human"},"rules":[{"operationClass":"bash","matcher":{"kind":"exec","intent":{"tool":"bash","command":"ls"}},"effect":"allow"}]}' "$E/B07-mutate-2.json"
rpc  session/state     '{"request":{"sessionId":"'"$A_ROOT"'"}}'           "$E/B08-state-at-changed.json"
rpc  session/events    '{"request":{"address":{"kind":"session","sessionId":"session-team-child-46331a411778318cd6863a277499529d"}}}' "$E/B09-worker-events-after-mutation.json"
rpc  session/state     '{"request":{"sessionId":"'"$A_ROOT"'"}}'           "$E/B11-state-later.json"

# --- C: ask that the ceiling already grants ---------------------------------
trpc catalog.get       1 '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' "$E/C01-catalog-get.json"
trpc team.create       2 '{"rootSessionId":"'"$C_ROOT"'","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/C02-team-create.json"
trpc member.create     9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$(cat /proc/sys/kernel/random/uuid)"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C03-member-create.json"
trpc team.getProjection 9 '{"teamSessionId":"'"$C_ROOT"'"}'                "$E/C05-projection-after-reject.json"
trpc intervention.list 8 '{"teamSessionId":"'"$C_ROOT"'"}'                 "$E/C06-interventions.json"
ls -la /work/report.md "$HOME_DIR/trial-workspace/report.md" > "$E/C07-file-absence.txt" 2>&1 || true

# --- D: ask without request-control -----------------------------------------
trpc catalog.get       1 '{"blueprintId":"r186.ask.without.control","blueprintRevision":1}' "$E/D01-catalog-get.json"
trpc catalog.list      1 '{}'                                              "$E/D02-catalog-list.json"
trpc team.create       2 '{"rootSessionId":"'"$D_ROOT"'","blueprintId":"r186.ask.without.control","blueprintRevision":1,"workspace":"'"$HOME_DIR"'/trial-workspace"}' "$E/D03-team-create.json"

# --- E: real flow + presets --------------------------------------------------
rpc  session/prompt    '{"request":{"requestId":"'"$(cat /proc/sys/kernel/random/uuid)"'","sessionId":"'"$A_ROOT"'","mode":"queue","content":[{"type":"text","text":"Create one worker with team_create_member, then delegate exactly: bash echo hello. Use team_delegate."}],"clientTimeZone":"UTC"}}' "$E/E01-prompt-leader.json"
trpc team.getProjection 9 '{"teamSessionId":"'"$A_ROOT"'"}'                "$E/E03-projection-1.json"
trpc team.getLedgerPage 9 '{"teamSessionId":"'"$A_ROOT"'","afterSequence":0,"limit":100}' "$E/E06-ledger.json"
trpc intervention.list 8 '{"teamSessionId":"'"$A_ROOT"'"}'                 "$E/E07-interventions.json"
rpc  session/events    '{"request":{"address":{"kind":"session","sessionId":"session-team-child-46331a411778318cd6863a277499529d"}}}' "$E/E05-worker-events.json"
rpc  session/events    '{"request":{"address":{"kind":"session","sessionId":"session-team-child-ff5b99c51cde83e79ea465754aa4c82a"}}}' "$E/E08-officer-events.json"
rpc  agentPresets/list '{}'                                                "$E/E10-presets-list.json"
rpc  agentPresets/read '{"agentPreset":"team-standard"}'                   "$E/E11-preset-team-standard.json"
rpc  agentPresets/read '{"agentPreset":"team-cordis"}'                     "$E/E11-preset-team-cordis.json"

# --- teardown ----------------------------------------------------------------
# kill the host job (process group), then:
#   ss -ltnp | grep 13301  -> empty
#   printf 'portAfter=000\nss=EMPTY\n' > "$E/port-after.txt"
#   rm -rf "$HOME_DIR/.probe"
