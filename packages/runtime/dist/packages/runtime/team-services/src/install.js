/**
 * Alpha.5 P1-05 — install the per-Member Service realm.
 *
 * ONE root Context (the Host), N isolated `fs` scopes (one per Member). The
 * isolated scope is `root.isolate('fs', label)`: below it, reads and writes of
 * `ctx.fs` resolve against that Member's confined Provider, while the root's
 * provider and every other Member keep their own. The same tool name registered
 * in two Member scopes therefore resolves its OWN provider at call time — the
 * property that makes per-Member I/O governance real instead of cosmetic.
 *
 * INSTALL IS ALL-OR-NOTHING. Every Member's policy is validated and the live
 * Provider's managed surface is inspected BEFORE the first scope is created; a
 * refusal (uncompiled policy, duplicate identity, missing/incompatible
 * Provider, a mount that throws) disposes anything already mounted and rejects
 * with a typed {@link TeamServiceInstallError}. A partially installed realm
 * would run some tools against the host Provider, which is exactly the failure
 * mode this gate exists to prevent, so the Team refuses as a whole.
 *
 * NOT IN THIS MODULE: policy compilation (P1-02), invocation binding (P1-04),
 * web/subprocess providers (P1-06/P2), and any approval logic.
 *
 * @module @dsh-agent-team/runtime/team-services/install
 */
import { requireProviderCapabilities } from '../../member-io-policy/src/provider-capabilities.js';
import { createConfinedFileSystemClass, createMemberFsGuard, } from './fs.js';
import { createConfinedSubprocessClass, } from './subprocess.js';
import { createConfinedWebClass, } from './web.js';
import { createConfinedTerminalFace, } from './terminal.js';
import { createGovernedPtyTerminalFace } from './terminal-pty.js';
import { createShellTaskRegistry } from './shell-task.js';
import { resolveAskClassOnCompiledLane } from '../../member-io-policy/src/approval-takeover.js';
import { attachGuardToolCallAttribution, observeGuard } from './guard-observability.js';
import { TeamServiceInstallError, } from './types.js';
/** Member id → installed, per root Context. Guards double installation. */
const INSTALLED = new WeakMap();
function assertSpec(spec) {
    const { identity, policy } = spec;
    if (!identity.teamId || !identity.memberInstanceId || !identity.templateId) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', 'a Member identity needs teamId, memberInstanceId and templateId');
    }
    if (!Number.isFinite(identity.instanceGeneration) || identity.instanceGeneration < 0) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', `Member '${identity.memberInstanceId}' has an invalid instance generation`);
    }
    if (!policy.ok) {
        throw new TeamServiceInstallError('MEMBER_POLICY_UNAVAILABLE', `Member '${identity.memberInstanceId}' has no compiled policy (${policy.code}: ${policy.detail}); a Member never runs on an uncompiled ceiling`, policy.path);
    }
    const compiled = policy.value;
    if (compiled.memberIdentity !== identity.memberInstanceId) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', `policy was compiled for '${compiled.memberIdentity}', not '${identity.memberInstanceId}'`);
    }
    if (!compiled.revision) {
        throw new TeamServiceInstallError('MEMBER_POLICY_UNAVAILABLE', 'a compiled policy must carry its revision');
    }
    // A policy compiled for generation N must never be mounted for N+1: the
    // revision would claim a generation the ceiling was not derived from.
    if (compiled.instanceGeneration !== identity.instanceGeneration) {
        throw new TeamServiceInstallError('MEMBER_POLICY_STALE', `Member '${identity.memberInstanceId}' policy was compiled for generation ${String(compiled.instanceGeneration)}, but the instance is at generation ${String(identity.instanceGeneration)}`);
    }
    return compiled;
}
/** Sample the live `subprocess` service class (BL-16), if the host has one. */
function sampleSubprocessClass(root) {
    const live = root.get('subprocess');
    if (live === undefined || live === null)
        return undefined;
    const prototype = Object.getPrototypeOf(live);
    const ctor = prototype?.constructor;
    return typeof ctor === 'function' ? ctor : undefined;
}
/** Sample the live `web` service class (BL-18), if the host has one. */
function sampleWebClass(root) {
    const live = root.get('web');
    if (live === undefined || live === null)
        return undefined;
    const prototype = Object.getPrototypeOf(live);
    const ctor = prototype?.constructor;
    return typeof ctor === 'function' ? ctor : undefined;
}
/** Sample the live Provider class from the root service, if any. */
function sampleProviderClass(root) {
    const live = root.get('fs');
    if (live === undefined || live === null)
        return undefined;
    const prototype = Object.getPrototypeOf(live);
    const ctor = prototype?.constructor;
    return typeof ctor === 'function' ? ctor : undefined;
}
/**
 * Install one confined Provider per Member into its own isolated `fs` scope.
 * Resolves only when every Member is installed; rejects (typed) otherwise.
 */
