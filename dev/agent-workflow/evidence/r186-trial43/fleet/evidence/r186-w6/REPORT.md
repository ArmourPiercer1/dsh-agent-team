# r186-w6 — world trial report (trial.43)

- world: `r186-w6`
- trial tag: `v0.3.0-trial.43` / plugin `dsh-agent-team@0.3.0-trial.43`
- host: DSH `0.2.0-rc.2`, port `3275`
- DSH_HOME: `.worktrees/vnext-a1-cut/tests/homes/r186-w6`
- operator: single tester (subagent `r186-t6`), no browser/bsk, HTTP-only
- evidence dir: `.worktrees/vnext-a1-cut/.artifacts/r186/fleet/evidence/r186-w6/`
- window: first host boot ~10:16Z, probe work 10:20Z–10:37Z, server timestamps 2026-12-06T10:3xZ

Verdicts: **A PASS · B PASS · C PASS (code-shape caveat) · D PASS · E PASS · F see §F**

---

## 0. Method and deviations (read this before the probes)

All quotes below are raw bytes from saved response files. Files written by the
`*_http` helpers end with a trailing `HTTP:<status>` line; that line is part of
the raw file on purpose. Token/API key never printed or stored; the cookie jar
lives only in `/tmp` and is recreated per shell call.

Deviations forced by the shipped host, disclosed rather than hidden:

1. **`session/events` does not exist on this host.** `POST /api/session/events`,
   `/api/session/state`, `/api/session/wait` all return HTTP 404 `not found`
   (`A-method-sweep.txt`). Real read API is `session/page` with
   `args.request = {address:{kind:"session",sessionId}, throughSeq, maxMessages}`;
   `throughSeq` must not exceed the cursor, obtainable from `session/list`
   `projections.asOfSeq`. All "records" evidence below is `session/page`.
2. **Bogus root id `session-`.** My first `team.create` used `uuidgen`, which is
   not installed in the test shell, so `ROOT=session-$(uuidgen)` collapsed to
   the literal string `session-`. `team.create` **accepted it** (no id-shape
   validation) and that root is still in `workspace.json` / `team.listRoots`.
   It is a tester artifact, not a product-created team; the real roots are
   `session-f70e…` (B), `session-3cfcac76…` (E) and the C/D roots. Root-id
   laxity is noted as an observation, not scored.
3. **E command byte deviation.** The delegation prompt I authored reads
   `echo hello -` (ASCII hyphen, not the intended `echo hello`); `E-leader-prompt-body.json`
   shows the hyphen in my own request body, so this is a probe-authoring
   mistake, not a mangling by DSH. Real stdout was `hello -`, exit 0. The
   approval/execution mechanism is what E scores; the byte mismatch is
   disclosed here.
4. `catalog.get` takes `blueprintRevision` (not `revision`); `agentPresets/read`
   takes `agentPreset`. Both discovered from live 400s.
5. `member.create` requires `payload.label` and a human caller whose `humanId`
   is an owned root session id (`humanId:"probe"` is rejected as a spoofed
   principal: `TEAM_REMOTE_PRINCIPAL_INVALID`, "not an owned root").

---

## A. New team root attribution + visibility across host restart — **PASS**

Root created over `/team-remote/team.create` with blueprint `trial-team` rev 4.
Raw:

- `A-team-create.json` — `result.value.data` contains the new
  `teamSessionId: session-…` and the bound workspace.
- `A-workspace-after-create.json` — the new session id is present in
  `storages/workspace.json` `sessionIds` immediately after create (no restart
  needed).
- `A-list-roots.json` — `team.listRoots` returns the root with
  `defaultWorkspace` = `…/tests/homes/r186-w6/trial-workspace` and `live:true`.
- `A-root-page.json` — `session/page` on the fresh root returns the three
  config events in order:
  `seq=0 permission/preset {"preset":"workspace-write"}`,
  `seq=1 sandbox/mode {"mode":"workspace-write"}`,
  `seq=2 approval/policy {"policy":"ask"}`.

