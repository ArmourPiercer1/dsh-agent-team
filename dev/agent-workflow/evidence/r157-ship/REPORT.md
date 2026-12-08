# Round 157 — a GUI-created team belongs to a workspace (`v0.3.0-trial.26`)

World `tests/homes/r157-ship` (did not exist at start), port `3197`, pnpm `11.7.0`,
product commit `5f2bd2e09e791052cfb3ec8a3148d6066696c385` = tag `v0.3.0-trial.26` peel.
`CORE PATCH BUDGET = 0`: the change is client source + tracked `client-bundle.js`, one
installer script, client tests, and the version line. Upstream untouched.

## 1. The defect this round fixes

A trial home starts with `storages/workspace.json` absent — no registered workspace. Two
consequences were measured in round 156 on `.25`:

1. 新建团队 hid the workspace field entirely (`TeamCreationPanel` renders the picker only
   when `workspaces.length > 0`, which is the UI §8 zero-row law), so the field that decides
   where the team lives was invisible in exactly the world where the user has no workspace.
2. The team was created against the profile `defaultWorkspace` path with no registry row. On a
   page reload the client could not restore the session (its workspace was unknown) → the
   blank hero + 未分组. Clicking the session in the sidebar was the only way back.

Round 156 proved the mechanism by hand-seeding a registry record into `r155-ship`: reload then
restored the transcript. This round ships the real fix.

## 2. From-zero install (measured)

`ship-verification.log`, `boot-3197-run1.log`:

- `pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.26'`
  → `Done in 58.2s using pnpm v11.7.0`, installed `0.3.0-trial.26`.
- lock tarball = `5f2bd2e09e791052cfb3ec8a3148d6066696c385` = `git rev-parse v0.3.0-trial.26^{commit}`.
- `storages/workspace.json` before the installer: **absent** (this is the defect's precondition).
- `install-trial-profile.sh` (bytes from the tag worktree `.artifacts/r157/tag26`, sha256
  `2354006f4294…` identical to the repo file) → `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service
  pairs, presets: a5sf-governed-member)`, `ALPHA6-OPT-IN: present`, and the new registry step
  printed `TRIAL-WORKSPACE-REGISTRY`.
- registry **after** the installer (this is the new behaviour):

  ```
  initialized=true
  workspaceIds=["2c339b49-477e-4afe-babb-bf3ef1d3a712"]
  workspace 2c339b49-477e-4afe-babb-bf3ef1d3a712
    path=…/tests/homes/r157-ship/trial-workspace  title=trial-workspace  sessions=0
  ```

- byte identity vs the tag worktree: `RUNTIME-DIST-IDENTICAL`, `COMPOSITION-IDENTICAL`,
  `SKILLS-IDENTICAL`; the shipped `client-bundle.js` contains `intent.workspace.emptyHint`
  (3 occurrences) and the `R157` preselection comments (2).
- boot on `3197`: `registered 2 bundled team skill(s)`, `remote mount: MOUNTED
  channel=/team-remote`; HTTP probes in `boot-3197-run2.log`: `GET /` 401, `/?token=wrong` 401,
  `GET /team-remote` 401, `POST /team-remote` 401, `/?token=<right>` 303.

## 3. GUI: the field is visible, preselected, and the team lands in the workspace

`gui/create-modal-01.txt`, `gui/create-modal-ready.txt`, `gui/create-modal-ready.png`:

```
combobox "默认工作区" ="2c339b49-477e-4afe-babb-bf3ef1d3a712"
  [options: ""="(未选择)" | 2c339b49-477e-4afe-babb-bf3ef1d3a712="trial-workspace"*]
```

The picker is no longer hidden, and the only registered workspace is preselected with no
`data-intent-workspace-unset` hint — exactly the R157 contract (preselect when there is
exactly one workspace and no session was selected; keep `(未选择)` + the hint when there are
several).

Creation with blueprint `trial-team (rev 4)` + preset `a5sf-governed-member` + a one-line task
(`gui/pre-create.txt`, `gui/after-create.txt`, `gui/after-create.png`): `已完成，用时 1秒`, the
Leader answered in its own words, and the durable team session records

```
defaultWorkspace = …/tests/homes/r157-ship/trial-workspace
rootSessionId    = session-c91c77e6-1dd1-4727-bfd9-ca6f0bec45f5
```

`storages/workspace.json` after the GUI run now carries **both** sessions of that team
(`session-c91c77e6…`, `session-9c0ef42b…`) under the registered workspace — i.e. the GUI path
attaches the session instead of leaving it ungrouped (the R152-B gap that rounds 153/154
disclosed).

## 4. Reload and restart now restore the transcript (the point of the round)

| step | evidence | result |
| --- | --- | --- |
| plain page reload | `gui/after-reload.txt/.png` | title `一句话说明当前能力 — DeepSeek Harness`, `已完成，用时 1秒`, the Leader's paragraph — **no blank hero** |
| sidebar after reload | `gui/sidebar.txt/.png` | `工作区 → trial-workspace → 一句话说明当前能力 [selected]` — not 未分组 |
| host restart (new token) then reload | `boot-3197-run2.log`, `gui/after-restart.txt/.png` | transcript restored again; the host logged `ISSUE #826: revived durable Team root 'session-c91c77e6…' in-process` |

Before this round the same two steps produced the hero card 「团队 · 1 运行中」 plus an empty
composer (round-156 evidence).

## 5. Side effect worth naming: plain sessions are usable again

`gui/plain-new-session.txt/.png`: 新建会话 in this world lands on the standard hero
(`探索未至之境` + usable composer + `选择工作区`) instead of the blocking
「选择工作区开始」 state that a zero-workspace home shows for plain sessions. That is a
consequence of the installer registering the workspace, not of a separate change.

## 6. What is still broken (disclosed, not fixed here)

- The dock badge still reads 「团队 1 运行中」 while the team page shows passive members, because
  `deriveTeamDockCounts()` counts the Leader's durable root `RUNNING` (D23 semantics, leader
  included). A fix needs a display-semantics decision, not a patch to a counter.
- A Worker still cannot see that its own call was approved (round 156 reproduced it; the tool
  result does not mention the control decision).
- Roots created **before** this fix still have no registry row. They are not silently adopted
  (D2 never-a-silent-adoption); the follow-up adds an explicit 「登记该目录为工作区」 entry.
- R149-D1 (control notices cannot pierce a busy Leader turn) is untouched.
- N=1 world, one model (`deepseek-flash`), one short round: this round's claim is about
  workspace binding and restore, not about team throughput.

## 7. Files

- `ship-verification.log` — install + installer + registry + byte identity (verbatim).
- `boot-3197-run1.log`, `boot-3197-run2.log` — first boot, restart, HTTP probes (tokens redacted).
- `gui/*` — VOM dumps and screenshots named in §3–§5.
- `ledger-round.jsonl` — the four durable team facts of the GUI round.
- `team-sessions.json`, `workspace-before-after.json` — registry/binding snapshots.
- `ship-verify.sh`, `boot.sh`, `gui.sh` — the scripts that produced the above.
