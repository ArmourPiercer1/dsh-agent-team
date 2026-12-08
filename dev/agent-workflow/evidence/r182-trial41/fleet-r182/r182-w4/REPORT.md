World r182-w4 (rc2, port 3243), tag v0.3.0-trial.41
A identity: PASS — version="0.3.0-trial.41"; grep counts 3/3/3 (source-invalid authority / not-found authority / source-invalid dispatch); mount line `[dsh-agent-team] remote mount: MOUNTED channel=/team-remote`
B baseline create: PASS — r169-deny-officer SUCCESS(members 2: leader, officer; operations all COMMITTED); r169-legacy-plain SUCCESS(members 1: leader; operations all COMMITTED)
C unknown id via team.create: PASS — TEAM_BLUEPRINT_NOT_FOUND "blueprint not found in catalog: does-not-exist-xxx"; residue no (0 rows)
D unknown id via catalog.get: PASS — TEAM_BLUEPRINT_NOT_FOUND; catalog.list http 200
E unknown revision: PASS — TEAM_BLUEPRINT_NOT_FOUND (catalog.get and team.create); revision key absent in details.cause.details (cause.details wholly absent)
F broken saved source: FAIL — TEAM_BLUEPRINT_SOURCE_INVALID (get and create); domainCode/sourceName/path absent from details.cause (cause keys only ["code","message"]; path and source name appear only inside message); expected machine details per .41 change 2
F2 frozen row: FAIL — TEAM_BLUEPRINT_SOURCE_INVALID; sourceName "blueprint_registry:r169-deny-officer@1" only inside message; domainCode and details absent (no internal-error)
G listing: PASS — r182-broken migrationState="unreadable" broken="permission resource $.members[0].capabilities.permissions.allow[0].resource.kind must be one of exact | subtree | any, got \"not-a-kind\" (source: r182-broken.yaml)"; other identities current (r169-complex-perm, r169-deny-broad, r169-deny-officer, r169-legacy-plain, trial-team)
H I/O bright line: PASS — H1 TEAM_BLUEPRINT_FILE_UNREADABLE / H2 TEAM_BLUEPRINT_NOT_FOUND / H3 TEAM_BLUEPRINT_DIR_UNREADABLE; restored-to-200 yes (H1 get 200 ok, H3 list 200)
I version gate: FAIL — v99 TEAM_BLUEPRINT_NOT_FOUND (outer/cause) where top-level BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED was expected; v2 BLUEPRINT_MIGRATION_REQUIRED (outer/cause, cause.details absent); listing: r182-v2 v2:migration-required, r182-broken v5:unreadable, r182-v99 absent
J grammar: PASS — "has space" INVALID_BLUEPRINT_ID ("blueprintId must not contain whitespace", field blueprintId); "" INVALID_BLUEPRINT_ID ("blueprintId must not be empty", field blueprintId); "boss@1" INVALID_BLUEPRINT_ID on get and create
K vocabulary: PASS — C TEAM_BLUEPRINT_NOT_FOUND <- TEAM_BLUEPRINT_NOT_FOUND; D same <- same; E same <- same; F TEAM_BLUEPRINT_SOURCE_INVALID <- same; H1 TEAM_BLUEPRINT_FILE_UNREADABLE <- same; H3 TEAM_BLUEPRINT_DIR_UNREADABLE <- same; I-v99 TEAM_BLUEPRINT_NOT_FOUND <- same; I-v2 BLUEPRINT_MIGRATION_REQUIRED <- same; J INVALID_BLUEPRINT_ID <- — (validation, no cause); stability checked yes (identical pairs, zero internal-error)
L regression: PASS — presets team-standard/team-cordis ok, broken field absent, reads 200; revive 4/4 roots live (ISSUE #826); boot-window 200/768ms, 200/355ms; retry idempotent yes (wrote:false, counts unchanged); members deny-officer {leader, officer}, legacy-plain {leader}
Host stopped: port 3243 -> 000 (curl + ss clean)
UNKNOWN: none
Evidence: /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r182/fleet/evidence/r182-w4/ — every file written is listed in /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r182/fleet/evidence/r182-w4/EVIDENCE-FILES.txt
