/** Native persistent Bash using a Team-owned process domain per session.
 * The host owns terminal IO. Only the trusted spawn adapter installs the
 * effective read/write/network policy. No user command text is parsed here.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createTerminalStopChannel, observePtyStartup, preparePtyCommand, ptyNamespace, reuseHostPidNamespace } from './pty-launch.js';
import { currentToolName, currentToolPolicy } from './tool-execution.js';
import { basename, isAbsolute, resolve as resolvePath } from 'node:path';
import { TerminalSessionService } from '@deepseek-ai/dsh-terminal';
import { Config as BashTerminalConfig, apply as applyBashTerminalBackend } from '@deepseek-ai/dsh-terminal-bash';
import { authorizeProcessAskWithReceipt } from '../../member-io-policy/src/approved-ask-receipt.js';
/** The closed refusal vocabulary of THIS face (never a bare `Error`). */
export const PTY_FACE_REFUSAL_CODES = [
    /** The caller presented no owner session identity at all. */
    'PTY_OWNER_UNBOUND',
    /** The owner session is not the ONE Member this face was installed for. */
    'PTY_OWNER_MISMATCH',
    /** No compiled ceiling was supplied for the bound Member. */
    'PTY_CEILING_UNAVAILABLE',
    /** The compiled ceiling's revision is not the one this face installed. */
    'PTY_CEILING_STALE',
    /** The session was opened under a policy revision that is no longer current. */
    'PTY_POLICY_STALE',
    /** The lane cannot be expressed as one OS write root (no writable root). */
    'PTY_WRITE_ROOT_UNAVAILABLE',
    /** No `sandbox` provider exists, so no enforcement can be claimed. */
    'ENFORCEMENT_UNAVAILABLE',
    /** The pinned PTY backend refused to register or the service is not live. */
    'PTY_BACKEND_UNAVAILABLE',
    /** ROUND 99: the compiled process authorization is `deny`; a receipt is never consulted. */
    'PTY_PROCESS_DENIED',
    /** ROUND 99: a process `ask` had no valid receipt covering THIS execution. */
    'PTY_PROCESS_RECEIPT_REFUSED',
];
/** The typed refusal this face raises. Carries the code a consumer compares. */
export class PtyFaceRefusal extends Error {
    code;
    constructor(code, detail) {
        super(`${code}: ${detail}`);
        this.name = 'PtyFaceRefusal';
        this.code = code;
    }
}
/**
 * The total ordering of the three modes. Declared as a LITERAL object (not a
 * `Record`): with `noUncheckedIndexedAccess` an index signature makes every
 * lookup `number | undefined`, and the clamp below compares two lookups
 * (`TS2532`). A literal type has all three keys, so a lookup is `0 | 1 | 2`.
 */
const MODE_RANK = Object.freeze({
    'read-only': 0,
    'workspace-write': 1,
    'danger-full-access': 2,
});
/** True when `child` is `parent` or lives under it (path-segment exact). */
function containsPath(parent, child) {
    if (parent === child)
        return true;
    const base = parent.endsWith('/') ? parent : `${parent}/`;
    return child.startsWith(base);
}
/** Replace a path rule set's effect with its roots (locators survive verbatim). */
function absoluteRoots(locators) {
    const roots = [];
    for (const locator of locators) {
        if (typeof locator !== 'string')
            continue;
        // A locator that is not an absolute path names no OS write root; a relative
        // one is relative to the workspace and is NOT silently rebased here.
        if (!isAbsolute(locator))
            continue;
        roots.push(resolvePath(locator));
    }
    return roots;
}
/**
 * Legacy display summary of the writable root containing cwd. The full OS
 * policy (including read-only and write-only files) comes from preparePtyCommand.
 * @param base - the deployment's resolved policy for this session.
 * @param effective - the Member's compiled lane.
 * @returns a conservative single-root summary.
 */
