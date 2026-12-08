#!/usr/bin/env bash
# r190-w1 C1–C7 probe transcript, tag v0.3.0-trial.46, host rc.5, port 13511.
# Requires the host booted (log with token), fixture copied into $HOME_DIR/blueprints/.
set -u
. "$(dirname "$0")/lib.sh"
LOG=${LOG:-$W/.artifacts/r169/r190-w1/host.log}
wait_token "$LOG" last || { echo "no token"; exit 1; }
echo "login=$(login)" >&2
WS="$HOME_DIR/trial-workspace"

# --- C0-lite: catalog visibility of the fixture ----------------------------
trpc catalog.list 1 '{}' "$E/C00-catalog-list.json" >/dev/null
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' "$E/C01-catalog-get.json" >/dev/null

# --- C1/C2/C3 --------------------------------------------------------------
C_ROOT="session-$(uuid)"; echo "$C_ROOT" > "$E/C-root.txt"
TK1="$(uuid)"; echo "$TK1" > "$E/C-TK1.txt"
trpc team.create 2 '{"rootSessionId":"'"$C_ROOT"'","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"'"$WS"'"}' "$E/C1-team-create.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C3-domain-before-member.json"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK1"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C1-member-create.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C3-domain-after-member.json"
trpc team.getProjection 9 '{"teamSessionId":"'"$C_ROOT"'"}' "$E/C2-projection.json" >/dev/null
trpc intervention.list 8 '{"teamSessionId":"'"$C_ROOT"'"}' "$E/C2-interventions.json" >/dev/null
{ echo '--- /work/report.md'; ls -la /work/report.md; echo '--- workspace/report.md'; ls -la "$WS/report.md"; } > "$E/C2-file-absence.txt" 2>&1

# --- C4 same-token replay --------------------------------------------------
grep -c 'TeamServiceInstallError' "$LOG" > "$E/C4-installerr-before.txt" 2>/dev/null || echo 0 > "$E/C4-installerr-before.txt"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK1"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C4-replay-TK1.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C4-domain-after-replay.json"
grep -c 'TeamServiceInstallError' "$LOG" > "$E/C4-installerr-after.txt" 2>/dev/null || echo 0 > "$E/C4-installerr-after.txt"
# second replay for determinism
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK1"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C4-replay2-TK1.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C4-domain-after-replay2.json"

# --- C5 new token ----------------------------------------------------------
TK2="$(uuid)"; echo "$TK2" > "$E/C-TK2.txt"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK2"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C5-new-token.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C5-domain-after-new-token.json"

# --- C6 second team, same blueprint, fresh worker --------------------------
C2_ROOT="session-$(uuid)"; echo "$C2_ROOT" > "$E/C6-root.txt"
TK3="$(uuid)"; echo "$TK3" > "$E/C-TK3.txt"
trpc team.create 2 '{"rootSessionId":"'"$C2_ROOT"'","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"'"$WS"'"}' "$E/C6-team-create-2.json" >/dev/null
trpc member.create 9 '{"teamSessionId":"'"$C2_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK3"'","delegationTemplateId":"worker","payload":{"label":"c2-worker"}}' "$E/C6-member-create-2.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C6-domain-after.json"

# --- C7 normal trial-team rev 4 flow ---------------------------------------
C7_ROOT="session-$(uuid)"; echo "$C7_ROOT" > "$E/C7-root.txt"
TK4="$(uuid)"; echo "$TK4" > "$E/C-TK4.txt"
trpc team.create 2 '{"rootSessionId":"'"$C7_ROOT"'","blueprintId":"trial-team","blueprintRevision":4,"workspace":"'"$WS"'"}' "$E/C7-team-create.json" >/dev/null
TK5="$(uuid)"; echo "$TK5" > "$E/C-TK5.txt"
trpc member.create 9 '{"teamSessionId":"'"$C7_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK5"'","delegationTemplateId":"worker","payload":{"label":"c7-worker"}}' "$E/C7-member-create.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C7-domain-after.json"
echo done >&2