Host was then killed and rebooted (`host-2.log`). After restart, with no
re-create: `A-workspace-after-restart.json`, `A-list-roots-restart.json`,
`A-root-page-restart.json` still show the same root, same workspace, same three
events, `live:true`. Attribution therefore survives restart.

No browser/bsk, so this is API-level visibility only — not a claim about what a
GUI would render.

## B. Running member sees `[team-perm-changed` after `override.mutatePermission` — **PASS**

Timeline in `B-timeline.txt`; raw files below.

1. Worker member created (`B-member-create.json`), prompted into a long-running
   turn; at mutation time `session/list` reports it `running=true, asOfSeq=37`
   (`B-running-at-change.json`).
2. First `override.mutatePermission` (v7) with a bash `echo probe` allow rule
   returns the expected proposal gate, raw:
   `{"changed":false,"reason":"mutation-proposal-pending"}` (`B-mutate-1.json`).
   `intervention.list` then shows `int-case-0kkazhv1poci421gu1vd11wx`
   (`ctrl-0r3nm3d12rve061tzdd03135`, `carrierKind:"envelope-mutation"`) —
   `B-interventions-1.json`.
3. `intervention.act allow` → `{"outcome":"decided"}` (B-intervention-act.json).
   Resending the identical body with a fresh `mutationId` →
   `{"changed":true}` (`B-mutate-3.json`).
4. While still running, `session/page` on the child session shows the change
   delivered as an inbox splice **and** a user message:
   - `seq=37 agent/inbox/spliced target="next-step"` containing
     `[team-perm-changed team=session-f70e89e4-d28b-4980-9fc6-87915df3a321 instance=inst-1qf7kqz0u0t2 generation=1]`
     (`B-child-page-after-change.json`, full text in
     `B-child-records-after-change.txt`);
   - `seq=42 user/message` with the same text.
   The splice lands at `next-step`, i.e. the running turn is interrupted rather
   than waiting for the next turn. This is the probe's required behavior.

## C. Ask lane without a ceiling lane is refused, not silently executed — **PASS (caveat)**

Fixture `C-ask-unenforceable.yaml` (`r186.ask.unenforceable` rev 1): worker
template asks for `write` on exact `/work/report.md`, while
`memberIoCeilings[0].io.write` is `restricted allow ["/work"]` — i.e. the
ceiling grants exactly what the template asks a human to decide.

Expected by design: compile fails at member create (the realm plan compiles
there), not at team.create. Observed:

1. `catalog.get` 200 — the blueprint *loads* (`C-catalog-get.json`); the check
   is not a catalog-time check.
2. `team.create` 200 — team object created (`C-team-create.json`); expected
   half.
3. `member.create` (v9) **rejected** — `C03-member-create.json`, full message
   in `C03-message.txt`:

   ```
   activation: child-session creation failed for member 'inst-0ns5cc00yfos': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.
   ```

   This is readable, names the member, template, tool, exact locator, the
   contradictory ceiling and the authoring fix.
4. Nothing was executed and nothing leaked: `/work/report.md` does not exist;
   the team projection after the failure contains only `inst-leader`
   (`C-get-projection.json`); `intervention.list` is `[]`
   (`C-interventions.json`).

**Caveat (code shape).** The outer error code is
`TEAM_RUNTIME_DURABLE_WRITE_FAILED`, not `TEAM_RUNTIME_COMPATIBILITY_BLOCKED`,
and `MEMBER_ASK_UNENFORCEABLE` exists only inside the message string — there is
no structured `code` field carrying it (`result.error.details.cause` is
`{contractVersion, endpoint, method, reason, requestToken}`). Nothing failed to
be written; the realm compile refused. An operator who classifies by code will
misread this as a storage failure. Verdict is PASS on the required behavior
(readable refusal, no silent write), with this taxonomy defect reported.

## D. Ask without `request-control` in the envelope is rejected at catalog load — **PASS**

Fixture `D-ask-without-control.yaml` (`r186.ask.without.control` rev 1):
worker asks for `write` but `memberEnvelopes[0].envelope.allow` has only
`send-message,report-progress` (no `request-control`).