export function narrowSandboxPolicy(base, effective) {
    const cwd = resolvePath(base.workspaceRoot);
    const ceilingRestricted = effective.write.mode === 'restricted';
    const declared = ceilingRestricted ? absoluteRoots(effective.write.allow) : [cwd];
    const denied = ceilingRestricted ? absoluteRoots(effective.write.deny) : [];
    const candidate = declared
        .filter((root) => containsPath(root, cwd))
        .filter((root) => !denied.some((deny) => containsPath(deny, root) || containsPath(root, deny)))
        .sort((a, b) => b.length - a.length)[0];
    // The ceiling can never lift the deployment mode: `danger-full-access` is
    // clamped, `read-only` stays read-only.
    const ceilingMode = candidate === undefined
        ? 'read-only'
        : (base.mode === 'read-only' ? 'read-only' : 'workspace-write');
    const mode = MODE_RANK[base.mode] <= MODE_RANK[ceilingMode] ? base.mode : ceilingMode;
    const policy = {
        mode,
        workspaceRoot: candidate ?? cwd,
        ...base.sessionId === undefined ? {} : { sessionId: base.sessionId },
    };
    return {
        policy,
        writeRoot: candidate ?? null,
        reason: candidate === undefined
            ? 'no-writable-root'
            : (ceilingRestricted ? 'ceiling-root' : 'unrestricted-ceiling'),
    };
}
/**
 * Create the governed persistent-PTY `terminals` face for ONE Member.
 *
 * The returned plugin provides `terminals` on the Context it is mounted on and
 * is the ONLY `terminals` a routed native shell module in that scope resolves.
 * It never falls back to an inherited service: every refusal below is raised
 * before the raw service is asked to do anything.
 *
 * @param options - the compiled ceiling, the bound identities and the pinned seams.
 * @returns the Cordis plugin object the realm mounts on its isolated scope.
 */
