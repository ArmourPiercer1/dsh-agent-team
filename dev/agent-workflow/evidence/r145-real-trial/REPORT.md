# R145 — real-model GUI trial on `v0.3.0-trial.16` (issue #832 verdict round)

Date: 2026-12-04T22:09Z … 2026-12-04T22:47Z (2026-12-05 06:09 … 06:47 +08)
World: `tests/homes/r144-ship` (from-zero install, gitignored), port **3187**, DSH pinned `0.2.0-rc.2 @ 639ed01539`
Bundle: `0.3.0-trial.16`, installed lock `tar.gz/995c941c3bb0a954b99f671de03f8d595bd8a309`
Model: `deepseek-official / deepseek-flash` (UI: `DeepSeek-V41-Flash`, reasoning **High**) — the real API, key
read from the repo-root `.env` by the launching shell (never echoed, never in argv, never committed).

This directory records **one uninterrupted real trial from the GUI**: the team was created in the browser, the
initial task was sent from the composer, the Leader delegated to a real Worker, the Worker's shell asks were
approved through the durable control lane, `team_collect` returned the settlement, and the Leader finally asked
the human a question through the `ask` surface. It is the current evidence for the #832 verdict.

Files:

| file | what it is |
| --- | --- |
| `server-boot-3187.log` | the boot that ran the round (lock reclaim, remote mount, `ISSUE #826` durable-root revival) |
| `vom/10-open.txt` | the shell right after opening the world with a fresh token |
| `vom/11-real-round.txt` | the in-flight round: the Leader's tools + the composed task |
| `vom/12-real-done.txt` | mid-round: 17 steps, `团队 3 运行中 · 2 待裁决` |
| `vom/13-real-final.txt` | finished answer + the follow-up `ask` to the human |
| `13-real-final.png` | screenshot of the finished answer |
| `05-after-create.png`, `07-team-tab.png` | the creation receipt and the 团队 tab (from the same session) |

## 1. What the world looked like before the round

The trial layer pre-provisions its team at boot (`bootPhase: create-or-open` + `rootSessionId: team-root`,
written by `docs/trial/install-trial-profile.sh`). On `.16` the boot revives that durable root **in-process**
instead of dying on the stale writer lock:

```
UTE2-WRITER-LOCK reclaimed previousPid=15 previousBootId=213cb31f-… previousStart=141395300 at=2026-12-04T22:15:45.086Z
dsh web: http://127.0.0.1:3187/?token=…
[dsh-agent-team] remote mount: MOUNTED channel=/team-remote (late, after 103ms …)
[dsh-agent-team] ISSUE #826: revived durable Team root 'session-af858593-f210-429f-8514-a39b109aaf70'
                 in-process (live Leader + team tool surface)
```

The first GUI attempt in this world (before the key was in the environment) failed with the typed
`MISSING_CREDENTIAL`; that state is preserved verbatim at the top of `vom/11-real-round.txt` and
`vom/13-real-final.txt` — it is the pre-round state, not a result of this round.

## 2. The round, step by step (all from the browser)

1. `新建团队` → blueprint `trial-team` → 兼容性 `✓ 就绪` → initial task → `创建并发送`.
2. The client opened the created **team-root** session (tabs 对话 / 轨迹 / **团队**), the initial task was
   posted as a user turn, and the composer was **enabled** with the team's `defaultWorkspace`
   (`<home>/trial-workspace`) already bound — i.e. the #832 symptoms "no way into the Leader", "composer stuck
   on 选择一个工作区开始" are **gone** on `.16`.
3. Task sent from the composer (verbatim):
   `请用 team_list_members 看一下现有成员，然后创建一个 worker 成员（模板用默认的），用 team_delegate 让它执行这条任务：列出 tests/homes 下一共有多少个目录。拿到结果后用 team_collect 取回并汇总成一句话给我。不要修改任何文件。`