`catalog.get` **rejected** `TEAM_BLUEPRINT_SOURCE_INVALID`, and the required
cause is present byte-for-byte (`D-catalog-get.json`,
`jq '.result.error.details.cause.details'`):

```json
{
  "code": "MEMBER_ASK_WITHOUT_CONTROL",
  "reason": "member-ask-without-control",
  "path": "$.memberEnvelopes[0].envelope.allow",
  "templateId": "worker",
  "askTools": ["write"],
  "domainCode": "MALFORMED_DTO"
}
```

The message names the missing `request-control` operation and the authoring
fix. `team.create` with the same blueprint id/revision is also rejected with
`TEAM_BLUEPRINT_SOURCE_INVALID` and the same nested
`MEMBER_ASK_WITHOUT_CONTROL` cause (`D-team-create.json`), so the failure also
holds on the team-create entry point, not only on the catalog read.

## E. Shipped `trial-team` rev 4 end-to-end approval flow + presets — **PASS**

### E1 — bash approval flow (real execution, no residue)

Fresh trial-team root `session-3cfcac76-a6d2-4608-b7a4-9656ca13923e`
(`E-root-id.txt`). Leader (prompt body saved as `E-leader-prompt-body.json`)
created officer + worker, delegated one work unit; the worker asked for
`bash`; the Officer was woken, listed pending control, resolved allow; the
worker actually executed; the team settled.

Ordered ledger facts (`E-ledger.json`; readable dump
`E-ledger-facts.txt`, `total=10`, sequences 14–23, no gaps):

| seq | fact | time | key payload |
| --- | --- | --- | --- |
| 14 | provision-member-instance | 10:32:19.017 | Officer `inst-1tqp6xb0ndyt` |
| 15 | provision-member-instance | 10:32:49.572 | worker `inst-04c6i1r1xt9v` |
| 16 | team-work-admitted | 10:32:53.668 | delegate, child `session-team-child-2c81…`, prompt "Run this exact bash command with the bash tool: echo hello - …" |
| 17 | activity-interval-opened | 10:32:53.679 | `correlation=r186-w6-delegate-worker-1` |
| 18 | control-request-recorded | 10:32:55.389 | `requestId=ctrl-0bpvn8k0gz6yl707db5py13q`, `kind=leader-approval`, `actionName=admission-ask`, `operationToolName=bash`, fingerprint `sha256:f004255a…` |
| 19 | team-review-wake-routed | 10:32:55.405 | to officer session `session-team-child-0bd8…` |
| 20 | team-review-wake-delivered | 10:32:55.426 | delivered to `inst-1tqp6xb0ndyt` |
| 21 | control-decision-recorded | 10:33:00.169 | `decision:"allow"`, decider officer instance, note "one-shot bash exec admission, scope bounded to the exact operation fingerprint" |
| 22 | activity-interval-closed | 10:33:01.850 | `progress:"completed"` |
| 23 | member-lifecycle-changed | 10:33:01.875 | worker `RUNNING → SETTLED`, `workOutcome:"settled"`, memberResult body reports `hello -` |

Officer records (`E-officer-records.txt`, collected from officer child session
`session-team-child-0bd8bb0c837323d9cbdc42aeddb79351`) show the chain from the
member side:

- `seq=3 agent/inbox/spliced` `[team-review-wake wakeId=review-wake:session-3cfc…:inst-1tqp6xb0ndyt:1:…]`
- `seq=16 tool/call team_list_pending_control` →
  `seq=17 tool/result` raw starts
  `{"status":"pending-control-listed",…"requestId":"ctrl-0bpvn8k0gz6yl707db5py13q",…"toolName":"bash","operationFingerprint":"sha256:f004255a…","reviewAuthority":"leader",…,"count":1,"truncated":false}`
- `seq=22 tool/call team_resolve_control` (requestToken `officer-allow-ctrl-0bpv…`) →
  `seq=23 tool/result` raw starts
  `{"status":"control-resolved","decision":{"requestId":"ctrl-0bpvn8k0gz6yl707db5py13q","decision":"allow",…,"decisionSequence":21,…"reviewCapability":{"source":"blueprint-officer","entry":"allow","effectiveReviewAuthority":"leader",…}}}`

