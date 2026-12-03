# Host drift table — 0.2.2-rc.5 → 0.2.3-alpha.3 (round 129)

Every row was MEASURED against the two pinned trees (`tests/deepseek-harness-next`,
`tests/deepseek-harness-alpha`), not inferred from a changelog. "Product impact" names the
production module changed, or states why nothing had to change. The product never sniffs a
version: each row is resolved by a PUBLIC CAPABILITY probe (method presence, declared
`inject`, exported symbol), so rc.2/rc.5 keep their old path byte-for-byte.

| # | surface | rc.5 (public shape) | alpha.3 (public shape) | product impact |
| --- | --- | --- | --- | --- |
| 1 | tools dispatch selection | `tools.setExecutor(executor)`, `tools.selectExecutor(scope)`, `ToolExecutorUnavailableError` | `tools.setRoot(registry)`, `tools.getAll(scope)`, `ToolRegistryUnavailableError` (`TOOL_REGISTRY_UNAVAILABLE`); `setExecutor`/`selectExecutor` GONE | CHANGED `packages/runtime/src/plugin/vnext/tool-executor-mount.mjs`: `hostToolDispatchShape` probes `setRoot` first → `'registry-root-mount'`; `selectedToolExecutorOrNull` alpha arm reads `getAll(agent)` and maps the registry-unavailable error to `null`; `mountHostToolExecutor` mounts `@deepseek-ai/dsh-tool-registry-native` for that shape. |
| 2 | native dispatch package | `@deepseek-ai/dsh-tool-executor-native` (executor plugin) | package REMOVED; `@deepseek-ai/dsh-tool-registry-native` (+ `@deepseek-ai/dsh-tool-registry-ptc` whose `PtcToolRegistry` also exposes the `run_code` transport as a registry entry) | CHANGED same module: `HOST_TOOL_REGISTRY_SPECIFIER` constant; typed refusals unchanged (`TOOL_EXECUTOR_UNAVAILABLE` names the missing capability, never emulates a removed API). |
| 3 | batch dispatch input | `{ toolSet, calls, signal, agent, … }` | `{ calls, signal, agent, toolStep?, maxParallelToolCalls?, log? }` (`toolSet` GONE); result `{ results:[{callId,result}], additionalContexts, concluded }` UNCHANGED | NO product change: the product builds the batch from the selected executor/root and never passes `toolSet` (`grep -r toolSet packages/*/src` is empty). Verified by ADM-64…ADM-77 on alpha. |
| 4 | model-visible tool surface | `tools.schemas(scope)` | `tools.schemas` GONE; the host's own prompt projection reads `tools.getAll(scope)` | CHANGED: new `packages/runtime/src/plugin/vnext/tool-surface.mjs` (`toolSurfaceNames`) probes `schemas` then `getAll`; consumed by `mount.ts`, `mcp-witness-lane.mjs`, `realm-lane.mjs`, `a5sf-realm-row.mjs`. |
| 5 | `@deepseek-ai/dsh-tools` subpaths | includes `./presentation` | `./presentation` export REMOVED | NO product change: no product module imports any `@deepseek-ai/dsh-tools/*` subpath (only `@deepseek-ai/dsh-tools` root). |
| 6 | cordis root context | `ctx.root` (plain getter) | plain `ctx.root` REMOVED; root reachable only as `Symbol.for('cordis.root')` / static `Context.root` | CHANGED: new `packages/runtime/src/plugin/vnext/context-root.mjs` (`rootContextOf`, symbol first, `ctx.root` fallback); `mount.ts` (two `internal/plugin` listeners) and `mcp-witness-lane.mjs` now read through it. |
| 7 | `tools.register` receiver | called on `{ layers, ctx }` receiver built by the router | `register()` calls `this.read(...)`; a hand-built `{layers,ctx}` receiver throws `this.read is not a function` (`packages/core/tools/lib/index.js:476`) | CHANGED `packages/runtime/team-services/src/mount.ts`: `routedServiceReceiver()` delegates to the real service via `Object.create(real)` + `Object.defineProperty` overrides, applied with `Reflect.apply(realRegister, …)`. |
| 8 | registry inclusion | `tools.include` absent | `tools.include(registry)` is the public inclusion path (unscoped entries of a provider registry) | NO product change: the product registers definitions directly; inclusion is only used by the host's own `tool-web`/`tool-fs-search` module composition, which the product does not mount. |
| 9 | `SystemPrompt` inject | no static `inject` | `static inject = ['sessionProjections']`; without the host registry the plugin stays DEFERRED (no `systemPrompt`, no `tools`) | NO product change (the boot composition provides it). TEST-WORLD change only: `tests/world-factory/a5sf-native-route-c.test.mjs` mounts `@deepseek-ai/dsh-session-projection` when the plugin DECLARES that inject. |
| 10 | `tool-web` gating | registers unconditionally | declares `inject: [... 'agents']`; at apply time enumerates `ctx.agents.list()` and gates `web_fetch`/`web_search` per agent on `ctx.web.fetchReady(provider)`/`searchReady(provider)` (`agent.model.current()?.provider`, selection failure counts as ready) | NO product change (product does not mount tool-web). TEST-WORLD change only: the B-ladder world provides an `agents` service whose `list()` returns every scope key it created, each with `model.current()`. |
| 11 | subagents | `capacityOf` absent; `selectModel*` absent | ADDITIVE: `capacityOf(caller)`, `selectModel(...)`, `selectModelByUser(request, signal)` | NO change needed — additive; product's drain/continuation path calls only pre-existing members (exercised by the rc.5-shaped suites on alpha). |
| 12 | session / cancel | `SessionForkError` defined in `core/session/src/index.ts` | moved to `fork-error.ts`, re-exported with `SessionForkErrorCode`; validation helpers exported | NO change needed — product imports `Session`, `SessionId` (unchanged) and uses `AbortSignal` for cancellation; no `SessionForkError` import. |
| 13 | terminal / PTY | 6 exports | IDENTICAL 6 exports | NO change needed. |
| 14 | agent preset | `Agent` service, preset resolution | ADDITIVE `SessionOrigin`/`parentSource` on the agent/session origin | NO change needed — additive; preset restriction suites unchanged. |
| 15 | plugin manager | `ui-settings-plugin-*`/plugin manager surfaces | UI plugin manager surfaces reorganized (UI packages only) | NO change needed — no product module reads the plugin manager. |
| 16 | model routing | — | product reads model/provider only through `agent.model.current()` in test doubles | NO change needed — the product itself does not select models. |
| 17 | composition patcher answer (`applyEntryPatches`) | returns the composed `EntryOptions[]` | returns `{ data: EntryOptions[], index: PatchIndex }` (the SAME tree plus the ownership index the pass builds); `routeJournal` added | CHANGED `packages/runtime/team-services/src/manifest.ts`: `patchedTree(result)` accepts the bare list or the `{data}` tree by its VALUE (`Array.isArray`) and THROWS a typed `TypeError` for anything else, so a shape change can never compose an empty tree. Measured: alpha.3 boot composition threw `rows is not iterable` before the change (spill/provider composition suites). |
| 18 | named-route authentication | `webServer.register(route)` has no auth rule; every route is reachable | every route defaults to `required` and answers 401 to a request without a live Peer; `auth: 'anonymous' \| 'required' \| 'deny'` is the public rule (function form also accepted) | CHANGED `packages/tools/harness/plugin.mjs`: the six `/__p6t6/*` rows declare `auth: 'anonymous'` (loopback harness observability; the field is ignored by rc.2/rc.5). Measured: d2's cookie-less boot probe timed out 120 s with six healthy hosts and reported "the World host never became healthy"; after the declaration the same driver is **PASS 2/2 agreeing**. |
| 19 | deny-name validation (`tools.restrict`) | unknown `deny` names are refused (`deny name not found`-class error) | `deny` accepts ANY name by contract ("a scope can deny a tool before anything offers it"); only `allow` names are validated against the inherited set | NO product change possible through the public seam (the host intentionally provides no validator), so the Team adapter's fail-closed arm is HOST-ABSENT; `issue2-real-preset-restriction` S2 asserts, per the MEASURED host capability, either the refusal+rollback (rc.2/rc.5) or the documented harmless no-op, and additionally that the unknown name masks nothing (surface equals the unrestricted sibling's). Reported as an unfixable red class, not weakened. |