4. The Leader, unprompted by anything but that text, did:
   `加载技能 team-leader-operations` → `team_list_members` → `team_list_templates` → `team_delegate` →
   `team_collect` (×6, with `bash sleep` between polls) → `team_list_pending_control` → `team_resolve_control`
   (`allow`, one-shot, ×2 for the Worker's two distinct shell fingerprints) → `team_collect` → final answer.
5. Final answer (verbatim, `vom/13-real-final.txt`):

   > 结果已经拿到，任务完成，我没有修改任何文件。
   >
   > **一句话汇总**：我创建的 worker 成员（`inst-0rsogvi15cuw`，默认 worker 模板）通过
   > `find … -type d | wc -l` 这一只读统计确认，`…/tests/homes` 下一共有 **87 个顶层目录**。

   with a process section naming the durable facts (`settledSequence 20`, `succeeded`), the three per-command
   `process.exec` asks it allowed ("每条 allow 只授权对应的一条命令执行一次，没有常设授权"), and a cross-check of
   two independent commands. Reported usage for the round: **9分5秒**, `675K tok`, cache hit 94 %.
6. The Leader then refused to decide the leftover Officer ask on its own and **asked the human** through the
   `ask` surface (`vom/13-real-final.txt`, `提问 等待回答`): the ask→approval→collect chain plus the human
   decision surface are all live in one round.

`87` is the independent count of `tests/homes/*` directories at that moment; the Leader's own answer states the
command and the path verbatim, so the number is auditable rather than asserted.

## 3. #832 verdict (this round)

| #832 symptom (`.10`) | state on `.16` | evidence |
| --- | --- | --- |
| 无法进入 Leader 对话 | **fixed** — the create path opens the team-root session with the 对话/轨迹/团队 tabs | `vom/11-real-round.txt` |
| composer 始终禁用（`选择一个工作区开始`） | **fixed** — enabled, workspace bound, a real turn ran | `vom/11-real-round.txt` … `vom/13-real-final.txt` |
| 无法管理成员 / 看不到审批 | **fixed** — 团队 tab renders 成员组/治理/权限管理/活动与进度/团队事件; the dock counts live members and pending controls; the Leader resolved two controls durably | `07-team-tab.png`, `vom/12-real-done.txt` |
| 展开概览只多出不可点击的静态行 | **still true** (roster rows are static `listitem`s) — informational, the 团队 tab is the interactive surface | `vom/09-dock-expanded.txt` |
| dock 的 `团队 N 运行中` 跳转按钮点了没反应 | **still a no-op, and it is a `CORE_SEAM_BLOCKER`** — see §4 | `vom/08-open.txt` |

So #832's blocking content is closed on `.16`; what remains is one dead control whose fix needs an upstream
surface, and a purely informational list. The trial path of `docs/TRIAL-GUIDE.md` (create → initial task →
delegate → collect → approval lane → human decision) is walkable **from the UI only**.

## 4. Why the dock jump cannot be fixed in this repo (verified, not assumed)

`packages/client/src/plugin/team-mount-core.ts` keeps `openTeamTab` a documented no-op (D-T9-4). This round
re-verified against the pinned host source that **no public seam reaches the view-tab selection**:

- The visible tab is `useStore(s => s.view)` in `skeleton/ConversationSession.tsx`, i.e. the per-session
  Conversation store owned by `ui-conversation/apply.ts` (`createConversationStore`, persisted under
  `dsh.conversation.<sessionId>`).
- The only writer of that cell is the injected `selectView` (`ConversationSessionHeaderInjected`) and the
  view-owned `openView` — both are **injected props of the header/view slot entries**, not services.
- The `uiConversation` service (`ctx.get('uiConversation')`) exposes `binding(session).activate(target)`,
  which adds a **data target** to the monotonic active set (`activateTarget`); it does not write `store.view`.
  Verified in `conversation/assembly.ts` L237-262 and `apply.ts` L193-199, L413-416.
- The dock slot is `conversation.input.dock` with `InputZone` owner props (session + input) — it receives no
  view-selection callback.

The seam we would need is a service-level equivalent of `selectView` (e.g.
`uiConversation.selectView(sessionId, viewId)` or a `ConversationStore` handle on the `InputZone` props).
Reaching the store through `localStorage` or a DOM tab click is exactly the private reach the seam map forbids,
and a core patch is out of budget. **Round 145 therefore does not fake the jump**: the button's click now
surfaces a one-line composer notice telling the user the 团队 tab is in the header strip (the same notice seam
the host documents for business notifications), and the visible no-op becomes an explained no-op.

## 5. Reproduce

```bash
cd <checkout>            # .worktrees/vnext-a1-cut
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH
export DSH_HOME=$PWD/tests/homes/<fresh>       # never ~/.dsh
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.<N>'
bash docs/trial/install-trial-profile.sh
set -a; . ./.env; set +a                        # DEEPSEEK_API_KEY, never echoed
pnpm dsh web --port 3187 --host 127.0.0.1 --no-open
# then, from the browser: 新建团队 → trial-team → 初始任务 → 创建并发送 → send a task
```

The `bsk` drivers that produced the VOM/screenshots are kept out of the repo (`.artifacts/r145/gui-*.sh`) because
they embed the world's absolute paths; the VOM dumps above are the tracked record.
