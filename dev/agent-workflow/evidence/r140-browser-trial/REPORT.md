# r140 — browser-level trial evidence: Team creation end-to-end

Date: 2026-12-05 (Asia/Shanghai; durable rows quoted in UTC)
Round: r140 browser trial (real Chrome, pinned `bsk` wrapper)
Tag under test: `v0.3.0-trial.10` = `2009a06e02fe6bd0098a6cb57caa9a846dcd15f0`
Host baseline: DSH 0.2.0-rc.2 (`639ed01539`), CLI `node_modules/.bin/dsh`
Isolated world: `DSH_HOME=tests/homes/browser-r140` (gitignored), port `127.0.0.1:3181`
Browser driver: pinned `bsk` 0.5.0 (protocol 1.9), `BSK_HOME=.artifacts/browser-skill/v050/home4`, `BSK_SCOPE=r140-trial`, host Chrome
Result: **team creation via the Web UI works end-to-end; the post-create Team surface is read-only, so no member can be created from the UI (06 = N/A).**

No git writes were made. `:3080`, `~/.dsh`, `~/.bsk`, `.worktrees/vnext-a1-cut`, and the shared bsk daemon/BSK_HOME were not touched.

---

## 0. Environment setup (measured)

### Install — PASS

Published install chain (docs `TRIAL-GUIDE.md` §3.2), transcript `install.log`:

```bash
export DSH_HOME=$PWD/tests/homes/browser-r140
.artifacts/r140-trial/bin/pnpm dsh plugin --profile web add \
  github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.10
bash .worktrees/browser-r140/docs/trial/install-trial-profile.sh
```

Measured: `EXIT=0` on both steps; `Packages: +7 ... Done in 6.5s`; `dsh: initialized profile web`;
`TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)`;
`TRIAL-PROFILE-WRITTEN` with `terminal = root @deepseek-ai/dsh-terminal (ancestor scope, issue #827)`,
`alpha6ReviewRouting = true`, `model = deepseek-official / deepseek-v4-flash`; `EXIT=0`.
A prior `file:`-spec install attempt booted but the anchor bootstrap failed
(`review routing: ... NETWORK_UNCONFINED_REALM`); full log kept in `install-attempt1-file-install.log`.
The lane switched to the published `github:` path quoted above; no further boot failure.

### Boot — PASS

```bash
export DSH_HOME=$PWD/tests/homes/browser-r140
set -a; . ./.env; set +a
node_modules/.bin/dsh web --port 3181 --host 127.0.0.1 --no-open \
  > dev/agent-workflow/evidence/r140-browser-trial/host.log 2>&1
```

Measured host log (3 lines, token redacted after teardown):

```
[dsh-agent-team] registered 2 bundled team skill(s) from .../profiles/web/node_modules/dsh-agent-team/.agents/skills
dsh web: http://127.0.0.1:3181/?token=REDACTED
[dsh-agent-team] remote mount: MOUNTED channel=/team-remote
```

No `ERROR` / `FAILED` / `UTE-GOVERNANCE ungoverned` lines. Only `:3181` was added; `:3080` stayed the only
pre-existing listener. All browser steps below ran inside single bash invocations (see Friction 1) against the
already-running host; no host restart between steps.

### Browser protocol per step (exact shape)

`bsk` strict policy requires a fresh observation id for `click`/`select`/`emulate`. Every step re-synced and
re-parsed refs from the *latest* VOM (refs drift between syncs):

```bash
SID=$(bsk open "http://127.0.0.1:3181/?token=$TOKEN" \
  | sed -nE 's/.*session=([a-z0-9]+).*/\1/p')                       # session id, e.g. jaev/cjdf/bmhm
bsk sync --session $SID --json > /tmp/a.json                         # .observation_id
bsk emulate --session $SID --observation "$OBS" --width 1440 --height 900
bsk click  @eN --session $SID --observation "$OBS"
bsk select @eN --value trial-team --session $SID --observation "$OBS"
bsk sync --session $SID > vom/0X-*.txt
bsk screenshot --session $SID --out $OUT/0X-*.png
```

`emulate 1440x900` yields VOM viewport `1309x818` and PNGs `2880x1800` (DPR 2 => CSS 1440x900).

---

## State-by-state verdict