| 20 | FS provider write surface | `writeText`, `editText`, `patchText`, `deleteFile`, `moveFile` (byte writes reached the provider only through `writeText`) | ADDITIVE `writeBytes(target, data, expected?, signal?)` — the byte companion of `writeText` | CHANGED `packages/runtime/team-services/src/fs.ts`: `TeamConfinedFileSystem.writeBytes` applies the SAME admission evidence (`{content: base64}`) and confinement as `writeText`, then delegates to the host implementation; `writeBytes` joins `WRITE_METHODS`. Measured: SLICE-35 red on alpha ("on a newer host those calls reach the real backend"). |
| 21 | client primitives subpath | `@deepseek-ai/dsh-ui-primitives` root export = the components | root export is a host-side EMPTY plugin; components are at the public `./client` subpath | TEST-INFRA only: `tests/next-host/host-select.mjs` gained `browserSourceEntry()` which resolves `${pkg}/client` through the host's exports map and re-points it to source (inert on rc.5/rc.2). No product change — the product does not import the primitives package. |

## Counts

- rows: 21
- product changes: 8 (rows 1/2 — one module, 4, 6, 7, 17, 18, 20)
- additive / no-change + host-absent rows: 12 (rows 3, 5, 8–16, 19)
- test-infra-only adaptations: 2 (row 21, plus the host-suffix world-name grammar)
- removed-API emulation, try/catch fallback or version sniffing: 0

## Evidence for the measured shapes

- `tests/deepseek-harness-alpha/packages/core/tools/src/index.ts` — `ToolsService` method list
  (`get`/`getAll`/`include`/`register`/`restrict`/`setRoot`/`execute`/`guard`), no
  `schemas`/`definitions`/`executable`/`resolve`/`setExecutor`/`selectExecutor`.
- `…/core/tools/src/registry.ts` vs `…-next/core/tools/src/executor.ts` — batch input and error classes.
- `…/core/tools/lib/index.js:476` — `this.read(...)` inside `register()`.
- `…/core/cordis/…` — `Symbol.for('cordis.root')`; `ctx.root` getter absent.
- `…/tools/tool-web/src/index.ts` — `inject` including `agents`; `checkAll()`/`fetchReady` gating.
- `…/session/session-projection/src/index.ts` — `SessionProjectionRegistry` service the
  alpha `SystemPrompt` injects.