Worker records (`E-worker-records.txt`, session
`session-team-child-2c818184dbea554999c0b72b1dc9e912`): `seq=20 tool/call`
`{"command": "echo hello -"}`, `seq=21 tool/result` text
`hello -\n[Command finished…` (real subprocess output, exit 0), `seq=25`
assistant reply reporting the stdout. The execution happened after
`decisionSequence=21` and before the interval close, i.e. the hold was honored
before the command ran — the tool call did not race the approval.

Residue check: `intervention.list` for this root after settle is `[]`
(`E-interventions-latest.json`); the ledger has no `PREPARED`/half-open
operation fact and no orphan interval (`nextAfterSequence` absent); the
projection (`E-projection-latest.json`) has only leader/officer/worker and the
worker is settled. Nothing pending, nothing stuck.

### E2 — `agentPresets/list` and both team presets

`E2-agentpresets-list.json` returns ids in this order:
`standard, ptc, minimal, cordis, a5sf-governed-member, team-standard, team-cordis`.
`agentPresets/read` for `team-standard` and `team-cordis`
(`E2-agentpresets-read-team-standard.json`, `…-team-cordis.json`) both return
long, real YAML documents (not placeholders/empty stubs). Both shipped layouts
are content-bearing on this build.

## F. Honesty self-check

- **What I did not verify.** No real browser, no bsk, no GUI screenshot: every
  "visible" claim above is API/state-level (`workspace.json`, `team.listRoots`,
  `session/page`). I cannot say the Web GUI renders any of it. I never opened
  `:3080` and never touched `~/.dsh` / `~/.bsk` / other worlds / tracked files /
  git.
- **What is my artifact, not the product's.** The literal `session-` root in
  `workspace.json` and `team.listRoots` is from my missing-`uuidgen` mistake;
  the `echo hello -` (extra hyphen) is in my own delegation prompt. Both are
  disclosed in §0 and should not be read as product-created state.
- **What I could not test on this host.** `session/events` / `session/state` /
  `session/wait` are absent (404) on host 0.2.0-rc.2, so the brief's exact
  event-read vocabulary was substituted with `session/page`; conclusions about
  "records" are therefore about the page API. B's "running member sees it" was
  checked while `running=true, asOfSeq=37` at mutation and the splice target was
  `next-step`; I did not prove an in-flight model turn was interrupted at a
  token boundary (no such instrumentation available).
- **Scoring caveats I am not hiding.** C passes on behavior but its outer code
  (`TEAM_RUNTIME_DURABLE_WRITE_FAILED`) is the wrong taxonomy and
  `MEMBER_ASK_UNENFORCEABLE` is only in the message; D and C failure paths were
  single-shot, not repeated under load; E ran exactly once (no flake sample);
  the C/D/E fixtures are mine, not part of the shipped catalog.
- **Time discipline.** A, B, E1 each concluded in their allotted window; C was
  extended by one step on the lead's instruction (team.create success is
  expected there). No probe was abandoned as UNKNOWN except the host's absent
  event API, which is recorded as a method deviation rather than a probe.
- **No praise, no "GUI is fixed" claim.** This report asserts only the raw
  bytes above.

---

## G. Shutdown and port state

- Listener before kill (`ss-before-shutdown.txt`): `LISTEN 0 511 127.0.0.1:3275`
  at `2026-12-06T10:39:23Z`.
- Host managed background job was killed (`job_kill bash-31f8c4392b6f44ca`).
- After kill, `curl -m 5 http://127.0.0.1:3275/` returned **`000`**
  (`port-after.txt`, one byte plus newline) and `ss -ltn | grep 3275` produced
  no output (`ssh-now.txt` is empty). The world's port is released; no process
  from this probe is left listening.
- Note: the boot log shows the host reviving my bogus literal root
  (`ISSUE #826: revived durable Team root 'session-' in-process`), i.e. the
  id-shape laxity is durable across restarts. Tester artifact, disclosed in §0.