export function createGovernedPtyTerminalFace(options) {
    if (options === undefined || options === null || typeof options !== 'object') {
        throw new TypeError('createGovernedPtyTerminalFace needs its options');
    }
    let effective = options.effective;
    const { memberIdentity, memberSessionId, policyRevision, program, backendType } = options;
    if (effective === undefined || effective === null || typeof effective.memberIdentity !== 'string') {
        throw new TypeError('createGovernedPtyTerminalFace needs the compiled EffectiveIo policy');
    }
    if (effective.memberIdentity !== memberIdentity) {
        throw new TypeError(`createGovernedPtyTerminalFace was handed a lane compiled for '${effective.memberIdentity}', not '${memberIdentity}'`);
    }
    if (typeof memberIdentity !== 'string' || memberIdentity.trim() === '') {
        throw new TypeError('createGovernedPtyTerminalFace needs a non-blank Member identity');
    }
    if (typeof policyRevision !== 'string' || policyRevision.trim() === '') {
        throw new TypeError('createGovernedPtyTerminalFace needs a non-blank policy revision');
    }
    if (typeof program !== 'string' || !isAbsolute(program)) {
        throw new TypeError('createGovernedPtyTerminalFace needs an ABSOLUTE shell program (the OS profile runs it)');
    }
    if (typeof backendType !== 'string' || backendType.trim() === '') {
        throw new TypeError('createGovernedPtyTerminalFace needs a non-blank backend type');
    }
    if (options.sandboxPolicy === undefined || typeof options.sandboxPolicy.resolve !== 'function') {
        throw new TypeError('createGovernedPtyTerminalFace needs the deployment sandbox policy service');
    }
    if (options.baseSubprocess === undefined || typeof options.baseSubprocess.spawnTerminal !== 'function') {
        throw new TypeError('createGovernedPtyTerminalFace needs the BASE subprocess service (a PTY cannot ride the confined child face)');
    }
    const currentRevision = typeof options.revisionNow === 'function' ? options.revisionNow : () => policyRevision;
    const domains = new Map();
    /** Every owner this face admitted; disposal kills their sessions. */
    const admitted = new Set();
    /**
     * Sessions opened through {@link Surface.spawnTaskDomain}. Kept separate from
     * the resident shell so a registry can tell a one-shot task domain from the
     * Member's long-lived terminal.
     */
    const taskSessions = new Set();
    const launches = new AsyncLocalStorage();
    const stops = new Map();
    let queue = Promise.resolve();
    const serialize = (work) => {
        const next = queue.then(work);
        queue = next.then(() => undefined, () => undefined);
        return next;
    };
    let generation = 0;
    let disposed = false;
    let blocked = false;
    const checkOpen = (expected) => {
        if (disposed || blocked || generation !== expected)
            throw new PtyFaceRefusal('PTY_POLICY_STALE', 'terminal permissions changed');
        assertRevisionCurrent();
    };
    const checkBash = () => {
        if (options.toolPolicies) {
            if (currentToolName(options.toolPolicies) !== 'bash' || currentToolPolicy(options.toolPolicies).toolBindingIdentity !== options.toolPolicies.perTool['bash']?.toolBindingIdentity) {
                throw new PtyFaceRefusal('PTY_PROCESS_DENIED', 'only an admitted bash call may use this terminal');
            }
        }
    };
    const ownerSessionIdOf = (owner) => {
        const id = owner?.id;
        return typeof id === 'string' ? id : '';
    };
    const expectBoundOwner = (owner) => {
        const sessionId = ownerSessionIdOf(owner);
        if (sessionId === '') {
            throw new PtyFaceRefusal('PTY_OWNER_UNBOUND', 'the caller presented no owner session identity (an owner with a non-empty `id` is required)');
        }
        if (typeof memberSessionId !== 'string' || memberSessionId === '') {
            throw new PtyFaceRefusal('PTY_OWNER_UNBOUND', `this governed PTY face has no bound Member session id for Member '${memberIdentity}'; a shell is never opened for an unbound owner`);
        }
        if (sessionId !== memberSessionId) {
            throw new PtyFaceRefusal('PTY_OWNER_MISMATCH', `owner session ${JSON.stringify(sessionId)} is not the Member session ${JSON.stringify(memberSessionId)} this PTY face is bound to`);
        }
        return sessionId;
    };
    const assertRevisionCurrent = () => {
        const now = currentRevision();
        if (now !== policyRevision) {
            throw new PtyFaceRefusal('PTY_CEILING_STALE', `this PTY face serves policy revision ${JSON.stringify(policyRevision)}, but the live revision is ${JSON.stringify(now)}; a fresh face is required`);
        }
        return now;
    };
    return {
        name: 'a5sf-governed-pty-terminals',
        apply(ctx) {
            // The raw registry lives on a NESTED isolate so the outer scope can
            // provide the governed surface under the same service name without a
            // double provide. Its sessions are this Member's alone.
            const inner = ctx.isolate('terminals', Symbol(`a5sf-pty-raw:${memberIdentity}`));
            const raw = new TerminalSessionService(inner);
            const active = () => {
                const launch = launches.getStore();
                if (!launch)
                    throw new PtyFaceRefusal('ENFORCEMENT_UNAVAILABLE', 'no live terminal launch');
                return launch;
            };
            // Always enter the adapter, including when the host has no extra fence.
            // A deployment restriction remains the outer boundary of this invocation.
            const backendCtx = {
                terminals: raw,
                sandboxPolicy: {
                    defaultMode: options.sandboxPolicy.defaultMode,
                    workspaceRoot: options.sandboxPolicy.workspaceRoot,
                    resolve(request) {
                        const base = options.sandboxPolicy.resolve(request);
                        return { ...base, mode: base.mode === 'danger-full-access' ? 'workspace-write' : base.mode, deployment: base };
                    },
                },
                sessionProjections: ctx.get('sessionProjections'),
                subprocess: {
                    async spawnTerminal(spec) {
                        const launch = active();
                        const terminal = await options.baseSubprocess.spawnTerminal(spec);
                        launch.diagnostic = observePtyStartup(terminal.output);
                        launch.exited = terminal.done.then(result => { launch.exitCode = result.exitCode; }, () => undefined);
                        return terminal;
                    },
                },
                get: (name) => name !== 'sandbox' ? ctx.get(name) : {
                    async confine(argv, policy, signal) {
                        const launch = active();
                        const { lane, cwd, stopSocket } = launch;
                        const host = policy.deployment;
                        launch.helper = await ptyNamespace();
                        const confined = preparePtyCommand(argv, cwd, lane, options.sandboxBackend ?? 'landlock', host, stopSocket, launch.helper);
                        if (host.mode === 'danger-full-access')
                            return { argv: confined };
                        const sandbox = options.sandboxProvider?.();
                        if (!sandbox)
                            throw new PtyFaceRefusal('ENFORCEMENT_UNAVAILABLE', 'deployment sandbox is absent');
                        const wrapped = await sandbox.confine(confined, host, signal);
                        const shared = reuseHostPidNamespace(wrapped.argv, confined, launch.helper);
                        if (!shared)
                            return wrapped;
                        launch.helper = 'host-bwrap';
                        return { ...wrapped, argv: shared };
                    },
                },
            };
            try {
                // The pinned module's OWN config schema fills every default (rows,
                // cols, timeouts); this face supplies only what is a policy/identity
                // decision. Calling `apply` directly bypasses the Loader's schema
                // resolution, so the same schema is applied here.
                const resolvedConfig = BashTerminalConfig({
                    ...options.backendConfig,
                    backendType,
                    shellDialect: 'bash',
                    shellPath: program,
                });
                applyBashTerminalBackend(backendCtx, resolvedConfig);
            }
            catch (error) {
                throw new PtyFaceRefusal('PTY_BACKEND_UNAVAILABLE', `the pinned terminal-bash backend refused to register on this realm: ${error instanceof Error ? error.message : String(error)}`);
            }
            /**
             * ROUND 99 — THE GOVERNED SPAWN POINT, before any PTY process exists.
             *
             * `deny` wins here, before any receipt is read. `ask` requires an
             * approved-ask receipt covering THIS execution; `allow` is the pre-round
             * behaviour. The receipt returns no policy: the OS profile is still
             * compiled separately for the actual launch.
             */
            const assertProcessAuthority = () => {
                const processAuthority = options.processAuthority;
                if (processAuthority === undefined) {
                    if (options.toolPolicies)
                        throw new PtyFaceRefusal('PTY_PROCESS_DENIED', 'no declared bash authorization');
                    return;
                }
                if (processAuthority.authorization === 'deny') {
                    throw new PtyFaceRefusal('PTY_PROCESS_DENIED', `the compiled process authorization for this Member's shell is 'deny'; no approval can turn a deny into a spawn`);
                }
                if (processAuthority.authorization === 'ask') {
                    const verified = authorizeProcessAskWithReceipt({
                        memberIdentity,
                        policyRevision,
                        toolName: 'bash',
                        executionBoundary: processAuthority.executionBoundary,
                        processClass: { program, programs: [basename(program)] },
                        authority: options.approvedAskAuthority,
                    });
                    if (!verified.ok) {
                        throw new PtyFaceRefusal('PTY_PROCESS_RECEIPT_REFUSED', `${verified.code}: ${verified.detail}`);
                    }
                }
            };
            let warm;
            const open = async (owner, request, lane, task, epoch, signal) => {
                checkOpen(epoch);
                expectBoundOwner(owner);
                if (request.type !== backendType)
                    throw new PtyFaceRefusal('PTY_BACKEND_UNAVAILABLE', 'unregistered terminal backend');
                const base = options.sandboxPolicy.resolve({ session: owner.session });
                const cwd = resolvePath(request.cwd ?? base.workspaceRoot);
                const control = await createTerminalStopChannel();
                const launch = { cwd, lane, stopSocket: control.name };
                let opened;
                try {
                    checkOpen(epoch);
                    opened = await launches.run(launch, () => raw.spawn(owner, request, signal));
                }
                catch (error) {
                    const connected = control.connected();
                    await control.stop();
                    if (launch.diagnostic && error instanceof Error) {
                        const stage = launch.diagnostic();
                        error.message += ` (helper=${launch.helper}, supervisor=${connected}, stage=${stage}, exit=${launch.exitCode ?? 'unknown'})`;
                    }
                    throw error;
                }
                launch.diagnostic?.();
                delete launch.diagnostic;
                stops.set(opened.sessionId, async () => {
                    await control.stop();
                    // Socket EOF precedes kernel PID-namespace teardown. Wait for the
                    // public host process handle too, before graceful DSH cleanup can
                    // signal individual descendants of a still-live command list.
                    if (launch.exited) {
                        const exited = launch.exited;
                        await new Promise((resolve, reject) => {
                            const timer = setTimeout(() => reject(new PtyFaceRefusal('PTY_POLICY_STALE', 'terminal exit unconfirmed')), 2000);
                            void exited.then(() => { clearTimeout(timer); resolve(); });
                        });
                    }
                });
                admitted.add(owner);
                const { policy, writeRoot } = narrowSandboxPolicy({ ...base, workspaceRoot: cwd }, lane);
                domains.set(opened.sessionId, { policyRevision, writeRoot: writeRoot ?? cwd, mode: policy.mode, createdAt: Date.now() });
                if (task)
                    taskSessions.add(opened.sessionId);
                try {
                    checkOpen(epoch);
                    if (!control.connected())
                        throw new PtyFaceRefusal('ENFORCEMENT_UNAVAILABLE', 'PTY supervisor did not connect');
                    return opened;
                }
                catch (error) {
                    await close(owner, opened.sessionId, 'permission changed during terminal startup');
                    throw error;
                }
            };
            const close = async (owner, id, reason) => {
                if (!domains.has(id))
                    return false;
                await stops.get(id)?.();
                await raw.kill(owner, id, reason);
                stops.delete(id);
                domains.delete(id);
                taskSessions.delete(id);
                submitted.delete(id);
                if (warm?.opened.sessionId === id)
                    warm = undefined;
                return true;
            };
            const drain = async () => {
                // Begin stopping every session before awaiting any individual close.
                const closing = [...admitted].flatMap(agent => raw.list(agent).map(snapshot => close(agent, snapshot.sessionId, 'terminal domain retired')));
                await Promise.allSettled(closing);
                if (domains.size)
                    throw new PtyFaceRefusal('PTY_POLICY_STALE', 'old terminal cleanup unconfirmed');
                admitted.clear();
                warm = undefined;
            };
            const startResident = async (owner, epoch) => {
                if (options.processAuthority?.authorization !== 'allow' || warm)
                    return;
                const cwd = owner.session.header.cwd;
                warm = { owner, opened: await open(owner, { type: backendType, ...(cwd ? { cwd } : {}) }, effective, false, epoch) };
            };
            const submitted = new Set();
            const checkTask = () => {
                if (options.toolPolicies && currentToolName(options.toolPolicies) !== 'team_shell_ask') {
                    throw new PtyFaceRefusal('PTY_PROCESS_DENIED', 'a task requires an admitted team_shell_ask call');
                }
            };
            const surface = {
                taskPolicy() {
                    checkTask();
                    assertProcessAuthority();
                    checkOpen(generation);
                    return { generation, effective };
                },
                startResident(owner) {
                    const epoch = generation;
                    return serialize(() => startResident(owner, epoch));
                },
                rotate(owner, refresh) {
                    blocked = true;
                    const epoch = ++generation;
                    return serialize(async () => {
                        await drain();
                        if (disposed || epoch !== generation)
                            return;
                        const next = await refresh();
                        if (disposed || epoch !== generation)
                            return;
                        if (next.memberIdentity !== memberIdentity)
                            throw new PtyFaceRefusal('PTY_OWNER_MISMATCH', 'changed owner');
                        effective = next;
                        blocked = false;
                        try {
                            await startResident(owner, epoch);
                        }
                        catch (error) {
                            blocked = true;
                            throw error;
                        }
                    });
                },
                /**
                 * The ADOPTION MARKER. Route C selects the pinned native `bash`
                 * definition only for a face that carries it, so a PD-13-style confined
                 * (non-PTY) face can never be mistaken for this one.
                 */
                governedPty: Object.freeze({
                    memberIdentity,
                    memberSessionId: memberSessionId ?? null,
                    policyRevision,
                    backendType,
                    program,
                    writeRoot: 'per-spawn',
                }),
                registerBackend: (backend) => raw.registerBackend(backend),
                listBackends: () => raw.listBackends(),
                async spawn(owner, request, signal) {
                    expectBoundOwner(owner);
                    assertRevisionCurrent();
                    assertProcessAuthority();
                    checkBash();
                    const epoch = generation;
                    return serialize(async () => {
                        signal?.throwIfAborted();
                        checkOpen(epoch);
                        if (warm && warm.owner === owner && request.type === backendType && request.name === undefined &&
                            (!request.cwd || request.cwd === owner.session.header.cwd)) {
                            const ready = warm.opened;
                            warm = undefined;
                            return ready;
                        }
                        return open(owner, request, effective, false, epoch, signal);
                    });
                },
                /**
                 * Open a SEPARATE PTY domain for ONE approved tool payload. Same owner,
                 * revision and process-authority checks as {@link surface.spawn}; the
                 * difference is the OS profile: it is `narrowSandboxPolicy(base, lane)`
                 * where `base.workspaceRoot` is the granted task root, not the resident
                 * shell's. The resident shell is never touched.
                 */
                async spawnTaskDomain(owner, request, lane) {
                    expectBoundOwner(owner);
                    assertRevisionCurrent();
                    assertProcessAuthority();
                    checkTask();
                    if (request?.generation !== undefined)
                        checkOpen(request.generation);
                    if (request === null || typeof request !== 'object' || typeof request.type !== 'string' || request.type === '') {
                        throw new PtyFaceRefusal('PTY_OWNER_UNBOUND', 'a task domain needs the backend type it runs');
                    }
                    if (typeof request.cwd !== 'string' || !isAbsolute(request.cwd)) {
                        throw new PtyFaceRefusal('PTY_WRITE_ROOT_UNAVAILABLE', 'a task domain needs an ABSOLUTE granted cwd; a relative path names no OS root');
                    }
                    if (lane === null || typeof lane !== 'object' || lane.memberIdentity !== memberIdentity) {
                        throw new PtyFaceRefusal('PTY_OWNER_MISMATCH', `the task lane belongs to '${String(lane?.memberIdentity)}', not '${memberIdentity}'`);
                    }
                    const taskLane = {
                        ...effective, read: lane.read, write: lane.write,
                        ...(request.approvedTarget && { approvedTarget: request.approvedTarget }),
                    };
                    const epoch = generation;
                    const base = options.sandboxPolicy.resolve({ session: owner.session });
                    const result = await serialize(() => open(owner, request, taskLane, true, epoch));
                    const target = request.writeTarget;
                    if (target && base.mode !== 'read-only' && taskLane.write.allow.includes(target)) {
                        return { sessionId: result.sessionId, writeRoot: target, mode: 'workspace-write' };
                    }
                    const { policy, writeRoot } = narrowSandboxPolicy({ ...base, workspaceRoot: request.cwd }, taskLane);
                    return { sessionId: result.sessionId, writeRoot, mode: policy.mode };
                },
                hasOwnerActivity: (owner) => raw.hasOwnerActivity(owner),
                startSend(owner, id, request) {
                    expectBoundOwner(owner);
                    if (!taskSessions.has(id))
                        checkBash();
                    else {
                        const input = request;
                        if (input.submit || input.text !== '') {
                            checkTask();
                            if (submitted.has(id))
                                throw new PtyFaceRefusal('PTY_PROCESS_DENIED', 'task command already submitted');
                            submitted.add(id);
                        }
                    }
                    if (blocked || disposed || !domains.has(id))
                        throw new PtyFaceRefusal('PTY_POLICY_STALE', 'terminal retired');
                    const domain = domains.get(id);
                    if (domain !== undefined && domain.policyRevision !== currentRevision()) {
                        // 旧代 PTY: kill the old permission domain and refuse the command.
                        blocked = true;
                        void close(owner, id, 'policy revision changed').catch(() => { blocked = true; });
                        throw new PtyFaceRefusal('PTY_POLICY_STALE', `PTY session ${JSON.stringify(id)} was opened under policy revision ${JSON.stringify(domain.policyRevision)}, which is no longer current; the session was terminated and the next call opens a fresh domain`);
                    }
                    return raw.startSend(owner, id, request);
                },
                read: (owner, id, request) => raw.read(owner, id, request),
                signal: (owner, id, signal) => raw.signal(owner, id, signal),
                async kill(owner, id, reason) {
                    return close(owner, id, reason ?? 'terminal closed');
                },
                /**
                 * Close ONE task session (never the resident shell). Returns `false`
                 * when the id is not a task session of this face.
                 */
                async killTask(owner, id, reason) {
                    expectBoundOwner(owner);
                    if (!taskSessions.has(id))
                        return false;
                    return close(owner, id, reason ?? 'terminal closed');
                },
                /** True iff this face opened `id` through {@link surface.spawnTaskDomain}. */
                isTaskSession: (id) => taskSessions.has(id),
                /** The task sessions this face opened, in spawn order. */
                listTaskSessions: () => Object.freeze([...taskSessions]),
                list: (owner) => raw.list(owner),
                /** Teardown of every session this face opened (the realm's disposal path). */
                async disposeAll() {
                    disposed = true;
                    ++generation;
                    await serialize(drain);
                },
            };
            const host = ctx;
            if (typeof host.provide !== 'function') {
                throw new TypeError('the governed PTY terminal face needs a Cordis Context that can provide a service');
            }
            host.provide('terminals', surface);
            ctx.effect(() => () => surface.disposeAll(), 'a5sf governed PTY teardown');
        },
    };
}
//# sourceMappingURL=terminal-pty.js.map