| # | State | Verdict | Artifact(s) |
|---|-------|---------|-------------|
| 01 | GUI shell after login, no console error banner | **PASS** | `01-shell.png`, `vom/01-shell.txt`, `console-shell.json` |
| 02 | Team entry opened from real UI ("Team tab") | **PASS** (label is not a tab) | `02-team-tab.png`, `vom/02-team-tab.txt` |
| 03 | Team-creation catalog before creating | **PASS** | `03-team-catalog.png`, `vom/03-team-catalog.txt` |
| 04 | Team created from `blueprints/trial-team.yaml` via UI | **PASS** | `04-team-created.png`, `vom/04-team-created.txt` |
| 05 | Populated Team view | **PASS** | `05-team-view.png`, `vom/05-team-view.txt` |
| 06 | Member created via UI | **N/A** (surface absent) | `vom/06-member-probe.txt` |

Screenshots: 2880x1800 PNG each. SHA-256:

```
686c760d0614b1c4f0ee81b25b093faa5544e1036a35c4484b18d78d662d2f3e  01-shell.png
e0b7b3329f11bb933d62016fa7f204d8b18077a0dd8453c004a127dd4121c9e4  02-team-tab.png
8ce9b8ab37ab20ae5a786ac2c6f00b3f952b6b426c14e3f406ced59e0d213197  03-team-catalog.png
f952576511a2fed7c853d4492c0ca14dde0f7a7c121cd06aca5641fc6258dc1a  04-team-created.png
8784ff2341959f370989486259badccee3c972e2a60ef6bde87c28801c5734ac  05-team-view.png
```

### 01 — shell: PASS

Command: open -> emulate -> dismiss preview modal (`@e6 button "继续"`) -> sync -> screenshot.
Measured VOM (`vom/01-shell.txt`): `@e1 "打开侧边栏"`, `@e2 "新建会话"`, `@e3 "插件"`, `@e4 "添加工作区"`,
`@e5 "搜索会话"`, `@e6 "新建团队"`, `@e7 "设置 [has-submenu]"`, `banner`, `@e8 "打开右侧边栏"`,
`StaticText "探索未至之境"`, `"预览版"`, `@e9 "选择工作区"`, `region "团队" -> @e15 button "团队 1 运行中"`,
`@e16 button "展开团队概览"` (the team already exists at this point; see 04), and disabled composer
(`@e10 textbox "选择工作区" [empty]`, `@e11 "添加文件或调用指令" [disabled]`, `@e12 "发送消息" [disabled]`).
`console-shell.json`: `{"entries":[],"truncated":false}`. VOM text scan for `错误|失败|error|无法|重试`: no match.
Screenshot shows no error banner.

### 02 — Team entry from the UI: PASS, with label mismatch

There is **no tab element** in the VOM. The real entry is the sidebar button `新建团队` (VOM `@e6`, clicked with
its observation). It opens a modal (screenshot): heading `新建团队`; the "Team tab" requested by the task does not
exist in this build. Exact rendered labels (quote from `vom/02-team-tab.txt`):

```
dialog "新建团队"
  LabelText "团队蓝图"  -> combobox "团队蓝图 [has-submenu]"
     options: ""="选择蓝图…"* | trial-team="trial-team (rev 1)"
  button "刷新蓝图目录"
  LabelText "运行时预设" -> combobox ="standard" [options: "standard"*|"ptc"|"minimal"|"cordis"|"a5sf-governed-member"]
  paragraph "选择团队运行的 Agent 预设；切换会重新运行兼容性检查。"
  LabelText "初始任务（可选）" -> textbox placeholder "交给 Leader 的初始任务…"
  status "兼容性"        (empty)
  button "创建团队" [disabled]
  button "取消"
```

Friction: `创建团队` is disabled while `兼容性` is empty, but nothing says a blueprint selection is the
prerequisite; the empty-state status itself is unlabeled/blank until selection.

### 03 — catalog before creating: PASS

`bsk select @e13 --value trial-team` (combobox `团队蓝图`) — a pointer click on that combobox had changed
nothing (identical VOM/layers/screenshot); `select --value` is the working path (see Friction 2).
Measured VOM (`vom/03-team-catalog.txt`):

```
combobox "团队蓝图 [has-submenu]" ="trial-team" [options: trial-team="trial-team (rev 1)"*]
combobox "修订 [has-submenu]" ="1" [options: "1"*]
combobox "运行时预设 [has-submenu]" ="standard"
status "兼容性 ✓ 就绪"  -> paragraph "✓ 就绪"
button "创建团队"          (enabled)
```

This is the pre-create state: blueprint `trial-team` at revision `1` selected, compatibility `✓ 就绪`,
create enabled, nothing created yet. `刷新蓝图目录` was not needed for this install.

### 04 — Team created from the blueprint via UI: PASS

Click `@e17 button "创建团队"` with a fresh observation. Immediate VOM (same call):
`button "正在创建…" [disabled]`, `button "取消" [disabled]`, status still `兼容性 ✓ 就绪`.
The bash call ended right after the click (sandbox/daemon session loss, Friction 1); the POST had already landed.
Durable state in `tests/homes/browser-r140/storages/team_domain.json` proves the UI creation:

- `tables.team_sessions` new row keyed `session-0357cace-19ea-4d82-8fcf-aa7272ee494a`,
  `createdAt 2026-12-04T16:21:26.227Z`, `blueprint {blueprintId:"trial-team", revision:"1",
  contentHash:"sha256:a919222ef546ccce0b5068155dc137c92e182c2f7b871dac5e0146b13d60f929"}`,
  `defaultWorkspace=.../tests/homes/browser-r140/trial-workspace`, `generation:3`.
- `tables.member_instances`: `inst-leader` plus auto-instantiated officer
  `inst-02l3r371sx8v` (`label:"Officer"`, `templateId:"officer"`, `lifecycle:"CREATED"`,
  `childSessionId:"session-team-child-c257d88ead1def75502535d2379d4295"`,
  `createdAt 2026-12-04T16:21:26.471Z`) — i.e. the issue-#825 auto-Officer path also ran.
- Reopened page (`04-team-created.png`, `vom/04-team-created.txt`) shows `region "团队"` with
  `@e15 button "团队 1 运行中"` and `@e16 button "展开团队概览"` — the created team is present after reload.

No success toast/history entry appeared; the only confirmation is the team card (Friction 5). Creation was
not retried.

### 05 — populated Team view: PASS

Command: open -> emulate -> dismiss modal -> click `@e16 button "展开团队概览"` -> sync -> screenshot.
Measured VOM (`vom/05-team-view.txt`):

```
region "团队"
  @e15 button "团队 1 运行中"
  @e16 button "收起团队概览"
    list "Officer leader"
      listitem "Officer 已创建" -> StaticText "Officer"
      listitem "leader 运行中"  -> StaticText "leader"
    list "暂无活动进度"
      listitem "暂无活动进度"
@e17 button "选择一个工作区开始"
@e10 textbox "选择工作区" [empty]
@e11 button "添加文件或调用指令" [disabled]
@e12 button "发送消息" [disabled]
```

Roster matches durable rows (leader + officer). Screenshot shows the two rows with status dots.
Friction: the roster is static text — `listitem "leader 运行中"` has **no `@e` ref** and the panel exposes
exactly two interactive elements (`团队 1 运行中`, `收起团队概览`). The main composer stays in the
"选择一个工作区开始" disabled state even though the team has `defaultWorkspace` configured.

### 06 — member via UI: N/A

Per the task condition ("only if Team exists and member creatable via UI"): a Team exists, but the Team view has
no member-creation control and no entry into a Leader conversation from which `team_create_member` could be
driven. Probe: with the overview expanded, the only list item `leader 运行中` carries no action ref; clicking it is
rejected (`error: invalid command parameters / click requires a ref or a selector` —
`vom/06-member-probe.txt`). Member creation in this build is a Leader-only tool path, not a UI form. No 06 PNG
was produced; this is an observed absence, not a failed attempt.

---

## Friction (literal UI/environment text)

1. **`bsk` sessions do not survive between bash calls here.** Each new bash call starts in its own PID
   namespace; the shared `bsk` daemon restarts (fresh `pid`, `uptime 1s`, `active sessions 0`), so a session
   opened in one call is gone in the next. Practical rule: open -> interact -> sync -> screenshot inside **one**
   bash invocation, and retry `bsk open` 2-3 times (observed first `open` returning empty output while the
   daemon was coming up). This cost the immediate post-create frame (Friction 5).
2. **`团队蓝图` combobox does not react to a pointer click.** Clicking it left VOM and screenshot byte-identical
   (same layers, no menu, `unchanged=true`); selection worked only via `bsk select @e13 --value trial-team`.
   Whether this is a native-`<select>` popup (OS-rendered, not captured) or a real UI defect is not resolved —
   it is a tooling/UI ambiguity, not proof of a product bug.
3. **`bsk window resize` is unusable** (`Window resized to 1440x900, but tab ...'s viewport did not follow`);
   `bsk emulate --width 1440 --height 900` is the working path, is per-tab, and resets on reload.
4. **VOM `@view` can lie after a reload/reset** (`534x390`, `588x373` reported) while the actual PNG is
   2880x1800; do not gate screenshots on `@view`.
5. **Creation state is invisible after the page session ends.** The click lands (`正在创建…` + durable row
   timestamped to the second), but if the tab/session drops mid-create there is no toast, history entry, or
   "in progress" marker to return to; the reopened shell simply shows `团队 1 运行中`. For a trial user this
   reads as "nothing happened" until they expand the card.
