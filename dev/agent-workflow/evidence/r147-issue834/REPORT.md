# R147 — issue #834: post-creation feedback that outlives the panel (partial mitigation)

- Round: 147 · branch `vnext/a1-cut` · worktree `.worktrees/vnext-a1-cut`
- Date: 2026-12-05 (+08) / 2026-12-04T23:30Z live check
- Tag: `v0.3.0-trial.19` (product bytes changed: `packages/client` + composition bundle + version)
- Scope: `packages/client` only — **no** upstream patch, **no** runtime change; `CORE PATCH BUDGET = 0`

## 0. What was wrong and what this round does

Issue #834 (found in round 145): the creation feedback lives only inside the creation modal/overlay —
once it closes, the only trace left is the dock badge `团队 N 运行中`. R145 recorded the candidate fix:
the host's documented business-notification seam `conversation.input.for(actx).notify` (already used by
the #832 dock hint).

This round threads that seam through the creation path:

| File | Change |
| --- | --- |
| `packages/client/src/ui/TeamCreationPanel.tsx` | new optional prop `announceCreatedTeam?: (teamSessionId: string) => void`, called **exactly once per terminal success** — after the Root opens (two-stage flow: after the deferred initial work settles) and after the projection pull; also on the `handoff.create` `completed` / `completed-without-handoff` branch |
| `packages/client/src/ui/TeamView.tsx` | `TeamViewCreationFace.announceCreatedTeam?` + pass-through to the zero-state panel |
| `packages/client/src/ui/NewTeamEntry.tsx` | injected-face member + pass-through to the sidebar-overlay panel |
| `packages/client/src/plugin/team-mount-core.ts` | `announceCreatedTeam(sessionId)`: resolves `ctx.sessions.binding?.(id)?.ctx ?? ctx.sessions.scope?.(id)`, takes `actx.get('conversation')`, calls `input.for(actx).notify('info', t('intent.createdNotice'))`; when the just-created root is not in the client list yet it does **one** `sessions.refresh()` + retry (same robust-open rationale as the creation-path open); never throws, never emits a carrier RPC |
| `packages/client/src/ui/locales.ts` | key `intent.createdNotice` (zh/en) |
| `packages/client/test/team-creation-panel.client.spec.tsx` | success arm asserts the notice is addressed to the created root id exactly once; new negative arm asserts **no** notice on a typed create failure |
| `packages/client/test/client-plugin-mount.test.ts` | two mount arms: the notice reaches the addressed session via the notice seam with no carrier call; a missing scope degrades to a silent no-throw |

Notice text (zh): `团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。`

## 1. Unit / type gates

```
pnpm --filter @dsh-agent-team/client run typecheck   -> clean (tsc -p tsconfig.json)
vitest run test/team-creation-panel.client.spec.tsx test/client-plugin-mount.test.ts
  -> 2 files passed · 74 tests passed
```

`pnpm --filter @dsh-agent-team/client run build` + `node scripts/build-client-composition.mjs …` rebuilt
`packages/client/composition-shim/client-bundle.js` (1,344,140 B). The bundle is tracked and must ship in the
same commit (that omission failed the first gate in round 145).

## 2. Live check on the running world (hot-swap, disclosed scratch method)

World `tests/homes/r146-ship` (port 3188, `.17` installed) was still running. To avoid re-installing, the
rebuilt `client-bundle.js` was **copied** into
`tests/homes/r146-ship/profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim/`
and the page was reloaded. This is the same disclosed scratch technique as round 141 (rsync of built
artifacts into an installed bundle) — **not** a product install path; the from-zero verification of the
tagged bundle belongs to the next round.

Flow (browser-skill, one scope, real UI): sidebar `新建团队` → blueprint `trial-team` → compatibility
`✓ 就绪` → `创建团队` → overlay closes → the new root session opens.

Measured (VOM, `vom/20-after-create.txt`, +8 s after the click):

```
status "团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。"
@e77 button "团队 1 运行中"
```

So the notice appears **after** the modal is gone, inside the newly created session — which is exactly what
#834 asks for at this level. Durable state confirms a real creation, not a UI illusion
(`durable-after-create.txt`):

```
team_sessions: team-root | session-af84611d-… | session-2f8e057b-4d85-4af2-b579-a2e5185d68f5
2026-12-04T23:30:04.280Z  provision-member-instance  inst-0dct0lf1554z  label "Officer"
                          rootSessionId session-2f8e057b-…  templateId "officer"
```

`vom/10-dialog-ready.txt` is the pre-create frame (`✓ 就绪` + enabled `创建团队`),
`vom/30-reload-notice.txt` is the same page after a reload.

## 3. Honest limits — #834 stays OPEN

1. **The notice is transient.** After a full page reload it is gone (`vom/30-reload-notice.txt` has no
   `团队已创建`). It is a business notification, not a durable transcript line; making it durable would be a
   different change (a stored message/ledger-backed activity), out of this round's scope.
2. **It is post-create feedback, not in-progress feedback.** #834 also complains that creation progress
   ("正在创建…" / stages) is only visible while the panel is mounted. That part is unchanged.
3. **Live check used a hot-swapped bundle.** The from-zero install of `.19` and the same flow on it are the
   next round's obligation; do not read this evidence as "the installed tag does this".
4. The new root session opened **without a workspace** ("选择一个工作区开始"), which is pre-existing
   creation-path behaviour, unrelated to this change.

## 4. Files

| File | Content |
| --- | --- |
| `vom/10-dialog-ready.txt` | dialog with `✓ 就绪` and the enabled create button |
| `vom/20-after-create.txt` | after the overlay closed: the notice in the new root session + `团队 1 运行中` |
| `vom/30-reload-notice.txt` | after a page reload — the notice is gone (transient, disclosed) |
| `vom/30-after-create.png` | screenshot of the after-create frame |
| `durable-after-create.txt` | `team_domain.json` excerpt: new team session + auto Officer + last ledger facts |
