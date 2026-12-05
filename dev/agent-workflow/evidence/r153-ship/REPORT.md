# R153 — zero-install verification of the shipped `v0.3.0-trial.23`

Round: 153 (post-ship verification of round 152's tag).
Date/time window: 2026-12-05T11:13+08 … 11:30+08.
Subject: tag `v0.3.0-trial.23` (annotated object `824655fc90d3…`, peel `ec26fec8e2939a0c580f8e916ba874d54aa091fe`), installed from GitHub into a
**brand-new empty world** `tests/homes/r153-ship`, host on port `3194` (never `:3080`).

Why this round exists: round 152 shipped the R152-A mount-core fix and the blueprint `revision: "4"` rewrite, but those bytes were
verified on a **dev-link profile inside the worktree**, not on the tag. This round asks only one question: *does the artefact an owner
actually installs behave that way?* Everything below is measured on installed tag bytes.

Not claimed here: `PRODUCT-PROVEN`, release readiness, multi-model generality, N>1 statistics. `release BLOCKED` still stands.

---

## 1. Install: from zero, no dev link

Command (verbatim, `.env` only supplied the model key to the boot shell — the token is redacted everywhere below):

```
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH DSH_HOME=$PWD/tests/homes/r153-ship XDG_DATA_HOME=$PWD/.artifacts/xdg-data
rm -rf $DSH_HOME && mkdir -p $DSH_HOME
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.23'
```

Measured (`ship-verification.log` lines 7–28, 49–72):

| measurement | value |
| --- | --- |
| install result | `EXIT=0`, `Done in 1m 4.2s using pnpm v11.7.0` |
| resolved tarball | `…/tar.gz/ec26fec8e2939a0c580f8e916ba874d54aa091fe` |
| `git rev-parse v0.3.0-trial.23^{commit}` | `ec26fec8e2939a0c580f8e916ba874d54aa091fe` — **equal**, i.e. the lock pins the tag's own commit |
| installed package version | `0.3.0-trial.23` |
| trial-profile preflight | `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)` |
| alpha6 opt-in | `ALPHA6-OPT-IN: present` (Officer review routing enabled in the generated layer) |
| installed blueprint | `sha256 a6db3030…`, `schemaVersion: 5`, `revision: "4"` |
| runtime / composition / skills vs tag worktree | `RUNTIME-DIST-IDENTICAL`, `COMPOSITION-IDENTICAL`, `SKILLS-IDENTICAL` |
| HTTP posture (token redacted) | `GET /` → 401, `GET /?token=x` → 401, `POST /team-remote` → 401, `GET /?token=<right>` → 303 |
| `error|fail|warn` in boot log | **0** |
| first boot durable objects | `team-root` with `{"blueprintId":"trial-team","contentHash":"sha256:8f50e39b…","revision":"4"}`, `inst-leader`, Officer `inst-0se2hmp1dfk5` (no Worker — by design, the runtime creates only leader + officer) |

Two network `ECONNRESET` retries appear in the install log (codeload, npm registry) and both self-healed; they are recorded, not hidden.

## 2. Real round on installed bytes (GUI create-team path)

Everything below was driven through the Web GUI at `http://127.0.0.1:3194/?token=…`, model `deepseek-official / deepseek-flash`
(`deepseek-v4.1-flash`), preset `a5sf-governed-member`, blueprint `trial-team` shown as `trial-team (rev 4)`, panel state
`兼容性 ✓ 就绪` with 修订 `4`.

Initial task typed into the create panel (verbatim):

> 让 worker 执行 bash 命令 echo R153-SHIP，然后把它的 stdout 原样回报给我。不要自己代跑。

Ledger (`ledger-round.jsonl`, 13 rows, sequence 1–13) records the whole round:

| seq | at (UTC) | fact |
| --- | --- | --- |
| 1 | 03:14:27.935 | `provision-member-instance` Officer `inst-0se2hmp1dfk5` (first boot) |
| 2 | 03:19:23.624 | `provision-member-instance` Officer `inst-05ha0s30sv6r` for this team |
| 3 | 03:19:23.705 | `team-work-admitted` |
| 4 | 03:19:23.753 | `team-root-work-delivered` |
| 5 | 03:19:28.638 | `provision-member-instance` Worker `inst-1vuzots09ak6` |
| 6 | 03:19:28.666 | `team-work-admitted` (Worker leg) |
| 7 | 03:19:28.677 | `activity-interval-opened` |
| 8 | 03:19:29.503 | `control-request-recorded` case `case-11du3av19aprak0k78ju11nk` |
| 9–10 | 03:19:29.521 / .540 | `team-review-wake-routed` → `team-review-wake-delivered` (to Officer) |
| 11 | 03:19:33.796 | `control-decision-recorded` decider `{instanceId:"inst-05ha0s30sv6r", kind:"instance", role:"member"}` verdict `allow` |
| 12 | 03:19:35.252 | `activity-interval-closed` |
| 13 | 03:19:35.279 | `member-lifecycle-changed` → settled `succeeded` |

Root session `session-4e56f4ee-b7db-4935-a103-26e2152f5a95`; Worker child session `session-team-child-dd1be3027c63e3773303caee4deb3821`;
requestToken `r153-ship-bash-echo-1`; time from control request to Officer decision **4.293 s**.

Decision note (verbatim, from the ledger payload): *"Ordinary worker exec admission (bash under confined-subprocess,
fingerprint-scoped, leader rung) consistent with delegated work; nothing wider than the ask."*

### 2.1 What the models actually did (raw, unedited)

Worker (`deepseek-flash`, reasoning → one `bash` call → result → answer; `model-facts.jsonl`):