6. **Label mismatch vs the task/guide vocabulary.** `TRIAL-GUIDE.md` says "New Team 面板"; the actual UI has a
   sidebar button `新建团队` (not a tab), a modal with that heading, and thereafter a `region "团队"` card whose
   button text is `团队 1 运行中`. There is no element labelled "Team" as a tab.

### Not-a-finding (counting trap)

The generated trial profile has `bootPhase: create-or-open` + `rootSessionId: team-root`, so the host boot
itself writes a `team-root` TeamSession + Officer at `2026-12-04T16:14:47Z` **before any user click**. After the
UI creation there are therefore **2** TeamSession rows in `team_domain.json`, while the UI text says
`团队 1 运行中` (the card reflects the current session-bound team). Anyone validating "creation added exactly one
team" must compare the pre/post rows, not the total.

---

## Issue candidates (each reproducible)

1. **Created team is a dead end in the UI (blocks the rest of the trial checklist).**
   After creation the only controls are the status button and the overview toggle; no way to open the team
   conversation, send the initial task to Leader, or manage members; the composer stays disabled.
   Repro (after creating a team):
   `bsk sync` -> VOM contains `button "团队 1 运行中"`, `button "展开团队概览"` and
   `textbox "选择工作区" [empty]` + `button "发送消息" [disabled]`; expanded view adds only non-actionable
   listitems (`leader 运行中` has no ref). Consequence: guide checklist items 3-8 (delegate/collect/FS lanes/
   approvals) cannot be driven from this surface.
2. **No workspace binding for the created team's chat.** The team row has
   `defaultWorkspace=.../trial-workspace`, but the shell still asks `选择一个工作区开始` and keeps
   `发送消息` disabled. Repro: create team -> reopen -> VOM `@e17 button "选择一个工作区开始"` + disabled
   composer, while `storages/team_domain.json` shows the team's defaultWorkspace.
3. **Blueprint select is not pointer-operable (or at least not observable).**
   Repro: open `新建团队`, click `combobox "团队蓝图"` -> `bsk sync`; layers/tree/screenshot identical
   (no options layer). `bsk select <ref> --value trial-team` succeeds. If this is a native select, keyboard
   (`press Tab/ArrowDown`) should be the documented path; if not, the combobox has no open handler.
4. **Mid-create feedback is lost with the page session.** The modal state `正在创建… / 取消 [disabled]` is the
   only progress signal and it disappears with the tab; reopening shows a finished team with no timestamp or
   notice. Repro: click `创建团队`, drop the browser session before settle, reopen -> `团队 1 运行中` appears
   with no record of the just-finished creation.
5. **Blank compatibility prerequisite.** In the initial modal, `status "兼容性"` is empty and
   `创建团队` is `[disabled]` with no inline reason; only selecting a blueprint turns it into `✓ 就绪`.
   Repro: open `新建团队` -> VOM `status "兼容性"` with no paragraph, `button "创建团队" [disabled]`.

---

## Evidence inventory

```
install.log                      published-install transcript (EXIT=0, preflight PASS 41 rows)
install-attempt1-file-install.log failed `file:` attempt (NETWORK_UNCONFINED_REALM), kept for context
host.log                         boot log (3 lines, token redacted)
console-shell.json               {"entries":[],...} after shell load
01-shell.png 02-team-tab.png 03-team-catalog.png 04-team-created.png 05-team-view.png
vom/00-open.txt   open/settle snapshot
vom/01-shell.txt  shell VOM
vom/02-team-tab.txt  New Team modal VOM (blueprint listed, create disabled)
vom/03-team-catalog.txt  trial-team rev 1 selected, 兼容性 ✓ 就绪, create enabled
vom/04-team-created.txt  post-create shell with 团队 1 运行中
vom/05-team-view.txt  expanded overview: Officer 已创建 / leader 运行中 / 暂无活动进度
vom/06-member-probe.txt  expanded overview showing non-actionable roster (06 N/A)
_scratch/                per-call sync JSON, open/click transcripts, failed 06 click
```

## Teardown (performed)

```
bsk close --all                  -> [closed session=none] (sessions already vanished with daemon restart); active sessions 0
job_kill <gui job>               -> GUI host stopped
ss -ltn | grep :3181             -> no output (port released); :3080 still the only listener
token file                       -> removed (.artifacts/r140-trial/token); host.log token redacted
install home                     -> left in place at tests/homes/browser-r140 (outside git)
```

Shared `bsk` daemon and `BSK_HOME=.artifacts/browser-skill/v050/home4` were not restarted or modified; the
daemon's own restart behavior was only observed.