export async function installMemberIoProviders(input) {
    const { root, members } = input;
    if (members.length === 0) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', 'install requires at least one Member');
    }
    // 1. Validate EVERY Member before touching the Context (atomic install).
    const compiled = members.map((spec) => ({ spec, policy: assertSpec(spec) }));
    const seen = new Set();
    for (const { spec } of compiled) {
        if (seen.has(spec.identity.memberInstanceId)) {
            throw new TeamServiceInstallError('MEMBER_DUPLICATE', `Member '${spec.identity.memberInstanceId}' is listed twice`);
        }
        seen.add(spec.identity.memberInstanceId);
        if (INSTALLED.get(root)?.has(spec.identity.memberInstanceId)) {
            throw new TeamServiceInstallError('SERVICE_ALREADY_INSTALLED', `Member '${spec.identity.memberInstanceId}' already has an installed service realm in this Context`);
        }
    }
    // 2. Resolve and inspect the base Provider (before any scope exists).
    const Base = input.providerClass ?? sampleProviderClass(root);
    if (Base === undefined) {
        throw new TeamServiceInstallError('PROVIDER_UNAVAILABLE', 'no live fs Provider at the root and no providerClass supplied; a Member never falls back to the raw host filesystem');
    }
    // ONE closed vocabulary owns "what a confinable Provider must expose". The
    // gate is the tested `requireProviderCapabilities` (a missing method never
    // degrades to all-read, an unknown one is never a managed capability).
    const capability = requireProviderCapabilities(Base.prototype);
    if (!capability.ok) {
        throw new TeamServiceInstallError('PROVIDER_INCOMPATIBLE', capability.detail);
    }
    // 2b. BL-16: a DECLARED confined subprocess face needs a live base class to
    // shadow. A host with no `subprocess` service cannot mount one, and silently
    // skipping it would leave `grep`/`glob` on the inherited unconfined service —
    // exactly the hole this face exists to close. Refuse before any scope exists.
    const SubprocessBase = input.subprocess === undefined
        ? undefined
        : input.subprocess.providerClass ?? sampleSubprocessClass(root);
    if (input.subprocess !== undefined && SubprocessBase === undefined) {
        throw new TeamServiceInstallError('PROVIDER_UNAVAILABLE', 'a confined subprocess face was declared but the root Context carries no `subprocess` service to confine; a Member never falls back to the host subprocess service');
    }
    // 2c. BL-18: a DECLARED confined web face needs a live base class to shadow.
    // A host with no `web` service cannot mount one, and silently skipping it
    // would leave `web_fetch` on the inherited host service — the hole this face
    // exists to close. Refuse before any scope exists (same law as `subprocess`).
    const WebBase = input.web === undefined
        ? undefined
        : input.web.providerClass ?? sampleWebClass(root);
    if (input.web !== undefined && WebBase === undefined) {
        throw new TeamServiceInstallError('PROVIDER_UNAVAILABLE', 'a confined web face was declared but the root Context carries no `web` service to confine; a Member never falls back to the host web service');
    }
    // 2d. PD-13: a DECLARED confined terminal face executes its commands THROUGH
    // the realm's confined `subprocess` face (a PTY cannot ride the Landlock
    // profile — `spawnTerminal` refuses one). A terminal face without that face,
    // or whose program the declared shell class does not admit, would have to
    // fall back to the inherited shell: the exact PD-13 hole. Refuse before any
    // scope exists.
    const terminalSpec = input.terminal;
    // NATIVE-BASH-PRESERVATION (2026-11-11): a GOVERNED PTY face takes a
    // different seam. The pinned `terminal-bash` backend allocates a real PTY
    // through the BASE `subprocess` service and confines the shell argv with
    // `sandbox.confine`, so it neither needs nor may use the confined child face
    // (whose `spawnTerminal` refuses by construction). Its install requirements
    // are therefore: an absolute program, the deployment `sandbox` provider, the
    // base `subprocess` service, and the EXACT Member session it serves.
    const ptyTerminalSpec = terminalSpec !== undefined && terminalSpec.mode === 'pty' ? terminalSpec : undefined;
    const confinedTerminalSpec = ptyTerminalSpec === undefined ? terminalSpec : undefined;
    if (ptyTerminalSpec !== undefined) {
        if (typeof ptyTerminalSpec.program !== 'string' || !ptyTerminalSpec.program.startsWith('/')) {
            throw new TeamServiceInstallError('TERMINALS_UNCONFINED_REALM', 'a governed PTY terminal face needs an ABSOLUTE shell program (a PATH name is never admitted)');
        }
        if (root.get('sandbox') === undefined) {
            throw new TeamServiceInstallError('TERMINALS_UNCONFINED_REALM', 'a governed PTY terminal face was declared but this deployment mounts no `sandbox` provider; without one the PTY'
                + ' would run with no OS ceiling, so the face is refused instead of being mounted unconfined');
        }
        if (root.get('subprocess') === undefined) {
            throw new TeamServiceInstallError('TERMINALS_UNCONFINED_REALM', 'a governed PTY terminal face was declared but this deployment mounts no base `subprocess` service; a PTY cannot'
                + ' ride the confined child face, so there is nothing to allocate the terminal on');
        }
        if (typeof ptyTerminalSpec.memberSessionId !== 'string' || ptyTerminalSpec.memberSessionId === '') {
            throw new TeamServiceInstallError('TERMINALS_OWNER_UNBOUND', 'a governed PTY terminal face was declared without the EXACT Member session it serves; an unbound PTY face would'
                + ' have to guess its owner, which is the identity hole this face exists to close');
        }
    }
    if (confinedTerminalSpec !== undefined) {
        if (typeof confinedTerminalSpec.program !== 'string' || !confinedTerminalSpec.program.startsWith('/')) {
            throw new TeamServiceInstallError('TERMINALS_UNCONFINED_REALM', 'a confined terminal face needs an ABSOLUTE shell program (a PATH name is never admitted)');
        }
        if (input.subprocess === undefined) {
            throw new TeamServiceInstallError('TERMINALS_UNCONFINED_REALM', 'a confined terminal face was declared but this realm installs no confined subprocess face; the terminal face executes'
                + ' every command as a confined child of THAT face and never falls back to the inherited shell');
        }
        const programs = input.subprocess.shellClass?.programs;
        const programName = confinedTerminalSpec.program.slice(confinedTerminalSpec.program.lastIndexOf('/') + 1).toLowerCase();
        if (programs === undefined || !programs.includes(programName)) {
            throw new TeamServiceInstallError('TERMINALS_UNCONFINED_REALM', `the confined terminal face runs ${JSON.stringify(confinedTerminalSpec.program)}, but the realm's confined subprocess face declares`
                + ` no shell class admitting ${JSON.stringify(programName)}; the terminal's commands could never be admitted, so the face`
                + ' is refused instead of being mounted as a shell that cannot run');
        }
        // DOUBLE TERMINAL (PD-13, the fork this row exists to prevent): the Member
        // must not hold a confined terminal AND an ungoverned legacy one. A preset
        // that mounted `dsh-terminal`/`persistent-shell` leaves a live `terminals`
        // service on an ancestor scope; installing the confined face beside it
        // would make "what is the Member's shell" depend on which module asked.
        // Refuse the install — the composition removes the legacy row for Members.
        if (root.get('terminals') !== undefined) {
            throw new TeamServiceInstallError('TERMINALS_DOUBLE_TERMINAL_REFUSED', 'the Member preset already mounts a legacy `terminals` service, and this realm would install a confined terminal face'
                + ' beside it; a Member never holds a governed and an ungoverned shell at once. Remove the preset row\'s'
                + ' persistent-shell/`dsh-terminal` row for Members, or do not declare the confined terminal face');
        }
    }
    // 3. Mount, tracking every fiber so a later failure can roll back.
    const installed = [];
    const rollback = async () => {
        for (const member of [...installed].reverse()) {
            try {
                await member.dispose();
            }
            catch {
                // Best-effort rollback: the original failure is the one reported.
            }
        }
    };
    for (const { spec, policy } of compiled) {
        const label = Symbol(`member:${spec.identity.memberInstanceId}`);
        const isolated = root.isolate('fs', label);
        // BL-16: the subprocess face must live in the SAME isolated chain as the
        // Member's `fs`, and Cordis isolates ONE service per call. Nesting keeps
        // the `fs` scope identity intact while giving `subprocess` its own shadow
        // (a sibling isolate would not be visible to the native modules, which are
        // mounted on THIS ctx).
        const withSubprocess = input.subprocess === undefined
            ? isolated
            : isolated.isolate('subprocess', Symbol(`member-subprocess:${spec.identity.memberInstanceId}`));
        // BL-18: the web face nests on the SAME isolated chain (one service per
        // isolate call), so a native module mounted on THIS ctx resolves the
        // confined `web` exactly as it resolves the confined `fs`/`subprocess`.
        const withWeb = input.web === undefined
            ? withSubprocess
            : withSubprocess.isolate('web', Symbol(`member-web:${spec.identity.memberInstanceId}`));
        // PD-13: the terminal face nests on the SAME isolated chain (one service
        // per isolate call), so a routed shell module mounted on THIS ctx resolves
        // the confined `terminals` and never the inherited PTY service.
        const withTerminals = input.terminal === undefined
            ? withWeb
            : withWeb.isolate('terminals', Symbol(`member-terminals:${spec.identity.memberInstanceId}`));
        // Cordis isolates one service per call. A PTY's task registry must not
        // register on the shared root or inherit another member's approvals.
        const scoped = ptyTerminalSpec === undefined
            ? withTerminals
            : withTerminals.isolate('shellTasks', Symbol(`member-shell-tasks:${spec.identity.memberInstanceId}`));
        const guard = createMemberFsGuard(policy, undefined, input.approvedAskAuthority, input.subprocess?.toolPolicies);
        // DEFAULT PATH = the original guard object (no wrapper, no extra call).
        const observed = input.onGuardConsult === undefined
            ? guard
            : observeGuard(guard, input.onGuardConsult, {
                realm: 'member',
                memberIdentity: spec.identity.memberInstanceId,
                toolBindingIdentity: null,
                policyRevision: policy.revision,
            });
        const Confined = createConfinedFileSystemClass(Base, observed, spec.identity.memberInstanceId);
        let disposeMount;
        try {
            const fiber = await scoped.plugin(Confined, spec.config ?? {});
            disposeMount = async () => {
                await fiber.dispose();
            };
        }
        catch (error) {
            await rollback();
            throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' service mount failed: ${error instanceof Error ? error.message : String(error)}`);
        }
        const fs = scoped.get('fs');
        if (fs === undefined) {
            await disposeMount();
            await rollback();
            throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' mounted no fs service`);
        }
        // BL-16: the confined subprocess face rides the SAME isolated Member scope,
        // so a native module mounted by route C resolves it as `ctx.subprocess`.
        let disposeSubprocess;
        let subprocess;
        if (input.subprocess !== undefined && SubprocessBase !== undefined) {
            const ConfinedSubprocess = createConfinedSubprocessClass(SubprocessBase, {
                ...input.subprocess,
                onGuardConsult: input.onGuardConsult,
                // ROUND 99 — the SAME binder the centre spends grants through, so a process `ask` can
                // prove its receipt is still live at the governed spawn point. Omitted = the face refuses
                // a process `ask` it cannot prove (fail-closed).
                ...(input.approvedAskAuthority === undefined ? {} : { approvedAskAuthority: input.approvedAskAuthority }),
            });
            try {
                // Cordis' `plugin` overloads are keyed on the plugin's literal shape;
                // this lane mounts a class created at runtime, exactly as the confined
                // `fs` class above is mounted through the same call.
                const mountPlugin = scoped.plugin;
                const fiber = await mountPlugin(ConfinedSubprocess, {});
                disposeSubprocess = async () => {
                    await fiber.dispose();
                };
            }
            catch (error) {
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' confined subprocess mount failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            const mounted = scoped.get('subprocess');
            if (mounted === undefined) {
                await disposeSubprocess();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' mounted no confined subprocess service`);
            }
            subprocess = mounted;
        }
        // PD-13: the confined terminal face, mounted on the same isolated scope.
        // It executes through the confined subprocess face mounted just above (the
        // surface is passed by reference, never re-resolved: a "missing face" is an
        // install-time refusal, not a late fallback).
        let disposeTerminal;
        let terminals;
        let shellTasks;
        /** The hub entry THIS install attached (detached on dispose). */
        let detachShellTaskEntry;
        let unprovideShellTasks;
        const disposeShellTasks = async () => {
            detachShellTaskEntry?.();
            await unprovideShellTasks?.();
            await shellTasks?.disposeAll();
        };
        const terminalSubprocess = input.subprocess;
        // NATIVE-BASH-PRESERVATION (2026-11-11): the PTY face is a DIFFERENT
        // backend, not a different policy. It needs the BASE subprocess (a PTY
        // cannot ride the confined child face) and the deployment `sandbox`
        // provider the pinned backend confines with; the confined child face above
        // is not on its path. PD-13's face stays for `mode` absent (historical
        // compositions), but the PRODUCT path now selects `mode: 'pty'`.
        if (ptyTerminalSpec !== undefined) {
            // The PTY and the grant registry are bound to bash alone.
            const ptyLane = input.subprocess?.effective ?? {
                memberIdentity: spec.identity.memberInstanceId,
                read: policy.read,
                write: policy.write,
                network: policy.network,
            };
            // ONE backend-type source: the face registers under this value and the
            // shell-task registry names the SAME value when it spawns a task domain.
            const ptyBackendType = ptyTerminalSpec.backendType ?? 'a5sf-governed-shell';
            const ptyFace = createGovernedPtyTerminalFace({
                effective: {
                    memberIdentity: ptyLane.memberIdentity,
                    read: ptyLane.read,
                    write: ptyLane.write,
                    network: ptyLane.network,
                },
                sandboxBackend: input.subprocess?.sandboxBackend ?? 'landlock',
                ...(input.subprocess?.toolPolicies === undefined ? {} : { toolPolicies: input.subprocess.toolPolicies }),
                memberIdentity: spec.identity.memberInstanceId,
                memberSessionId: ptyTerminalSpec.memberSessionId,
                policyRevision: policy.revision,
                program: ptyTerminalSpec.program,
                backendType: ptyBackendType,
                sandboxPolicy: root.get('sandboxPolicy'),
                baseSubprocess: root.get('subprocess'),
                sandboxProvider: () => root.get('sandbox'),
                ...(ptyTerminalSpec.backendConfig === undefined ? {} : { backendConfig: ptyTerminalSpec.backendConfig }),
                ...(ptyTerminalSpec.revisionNow === undefined ? {} : { revisionNow: ptyTerminalSpec.revisionNow }),
                ...(ptyTerminalSpec.processAuthority === undefined ? {} : { processAuthority: ptyTerminalSpec.processAuthority }),
                ...(input.approvedAskAuthority === undefined ? {} : { approvedAskAuthority: input.approvedAskAuthority }),
            });
            try {
                const mountPlugin = scoped.plugin;
                const fiber = await mountPlugin(ptyFace, {});
                disposeTerminal = async () => {
                    await fiber.dispose();
                };
            }
            catch (error) {
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' governed PTY terminal mount failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            const mountedPty = scoped.get('terminals');
            if (mountedPty === undefined) {
                await disposeTerminal?.();
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' mounted no governed PTY terminal service`);
            }
            terminals = mountedPty;
            // ONE-SHOT PER-CALL SHELL TASKS (2026-12-11): the registry rides the
            // governed PTY face. It owns task records only; the approval adapter is
            // injected (absent = every run is SHELL_TASK_APPROVAL_UNWIRED). The
            // runtime Agent does not exist yet at install time, so the registry is
            // exposed unbound and the composing lane calls `bindOwner(agent)`.
            // The install-time guard above refused a blank session id; this local
            // makes that non-blank requirement explicit to the registry factory,
            // which throws (caught below) rather than opening an unbound task shell.
            const ptyMemberSessionId = ptyTerminalSpec.memberSessionId ?? '';
            try {
                shellTasks = createShellTaskRegistry({
                    memberIdentity: spec.identity.memberInstanceId,
                    memberSessionId: ptyMemberSessionId,
                    policyRevision: policy.revision,
                    terminals: mountedPty,
                    backendType: ptyBackendType,
                    ...(ptyTerminalSpec.revisionNow === undefined ? {} : { revisionNow: ptyTerminalSpec.revisionNow }),
                    // ONE approval adapter per realm, in this order: an explicit adapter
                    // (tests / embedders), else the adapter over the injected authority
                    // (the production path — the SAME `resolveAskClassOnCompiledLane` law
                    // the `fs` face uses), else none (every run refuses typed).
                    ...(input.shellTaskApprove !== undefined
                        ? { approve: input.shellTaskApprove }
                        : input.shellTaskAuthority !== undefined
                            ? {
                                // The scope names the TOOL-LAYER entry that spends the allow
                                // (`team_shell_ask`), while this lane's compiled binding names
                                // the shell class (`bash`). Declaring the consuming entry is what
                                // lets the adapter accept the durable request's own tool name; a
                                // scope naming any THIRD tool is still refused.
                                approve: (ask) => resolveAskClassOnCompiledLane({ ...ask, consumingToolName: 'team_shell_ask' }),
                            }
                            : {}),
                });
                unprovideShellTasks = scoped.provide('shellTasks', shellTasks);
                if (input.shellTaskHost !== undefined) {
                    // The ADDRESS BOOK entry: the SAME compiled lane the PTY face runs on
                    // (`input.subprocess.effective` — the process-class binding's lane — or
                    // the Member ceiling when the composition declares no subprocess face).
                    // Attached here, where that lane is a local fact, never re-derived.
                    // A FULL lane even when the composition declares no subprocess face: the
                    // ceiling's own rules, its network cell and its revision, named by the
                    // Member's ceiling binding. (`toolBindingIdentity` is not consulted by
                    // the hub's scope — the hub sets no tool name — but a lane without one
                    // would not be an `EffectiveIoPolicy` at all.)
                    const shellTaskLane = input.subprocess?.effective ?? {
                        memberIdentity: spec.identity.memberInstanceId,
                        toolBindingIdentity: `${spec.identity.memberInstanceId}.dsh.subprocess/bash`,
                        invocationId: `${policy.revision}:shell-task`,
                        policyRevision: policy.revision,
                        read: policy.read,
                        write: policy.write,
                        network: policy.network,
                    };
                    detachShellTaskEntry = input.shellTaskHost.attach({
                        memberIdentity: spec.identity.memberInstanceId,
                        lane: shellTaskLane,
                        registry: shellTasks,
                        ...(input.shellTaskAuthority === undefined ? {} : { authority: input.shellTaskAuthority }),
                    });
                }
            }
            catch (error) {
                await disposeShellTasks();
                await disposeTerminal?.();
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' shell-task registry mount failed: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        else if (confinedTerminalSpec !== undefined && terminalSubprocess !== undefined && subprocess !== undefined) {
            const terminalEffective = terminalSubprocess.effective;
            const terminalGuard = input.onGuardConsult === undefined
                ? createMemberFsGuard(terminalEffective)
                : observeGuard(createMemberFsGuard(terminalEffective), input.onGuardConsult, {
                    realm: 'member',
                    memberIdentity: spec.identity.memberInstanceId,
                    toolBindingIdentity: null,
                    policyRevision: policy.revision,
                });
            const terminalFace = createConfinedTerminalFace({
                effective: terminalEffective,
                program: confinedTerminalSpec.program,
                shellClass: terminalSubprocess.shellClass,
                guard: terminalGuard,
                subprocess: subprocess,
                ...(confinedTerminalSpec.maxOutputBytes === undefined ? {} : { maxOutputBytes: confinedTerminalSpec.maxOutputBytes }),
                ...(confinedTerminalSpec.graceMs === undefined ? {} : { graceMs: confinedTerminalSpec.graceMs }),
                ...(confinedTerminalSpec.motd === undefined ? {} : { motd: confinedTerminalSpec.motd }),
            });
            try {
                const mountPlugin = scoped.plugin;
                const fiber = await mountPlugin(terminalFace, {});
                disposeTerminal = async () => {
                    await fiber.dispose();
                };
            }
            catch (error) {
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' confined terminal mount failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            const mountedTerminal = scoped.get('terminals');
            if (mountedTerminal === undefined) {
                await disposeTerminal?.();
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' mounted no confined terminal service`);
            }
            terminals = mountedTerminal;
        }
        // BL-18: the confined web face, mounted on the same isolated scope.
        let disposeWeb;
        let web;
        if (input.web !== undefined && WebBase !== undefined) {
            const ConfinedWeb = createConfinedWebClass(WebBase, {
                ...input.web,
                onGuardConsult: input.onGuardConsult,
            });
            try {
                const mountPlugin = scoped.plugin;
                const fiber = await mountPlugin(ConfinedWeb, {});
                disposeWeb = async () => {
                    await fiber.dispose();
                };
            }
            catch (error) {
                await disposeShellTasks();
                await disposeTerminal?.();
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' confined web mount failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            const mountedWeb = scoped.get('web');
            if (mountedWeb === undefined) {
                await disposeWeb?.();
                await disposeShellTasks();
                await disposeTerminal?.();
                await disposeSubprocess?.();
                await disposeMount();
                await rollback();
                throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `Member '${spec.identity.memberInstanceId}' mounted no confined web service`);
            }
            web = mountedWeb;
        }
        let disposed = false;
        // BL-17 (2026-11-04): the realm STATES which confined faces it owns, as a
        // total answer. `subprocess: null` is the explicit "no process face here",
        // which `mountNativeToolModules` turns into a composition-time refusal for a
        // `subprocess`-consuming module instead of a silent inherited-service mount.
        const faces = Object.freeze({
            fs: 'confined',
            subprocess: subprocess ?? null,
            // BL-18: the same TOTAL answer on the network axis. `web: null` is the
            // explicit "this realm confines no web", which `mountNativeToolModules`
            // turns into a composition-time refusal for a `web`-consuming module.
            web: web ?? null,
            // PD-13: and the same TOTAL answer on the terminal axis. `terminals:
            // null` keeps the `terminals`-consuming module refusal in force; a
            // non-null face is what makes a routed shell module admissible.
            terminals: terminals ?? null,
        });
        const installation = Object.freeze({
            identity: spec.identity,
            serviceIdentity: Object.freeze({
                teamId: spec.identity.teamId,
                memberInstanceId: spec.identity.memberInstanceId,
                policyRevision: policy.revision,
                instanceGeneration: spec.identity.instanceGeneration,
            }),
            ctx: scoped,
            fs,
            faces,
            shellTasks: shellTasks ?? null,
            dispose: async () => {
                if (disposed)
                    return;
                disposed = true;
                INSTALLED.get(root)?.delete(spec.identity.memberInstanceId);
                await disposeShellTasks();
                if (disposeWeb !== undefined)
                    await disposeWeb();
                if (disposeTerminal !== undefined)
                    await disposeTerminal();
                if (disposeSubprocess !== undefined)
                    await disposeSubprocess();
                await disposeMount();
            },
        });
        installed.push(installation);
        const registry = INSTALLED.get(root) ?? new Map();
        registry.set(spec.identity.memberInstanceId, installation);
        INSTALLED.set(root, registry);
    }
    // PD-19 (ATTRIBUTION ONLY): attach AFTER every realm mounted successfully, so
    // a failed install can never leave the listener behind. It wraps every
    // `tools/execute` dispatch in this Context so a guard consultation made from
    // inside the tool body can name the dispatch (`tool` + `callId`) instead of
    // being joinable only by timestamp. The listener changes no decision: it calls
    // `next()` once and returns its value untouched, and no guard reads the
    // carrier. No observer ⇒ no listener, so the default path is byte-identical
    // to before this field existed.
    const detachGuardAttribution = input.onGuardConsult === undefined
        ? undefined
        : attachGuardToolCallAttribution(root);
    let allDisposed = false;
    return Object.freeze({
        members: Object.freeze([...installed]),
        dispose: async () => {
            if (allDisposed)
                return;
            allDisposed = true;
            if (detachGuardAttribution !== undefined)
                detachGuardAttribution();
            await rollback();
        },
    });
}
const BINDING_REALMS = new WeakMap();
/**
 * Mount a confined Provider for ONE tool binding under its OWN isolate. The
 * Member realm (above) enforces the ceiling; this realm enforces the narrower
 * per-binding intersection. Installing only the Member realm would leave
 * `EffectiveIo` decorative at runtime, which is exactly the defect G1 review
 * found.
 */
export async function installToolBindingRealm(input) {
    const { root, spec } = input;
    if (!spec.toolBindingIdentity.trim()) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', 'a tool-binding realm needs a non-blank binding identity');
    }
    if (spec.effective.memberIdentity !== spec.identity.memberInstanceId) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', `effective policy was compiled for '${spec.effective.memberIdentity}', not '${spec.identity.memberInstanceId}'`);
    }
    if (spec.effective.toolBindingIdentity !== spec.toolBindingIdentity) {
        throw new TeamServiceInstallError('MEMBER_IDENTITY_INVALID', `effective policy was compiled for binding '${spec.effective.toolBindingIdentity}', not '${spec.toolBindingIdentity}'`);
    }
    const key = `${spec.identity.memberInstanceId}#${spec.toolBindingIdentity}`;
    if (BINDING_REALMS.get(root)?.has(key)) {
        throw new TeamServiceInstallError('SERVICE_ALREADY_INSTALLED', `binding realm '${key}' is already installed`);
    }
    const Base = input.providerClass ?? sampleProviderClass(root);
    if (Base === undefined) {
        throw new TeamServiceInstallError('PROVIDER_UNAVAILABLE', 'no base fs Provider for a tool-binding realm');
    }
    const capability = requireProviderCapabilities(Base.prototype);
    if (!capability.ok) {
        throw new TeamServiceInstallError('PROVIDER_INCOMPATIBLE', capability.detail);
    }
    const guard = createMemberFsGuard(spec.effective, undefined, input.approvedAskAuthority);
    // DEFAULT PATH = the original guard object (no wrapper, no extra call).
    const observed = input.onGuardConsult === undefined
        ? guard
        : observeGuard(guard, input.onGuardConsult, {
            realm: 'binding',
            memberIdentity: spec.identity.memberInstanceId,
            toolBindingIdentity: spec.toolBindingIdentity,
            policyRevision: spec.effective.policyRevision,
        });
    const Confined = createConfinedFileSystemClass(Base, observed, spec.identity.memberInstanceId);
    const scoped = root.isolate('fs', Symbol(`binding:${key}`));
    let fiber;
    try {
        fiber = await scoped.plugin(Confined, spec.config ?? {});
        if (scoped.get('fs') === undefined) {
            throw new Error('the binding realm mounted no fs service');
        }
    }
    catch (error) {
        await fiber?.dispose().catch(() => undefined);
        throw new TeamServiceInstallError('SERVICE_MOUNT_FAILED', `binding realm '${key}' mount failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    let disposed = false;
    const realm = Object.freeze({
        identity: spec.identity,
        toolBindingIdentity: spec.toolBindingIdentity,
        policyRevision: spec.effective.policyRevision,
        ctx: scoped,
        fs: scoped.get('fs'),
        // BL-17: the total answer. This installer mounts `fs` only; saying so
        // explicitly is what lets the mount seam refuse a process consumer.
        faces: Object.freeze({ fs: 'confined', subprocess: null, web: null, terminals: null }),
        dispose: async () => {
            if (disposed)
                return;
            disposed = true;
            BINDING_REALMS.get(root)?.delete(key);
            await fiber?.dispose();
        },
    });
    const registry = BINDING_REALMS.get(root) ?? new Map();
    registry.set(key, realm);
    BINDING_REALMS.set(root, registry);
    return realm;
}
//# sourceMappingURL=install.js.map