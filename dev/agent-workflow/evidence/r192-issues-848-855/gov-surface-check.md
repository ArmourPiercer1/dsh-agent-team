# Governance surface check — 4 tester assertions vs. real code (`.48`, branch `vnext/a1-cut`)

Read-only verification. Every claim below is anchored to file:line in this worktree. Labels:
**OBSERVED** = the code/doc text says it literally; **INFERRED** = follows from code but not exercised
in this pass; **UNKNOWN** = needs a live run (not done here; no boot was started).

Worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`.

---

## 0. Short answer

| # | Tester assertion | Verdict |
| --- | --- | --- |
| 1 | `toolBindings` is Team-level; `capabilities.permissions` is 7 tools / 3 lanes / no glob-grep; no `toolBindings` ⇒ no shell | **HOLDS** (team-level part and the `ADMISSION_EXECUTION_UNAUTHORIZED` part), **PARTIALLY HOLDS** on "glob/grep can't be gated" (they *are* gated on the compiled `fs.read` lane; they just cannot be *named* in `capabilities.permissions`), and **one negative counterexample exists on paper** (`capabilities.builtinToolDeny`) whose effectiveness on a **governed** Member is UNKNOWN |
| 2 | ask lane is per-call; `intent` is non-authoritative; the Officer must never call shell (round 148 self-deadlock, 4 asks) | **HOLDS** for per-call ask and for `intent` non-authority. The round-148 incident **is in the repo** (evidence dir) and is OBSERVED — but it is a *composition* behaviour, **not a code constraint**: the code constraint is only "Officer self-ask routes to Leader / is held" (`review-router`, `review-authority`). It is **not structurally prevented** in the shipped trial blueprint (no `builtinToolDeny`) → the "must never" is a persona rule |
| 3 | `confined-subprocess` = one fresh subprocess per command; cwd/env not retained | **DOES NOT HOLD for the shipped `.48` governed Member `bash`**: that `bash` is mounted on the **host persistent definition over a governed PTY** and cwd/env/background state *do* survive. It **holds** for the confined `subprocess` face itself (and for the retired confined `terminals` face). The repo's own trial docs say the opposite of the code → user-visible documentation defect |
| 4 | without declaring `dsh.fs/write` you cannot write files at all | **PARTIALLY HOLDS**: true as a *mount* necessity on a governed Member (the product says so itself), but **not** an admission-layer rule — `admit()` requires an agent binding + the `fs.write` lane, and the fs axis **ignores** tool-level `authorization`. Existence of a typed error code for the missing declaration: **UNKNOWN** |

---

## 1. `toolBindings` is Team-level; per-template authoring exists only as negatives

### 1.1 Team-level: OBSERVED

- `packages/domain/blueprint/src/blueprint-v4.ts:204`
  `readonly toolBindings?: readonly V4ToolBindingAuthoring[]` — a **top-level document field**, sibling of
  `members`/`leader`, not a member-template field.
- `blueprint-v4.ts:99` — "closed entry shape of one `toolBindings` item"; the entry carries
  `owner`/`name`/`authorization`/`io`/`execution` and **no `templateId`/`memberTemplateId`**.
- `blueprint-v4.ts:62-76` — `toolBindings[].owner` is the **tool authoring source** (`dsh.subprocess`,
  `dsh.fs`), explicitly *not* a `MemberIdentity`; `memberIoCeilings` is named as the per-Member carrier.
- `blueprint-v4.ts:628-633` — v4 core = v3 core + `toolBindings` (one new family, team-scoped).
- v5 adds **only** `reviewRouting`: `packages/domain/blueprint/src/blueprint-v5.ts:41-50`; its closed
  fields (`:53-73`) include `leaderExceptions[]` keyed by `memberTemplateId` × `tool` — that is a
  **routing exception**, not an authorization. So no per-template tool binding in v4 **or** v5.
- `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3, 4, 5]` (`schema.ts:95`) → v4/v5 are live, not dormant.
- The product's own trial blueprint states it verbatim: `docs/trial/trial-team.v5.yaml:97-99`
  "`toolBindings[]` is Team-scoped by the v4/v5 grammar: it carries NO template association, so both
  bindings apply to every Member's ceiling. That is the narrowest scoping the product allows."

### 1.2 `capabilities.permissions` = 7 tools, 3 lanes, no glob/grep: OBSERVED

- `packages/domain/blueprint/src/schema.ts:483-491` — `PERMISSION_TOOL_NAMES = ['read','read_image',
  'write','edit','lsp','bash','pwsh']` (exactly 7; **no `glob`, no `grep`**).
- `schema.ts:508` `PERMISSION_RESOURCE_KINDS = ['exact','subtree','any']`; `:511-514` closed
  policy/rule field sets (allow/ask/deny three lanes).
- `schema.ts:462-482` — shell class (`bash`/`pwsh`) may only be **tool-level** ask/deny via
  `resource:{kind:'any'}`; a **Member** `allow` shell rule is rejected; a Leader `allow` shell rule
  needs an exec token in the envelope. So "let the tester have shell" cannot be authored as a Member
  permission grant at all — OBSERVED.

### 1.3 "glob/grep can't be gated" — only true of the `permissions` authoring face

- `packages/runtime/src/plugin/vnext/admission.ts:79-89` — `TOOL_AXES` maps `glob: 'fs.read'`,
  `grep: 'fs.read'` (and `read`/`read_image` likewise), `write`/`edit` → `fs.write`,
  `bash`/`pwsh`/`run_code` → `process.exec`.
- `admission.ts:33-34` — "`grep` is NOT a process tool… a search call is admitted on the `fs.read`
  lane", and the per-tool lane is honoured via `perTool` (`:245-256`).
- Consequence: `glob`/`grep` **are** refused by the compiled read lane (e.g. out-of-lane read), they
  simply cannot be *named* in `capabilities.permissions` (7-name closed set). The assertion's
  conclusion is right for the authoring face, wrong as a statement about governance.

### 1.4 Without `toolBindings` not a single shell: OBSERVED (process class only)

- `admission.ts:291-299` — `perTool[tool].authorization === undefined || perTool[tool].execution ===
  undefined` ⇒ `refuse('ADMISSION_EXECUTION_UNAUTHORIZED', 'tool … has no compiled tool-level execution
  authorization (toolBindings[].authorization + execution.executionBoundary)…')`.
- Same code for a boundary outside the closed v4 vocabulary (`:298-299` region, refusal text at
  `:519,528`). The other halves have their own codes: `ADMISSION_EXECUTION_DENIED` (authorization
  `deny`), `ADMISSION_EXECUTOR_UNAVAILABLE` (declared boundary not READY), `ADMISSION_PTC_UNAVAILABLE`
  (`run_code`, product ruling).
- `docs/trial/trial-team.v5.yaml:38-41` and `docs/TRIAL-GUIDE.md:897` state the same: a
  `memberIoCeilings` entry is **not** an execution authorization.

### 1.5 The one possible counterexample — `capabilities.builtinToolDeny`

Per-template **negative** gate, and the only per-template tool-name lever in v3/v4/v5:

- `packages/runtime/src/plugin/vnext/tool-deny-admission.mjs:91-106` — `builtinToolDenyEntries()` reads
  **each template's** `capabilities.builtinToolDeny`.
- `agent-bindings.mjs:2039-2076` — applied **per member session** with
  `partitionBuiltinToolDeny(capabilities.builtinToolDeny, denySurface)` then `tools.restrict({deny})`.
- Fixture proof that the name `bash` is accepted: `packages/runtime/test/t4a-capability-wiring.test.ts:410`
  "`leader: builtinToolDeny [bash] is applied through tools.restrict`".
- **Boundary 1 — only in selective mode**: `agent-bindings.mjs:2012` gates the whole block on
  `capabilities.mode === 'selective'`; a template that authors no `capabilities` gets no deny lane
  (`capabilities?: TemplateCapabilities` is optional, `types.ts:201`; the static reader reports
  `selective` only when capabilities are present, `packages/domain/test/t1-capability-schema.test.ts:652-681`).
- **Boundary 2 — inherited surface only**: `tool-deny-admission.mjs:52-57` + `:175-176` — a name
  registered in the agent's **own scope** is refused as `SCOPE_TOOL` ("preset/agent-scope tool: not
  denyable here"); unknown/not-loaded names are dropped with a warning, never fatal (`:281-298`,
  issue #823).
- **Boundary 3 — ordering vs. the governed realm**: `agent-bindings.mjs:2044-2050` applies the deny
  **before** "ROUTE C … the row's OWN native modules, attached AFTER the deny" (`:2078+`), and the
  governed preset mounts `bash` through the realm lane into the Member's isolated scope
  (`cordis.patch.yml:220-232`). Whether that later mount keeps `bash` masked on a governed Member is
  **UNKNOWN** without a live boot; the `SCOPE_TOOL` rule and the mount ordering both point at "the
  deny may not survive".
- The shipped trial blueprint authors **no `capabilities` block at all** (`docs/trial/trial-team.v5.yaml`
  — no `builtinToolDeny` occurrence), so on that blueprint the Officer's "no shell" rule has **zero
  structural backing** — which is exactly what round 148 measured (§2.3).

**Verdict 1:** HOLDS on the grammar and on the execution-authorization necessity; the "only 3 lanes /
7 tools" part holds for `capabilities.permissions`; "glob/grep can't be gated" is over-broad; "only one
template can have shell" is **not expressible positively**, and the negative lane is plausible but
unproven on a governed Member.

---

## 2. Ask lane per call; `intent` non-authoritative; Officer self-deadlock

### 2.1 Per-call approval: OBSERVED

- `packages/runtime/src/plugin/vnext/admission-port.mjs:151-164` — one ask → one durable
  `ControlService` request, then `awaitControlDecision`; the request is inline
  (`executionCoupling:'inline'`) and is **not** a reusable guard token — the allow is consumed once.
- `admission.ts:305` — ask is only producible from `perTool[tool].authorization === 'ask'` **plus** a
  declared boundary; `capabilities.permissions.ask` alone does not reach the process lane
  (corroborated by `docs/STATUS.md:10`: `ADMISSION_EXECUTION_UNAUTHORIZED: tool "bash" has no compiled
  tool-level execution authorization`, "ask 只在 Team `toolBindings[]` 带 `ask` + `confined-subprocess`
  时可达").
- Round 141 live: `docs/TRIAL-GUIDE.md:1203` / `:897` — one allow then real output, `exit code 0`.
- Product-ruling caveat (not a bug): per-call `ask` for **process** execution is declared
  **unsupported by product ruling** in some rows and stays fail-closed there — `dev/agent-workflow/
  evidence/ute-a1/CAPABILITY-MATRIX-C.md:138` (round 88: "the production ask is `inline`, so after the
  grant the call is still refused with `IO_ASK_REQUIRES_APPROVAL`" — BL-30; round 99 receipt chain;
  SCOPE ruling 2026-11-24: allow/deny only).

### 2.2 `reviewPayload.intent` is a non-authoritative display copy: OBSERVED

- `packages/runtime/src/plugin/vnext/alpha6-ask-case.mjs:378-394` — `reviewPayload: { authorityScope,
  ...(intent === undefined ? {} : { intent }) }`; the decision-bearing fields are the fingerprint,
  `authorityScope`, `operationOwnerTemplateId`, tool owner/name, `authorityGeneration`,
  blueprint hash/revision, `perEffectRequiredAuthorities`.
- `packages/runtime/operation-permission/canonical-operation.ts:845-858` — `buildHumanIntent` is
  best-effort and returns `undefined` on error/unsupported (so its absence cannot change a decision).
- `docs/STATUS.md:10` (#847) — "授权语义零变更：匹配/消费仍只看指纹与 authorityScope，`intent` 不参与任何
  裁决…删改它不改变任何决定"; the approval notification line is literally
  `intent (non-authoritative display copy): …`.

### 2.3 "The Officer must never call shell" / round 148 — in the repo, but historical, not a constraint

- The incident **is recorded**: `dev/agent-workflow/evidence/r148-ship/REPORT.md:173-174` — "A woken
  review-only Officer can loop. With no signing authority it tried `bash`… and produced **4 extra
  asks** in round 1; the loop only ended when the human denied one"; ledger rows `:88-99,:133,:152`
  show the Officer's own `control-request-recorded` legs beside the worker's.
- Also recorded as a product-level lesson: `docs/trial/trial-team.v5.yaml:60-80` (REVISION 3, round
  149) — "Revision 2 relied on an UNENFORCED convention: the ask lane is tool-level, so an Officer that
  reached for a shell would create a NEW approval case on the Leader's leg — i.e. block its own turn
  waiting for the very decision it was woken to make."
- **Code constraint (what actually exists)**: an Officer self-ask is not allowed to be self-decided —
  `packages/runtime/review-router/router.ts:118-123` routes `operationOwnerTemplateId ===
  policy.officerTemplateId` to the **Leader** ("Officer self-ask must route to Leader"), else
  `hold('leader-unavailable', …)`; `packages/runtime/review-authority/evaluator.ts:100`
  `refuse('operation-owner-is-officer', …)`. That is a *routing* rule; it does **not** prevent the
  Officer from *spending its turn* on a new ask. The self-block is a consequence of the **team-scoped**
  ask (§1.1) + inline waiting, i.e. a composition defect, **not** a hard deadlock in code.
- So: "the Officer itself must never call shell" is a **convention** in the shipped trial (persona text,
  `docs/trial/trial-team.v5.yaml:74-80`), and REVISION 3's claim that it is "still enforced by the lanes
  below" is **not** supported by that blueprint (no `builtinToolDeny`, `memberIoCeilings` for the
  Officer allow `@WORKSPACE@` read/write and deny nothing).

**Verdict 2:** per-call ask HOLDS; `intent` non-authority HOLDS; the round-148 "waited on itself, 4
asks" is **OBSERVED historical evidence**, but the statement "must never call shell" is not a code
constraint and is not structurally enforced on the shipped blueprint — it is preventable in principle
via `capabilities.builtinToolDeny: ['bash']` (UNKNOWN on a governed Member, §1.5).

---

## 3. `confined-subprocess`: fresh child per command, cwd/env not retained

### 3.1 Where the claim is true: OBSERVED

- `packages/runtime/team-services/src/subprocess.ts` — confined provider replaces `spawn`: one guard
  decision + one `provider.spawnStreaming(request, …)` **per request** (`:1630`), no bare-spawn
  fallback (`:1378-1396`), and explicitly "a PTY is NOT part of this face" (`:106-107`).
- `packages/runtime/team-services/src/terminal.ts:40-48` — per-command confined child; `cd`/`export` do
  not survive; `:56-63` marks that face **RETIRED FROM PRODUCT PATH (NATIVE-BASH-PRESERVATION,
  2026-11-11)**.
- `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:45-60` — disclosure: "every command is a
  fresh confined child (`cd`/`export` do not survive a call; no interactive stdin)".

### 3.2 Where it is false: the shipped `.48` governed Member `bash` is a persistent PTY

- `packages/runtime/src/plugin/host.ts:2428-2452` — the governed realm provider is constructed with
  **`nativeBashPty: true`**; the comment at `:2445-2452` says "NATIVE-BASH-PRESERVATION (2026-11-11):
  the SHIPPED governed realm carries a persistent PTY".
- `a5sf-governed-realm.mjs:490-504` — when `nativeBashPty === true` the terminal face is returned as
  `{ mode: 'pty', program, memberSessionId, processAuthority }` (else the confined per-command face);
  default `nativeBashPty = false` at `:214`.
- `packages/runtime/team-services/src/install.ts:412-416` — `ptyTerminalSpec` is picked when
  `terminalSpec.mode === 'pty'`; `:607-625` — "the PRODUCT path now selects `mode: 'pty'`", and the
  backend is `backendType: ptyTerminalSpec.backendType ?? 'a5sf-governed-shell'`. The confined terminal
  branch at `:655` is the fallback.
- `packages/runtime/team-services/src/terminal-pty.ts:1-40` — the governed PTY face exists precisely
  because the host PTY "already keeps state; what it lacks is a Member ceiling"; sessions are per owner
  session, revision-gated (`:30-33`), disposed together (`:544-549`).
- `cordis.patch.yml:220-239` — "`bash` KEEPS its name. Round 76 mounts the HOST's own PERSISTENT
  definition (`@deepseek-ai/dsh-tool-bash-persistent`)… its `backendType: a5sf-governed-shell` names
  the Member-bound PTY face… **cwd/env/background state now survives across calls**." The one-shot row
  is the surface baseline only; "a governed Member never executes it".
- Corroborating live evidence: `dev/agent-workflow/evidence/a5sf-pty-devlive/README.md:19,31` and
  `RUNS.md:34` — one Member, several `bash` calls, **one** PTY/one shell process, `export`/`cd` state
  survives; a second Member gets its own `pty-2`. (That record predates the governed mount; round 76
  in `CAPABILITY-MATRIX-C.md:138` re-proves persistence *with* a `toolBindings[]` shell entry: "a SECOND
  turn reuses the SAME shell and reads it back".)

### 3.3 The repo contradicts itself → user-visible documentation defect

- `docs/trial/trial-team.v5.yaml:46-49` — "`confined-subprocess` is the ONLY boundary that gives the
  command an OS-confined executor; the command is **a fresh confined child (no persistent shell, no
  interactive stdin)**".
- `docs/TRIAL-GUIDE.md:897` and `:1203` — "受治 preset 的 `bash` 是受限面，每条命令一个 fresh confined
  child（cwd/env 不跨调用保留）——这是文档化的差别，不是 bug".
- These two are the shipped trial's own documents and they describe the *pre-2026-11-11* face that
  `terminal.ts:56-63` marks RETIRED. The code (`host.ts:2452` → `{mode:'pty'}` → `install.ts:607-625`)
  and `cordis.patch.yml:239` say the opposite.

**Verdict 3:** the assertion is a correct description of the `confined-subprocess` **executor class /
subprocess face**, and **wrong as a description of the shipped governed Member's `bash`**, which is a
persistent governed PTY where cwd/env survive. Residual UNKNOWN: whether the round-99 process-exec
receipt path (checked at the governed spawn point, `subprocess.ts:1496-1510`) forces the one-shot face
per call on a live host — the code contains both faces in the same realm and only a live run settles
which one serves a given `bash` call. This is the single highest-value item to test live.

---

## 4. "Without declaring `dsh.fs/write` you cannot write files at all"

### 4.1 The product assertion itself: OBSERVED (as authored intent)

- `docs/trial/trial-team.v5.yaml:53-58` — "Declaring the file writer is what makes the write lane
  executable at all on a governed Member; the write itself executes through the Member's confined fs
  guard".
- Mechanism is **mount**-level, not admission-level: `packages/runtime/src/plugin/vnext/realm-lane.mjs`
  partitions native tool modules across the ToolBinding realms the realm mounted (`:44-49` explains the
  measured defect `SERVICE_MOUNT_FAILED: native tool module … registered UNCOVERED name(s) ["write"]`);
  a binding realm owns exactly the tool name after the `/` in its identity (`:95-115`), and a denied
  binding is dropped rather than fatal (R170, `:66-74`).

### 4.2 But admission does NOT require the `dsh.fs/write` ToolBinding

- `admission.ts:411-421` — the only precondition is a **binding** for the agent (a bound Member always
  has one); then `write` resolves to axis `fs.write` (`:83-84`) and the lane is answered by
  `perTool[tool] ?? binding.write` (`:245-256`).
- The fs axis **ignores** the tool-level `authorization`: `docs/STATUS.md:10` — "出厂 `dsh.fs/write` 是
  `authorization: allow`，**fs 轴不读 tool 级授权**"; `docs/trial/TRIAL-REPORT.md:152` (W1-F3) — the file
  ask never fired for exactly that reason.
- So a missing `dsh.fs/write` declaration does **not** produce an `ADMISSION_*` code. The realistic
  failure modes are mount-time (`SERVICE_MOUNT_FAILED`-class / tool not mounted at all → the host's
  `UNKNOWN_TOOL`). Which one a governed Member actually reports is **UNKNOWN** without a live boot.

**Verdict 4:** directionally true for the governed realm (the realm mounts a tool family only where the
blueprint declares it), but the stated mechanism ("no write at all", implying an admission refusal) is
not what the code shows, and no typed "missing `dsh.fs/write`" error code was found.

---

## 5. Feasibility: "only one template gets a shell"

| Candidate field | Per-template? | Grants/removes shell? | Code anchor | Verdict |
| --- | --- | --- | --- | --- |
| `toolBindings[].authorization: allow` (+ `executionBoundary`) | **No** — one array for the whole document | Grants execution to **every** Member | `blueprint-v4.ts:204`, `:99`; `admission.ts:291-305` | Cannot separate templates |
| `capabilities.permissions` (allow/ask/deny) | Yes | **Cannot grant** a Member shell: Member `allow` shell rule is rejected; 7-name closed set has no process grant that yields execution | `schema.ts:462-491`; `admission.ts:305` | Not a lever for granting |
| `capabilities.builtinToolDeny: ['bash']` | **Yes** | Removes the name from the post-deny surface (fixture-proven for `bash`) | `tool-deny-admission.mjs:91-106`; `agent-bindings.mjs:2039-2076`; `t4a-capability-wiring.test.ts:410` | **Best candidate**, but: selective mode only; inherited surface only (`SCOPE_TOOL`); applied before the realm mount → effectiveness on a **governed** Member UNKNOWN; shipped trial does not use it |
| `memberIoCeilings[].io` | Yes | **No** — pure I/O ceiling; does not remove a tool, does not authorize execution | `blueprint-v4.ts:62-76`; `docs/trial/trial-team.v5.yaml:38-41` | Not a lever |
| `teamEnvelope` / `memberEnvelopes` | Yes | **No** — team-tool verbs only (`assign-task`, `resolve-control`, …) | `docs/trial/trial-team.v5.yaml:190-209` | Not a lever |
| v5 `reviewRouting.leaderExceptions` | Yes (`memberTemplateId` × `tool`) | **No** — routing only, never authorization | `blueprint-v5.ts:53-73` | Not a lever |

**Conclusion:** the current v4/v5 syntax **cannot express** "template X may run a shell, template Y may
not" as a *positive* per-template authorization — `toolBindings` is document-scoped by construction. The
only structural approximation is the **negative** per-template deny (`capabilities.builtinToolDeny:
['bash']`), and it is (a) unused by the shipped trial blueprint, (b) only active when the template
authors `capabilities` (selective mode), and (c) unproven on a governed Member because the governed realm
mounts `bash` into the agent's own scope *after* the deny. A guaranteed separation today requires
**different presets/profiles** (e.g. a preset without the bash row), not one blueprint.

---

## 6. Suggested issue titles (Chinese; **no issue opened**)

1. **「受治 Member 的 `bash` 是持久 PTY，但 TRIAL-GUIDE 与 trial 蓝图注释仍写"每条命令一个 fresh 受限子进程、cwd/env 不跨调用保留"」**
   影响：读者据此判断 shell 的隔离与残留语义，而实际 cwd/env/后台状态跨调用存活，安全边界描述与实际相反。
2. **「v4/v5 无法表达"只有某个模板能用 shell"：`toolBindings` 团队级，`builtinToolDeny` 对受治成员是否生效未证」**
   影响：Officer 的"不得调用 shell"只能靠 persona，round 148/149 实测该约定被打破并导致自锁。
3. **「Officer 自锁：工具级 ask 全团队共享，审批者的 shell 调用会给自己新增一条 Leader-leg ask 并阻塞本轮」**
   影响：被唤醒的审批者可能在等自己刚制造出来的审批，成员任务整轮不执行（round 148 实测 4 条多余 ask，仅人工 deny 终止）。

Optional 4th (docs-internal, lower severity): 「REVISION 3 声称 Officer 的"无 shell/无文件工具"由 lanes 强制，但出厂蓝图既无 `builtinToolDeny`，Officer 的 `memberIoCeilings` 也不 deny 任何东西」.

---

## 7. What was NOT verified (no live run in this pass)

- Which face actually serves a `bash` call on a live `.48` governed Member (PTY vs confined subprocess) — code supports PTY; round-99 receipt path suggests the confined spawn point. **Needs a live boot.**
- Whether `capabilities.builtinToolDeny: ['bash']` survives the governed realm's own-scope mount (`SCOPE_TOOL` risk) — **needs a live boot**.
- The exact error a governed Member returns for a `write` when `dsh.fs/write` is not declared — **needs a live boot**.
