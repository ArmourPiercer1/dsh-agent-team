#!/usr/bin/env bash
# r190-w1 C8: after the controlled restart, prove the ledger is unchanged and
# the same-token replay still returns TEAM_RUNTIME_OPERATION_FAILED.
set -u
. "$(dirname "$0")/lib.sh"
LOG=${LOG:-$W/.artifacts/r169/r190-w1/host-afterrestart.log}
wait_token "$LOG" last || { echo "no token"; exit 1; }
echo "login=$(login)" >&2
C_ROOT=$(cat "$E/C-root.txt")
TK1=$(cat "$E/C-TK1.txt")
cp "$HOME_DIR/storages/team_domain.json" "$E/C8-domain-before-replay.json"
grep -c 'TeamServiceInstallError' "$LOG" > "$E/C8-installerr-before.txt" 2>/dev/null || echo 0 > "$E/C8-installerr-before.txt"
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK1"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C8-replay-after-restart.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C8-domain-after-replay.json"
grep -c 'TeamServiceInstallError' "$LOG" > "$E/C8-installerr-after.txt" 2>/dev/null || echo 0 > "$E/C8-installerr-after.txt"
# third replay after restart, same determinism check
trpc member.create 9 '{"teamSessionId":"'"$C_ROOT"'","caller":{"kind":"human","humanId":"team-root"},"requestToken":"'"$TK1"'","delegationTemplateId":"worker","payload":{"label":"c-worker"}}' "$E/C8-replay2-after-restart.json" >/dev/null
cp "$HOME_DIR/storages/team_domain.json" "$E/C8-domain-after-replay2.json"
echo done >&2