- tool call: `{"command": "echo R153-SHIP"}`
- tool result: `R153-SHIP\n[Command finished with exit code 0]`
- final answer: `stdout（逐字符）：R153-SHIP<newline>` / `exit code：0` / `实际执行的命令字符串：echo R153-SHIP` / `stderr：none`
- usage: step 1 `15223 in / 75 out`; step 2 `220 in / 76 out / 15104 cache-read`

Leader root session (same model), key steps: loaded `team-leader-operations`, `team_list_members` → saw only Officer,
`team_list_templates`, `team_delegate`, `team_collect`, `team_list_pending_control`, then final answer:

> 已完成。工作由 **worker**（实例 `inst-1vuzots09ak6`）执行，我没有代跑。
> **stdout 原样回报：** ```
> R153-SHIP
> ```
> 即逐字符为 `R153-SHIP` + 一个换行符（`R153-SHIP\n`）。

It also recorded the governance chain itself: requestId `ctrl-0r225cz01vuj600esgv2l0zw`, `kind: leader-approval`, `toolName: bash`,
`actionName: admission-ask`, `case case-11du3av19aprak0k78ju11nk`, `legOrdinal: 1`, and stated that the leg's
`reviewAuthority: "leader"` is *"只是该 leg 的权限地板，不是要我决定的指令"* — then deliberately did **not** pre-empt the Officer with
`team_resolve_control`.

**Live restatement of R149-D2** (the model, unprompted, hit the same gap our own analysis had named):

> 一点如实说明：`team_list_pending_control` 不投影"谁签的字"，所以我只能确认该 leg 已由某位合法裁决者（Officer 或人类）决定并消耗，无法从工具输出断言具体是 Officer 本人。

That is a real-model, shipped-bytes confirmation that the pending-control projection lacks the decider identity — i.e. R149-D2 is a
model-visible limitation, not just an internal observation.

GUI surface at the end of the round (`gui/18-after-round.png`, `gui/17-created.txt`): root conversation renders with the 团队 tab,
`已完成，用时 1分0秒`, `code "R153-SHIP"`, `1 轮 9 步 · 253 tok/s`, `227K tok`; the workspace-level team page
(`gui/24-after-jsclick.txt`) lists `Officer · 0 活跃` and `Worker · 0 活跃` with `已结算`.

## 3. Entry-path probe (R152-A) on shipped bytes — partial

Round 152's R152-A change made `openTeamMode` skip `teamRemote.ensureRootLive` when the governed row is live. On `.22` the same click
produced a typed failure; on `.23`:

- exactly one entry button was present in the 团队 tab: `["以 Team 模式打开 / 回到 Leader"]`;
- a `.click()` returned `clicked: true`;
- **no** typed error: `errors: []`, zero `[role=alert]` nodes, `document.body.innerText` matched neither `/ADMISSION/` nor
  `/ensureRootLive/`, and the browser console (`gui/26-console-after-open.txt`) contained only two Zotero-extension errors — nothing from
  the app.

So the **error half of R152-A is verified on the shipped artefact**. The *navigation* half is not: the view landed on a workspace-level
page titled `trial-workspace` with the 团队 tab selected (`gui/24-after-jsclick.txt|png`) instead of focusing the root conversation.
That is the R152-B family again — the root session carries no workspace binding in this world
(`tests/homes/r153-ship/storages/workspace.json` stays `workspaceIds: []`, and the "workspace" the SPA shows comes from the session
project cache), so the app resolves to a workspace shell rather than a session.

Honest status: **R152-A = error half fixed on shipped bytes; visible-session half not demonstrated.** Recorded as a follow-up, not as a
pass.

## 4. Files in this directory

| file | content |
| --- | --- |
| `ship-verification.log` | verbatim install / preflight / lock / byte-identity / HTTP transcript (82 lines) |
| `ledger-round.jsonl` | the 13 ledger rows above, one JSON object per line, unedited |
| `model-facts.jsonl` | compact projection of both transcripts: assistant text, tool calls, tool results, model id, usage |
| `transcripts/leader-root-session.jsonl` | full decompressed transcript of the Leader root session |
| `transcripts/worker-child-session.jsonl` | full decompressed transcript of the Worker child session |
| `gui/17-created.txt`, `gui/18-after-round.png` | root conversation with the round rendered, 团队 tab present |
| `gui/22-teamtabs.txt`, `gui/23-after-open-team.txt` | 团队 tab / entry button before the click |
| `gui/24-after-jsclick.{txt,png}` | state after the entry click (workspace team page, no error) |
| `gui/25-nonteamtabs.txt` | control frame: a session with no team shows the "未加入团队" state |
| `gui/26-console-after-open.txt` | browser console after the click (only extension noise) |
| `boot-3194-keyed.log` | keyed boot log (token redacted) |

Regeneration: the scripts used live under `.artifacts/r153/` (`boot.sh`, `gui.sh`) — untracked scratch, same conventions as
`.artifacts/r152/`. Transcript decompression uses `dev/agent-workflow/evidence/r151-wake-payload/read-session-transcript.py`.

## 5. Disclosures

1. One world, one team, one round, one model (`deepseek-flash`). Not a statistical claim.
2. The entry-path probe used a programmatic `.click()` on the real button, not a synthetic pointer event; the button is the real one
   the UI renders, and the click produced the app's own navigation.
3. `.23` ships blueprint `revision: "4"` — this is the first tag whose *installed* blueprint carries rev 4 (`.22` shipped rev 3).
4. Two install-time `ECONNRESET` retries occurred and self-healed; no `--registry` override, no offline cache trick.
5. The API key came from the repo-root `.env` in the boot shell only; it is absent from argv, from every committed file, and from every
   line of this evidence (tokens redacted as `<redacted>`).
6. No new product bytes were shipped in this round, so no new trial tag was cut; `v0.3.0-trial.23` remains the current trial tag.
