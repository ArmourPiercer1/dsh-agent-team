/**
 * The shell-task HUB — the per-member address book the team tool talks to.
 *
 * WHY IT EXISTS. A shell-task registry belongs to ONE Member realm and is
 * created where that realm is mounted (`installMemberIoProviders`), while the
 * model-visible team tool set is created ONCE, on the shared host root. The two
 * never meet at construction time, and the tool must never guess a lane: the
 * lane, the approval authority and the registry are the realm's own compiled
 * facts. The hub is the single meeting point — the realm attaches its entry,
 * the tool addresses it by MEMBER INSTANCE ID.
 *
 * LAW (unchanged by this module):
 *  - the lane is the compiled `EffectiveIo` of the process-class binding the
 *    Member's PTY runs on — the hub never derives, widens or re-compiles one;
 *  - the approval authority is the existing Control guard, consulted exactly
 *    once per run through the registry (`ask → allow`, one-shot);
 *  - a Member with no attached entry is refused typed, never defaulted to any
 *    other Member's lane.
 *
 * @module @dsh-agent-team/runtime/team-services/shell-task-hub
 */
/** Closed refusal vocabulary of the hub itself (the registry's codes pass through). */
export const SHELL_TASK_HUB_REFUSAL_CODES = [
    /** No realm attached an entry for this Member instance (never a default lane). */
    'SHELL_TASK_HUB_UNBOUND',
];
function isNonBlank(value) {
    return typeof value === 'string' && value.trim() !== '';
}
function refusal(code, detail) {
    return Object.freeze({ ok: false, code, detail });
}
function codeOf(error, fallback) {
    const code = error?.code;
    return typeof code === 'string' && code !== '' ? code : fallback;
}
/**
 * Create the hub. Framework-free: the entries are attached by the realm install
 * and read by the tool layer, so a unit test can drive it with a fake registry.
 */
export function createShellTaskHub() {
    const entries = new Map();
    const expect = (memberInstanceId) => {
        if (!isNonBlank(memberInstanceId)) {
            throw Object.assign(new Error('SHELL_TASK_HUB_UNBOUND: the caller has no member instance identity'), {
                code: 'SHELL_TASK_HUB_UNBOUND',
            });
        }
        const entry = entries.get(memberInstanceId);
        if (entry === undefined) {
            throw Object.assign(new Error(`SHELL_TASK_HUB_UNBOUND: no governed shell realm is attached for member '${memberInstanceId}'; `
                + 'the hub never borrows another Member\'s lane'), { code: 'SHELL_TASK_HUB_UNBOUND' });
        }
        return entry;
    };
    return {
        attach(input) {
            if (input === null || typeof input !== 'object')
                throw new TypeError('shell-task hub: attach needs its entry');
            if (!isNonBlank(input.memberIdentity))
                throw new TypeError('shell-task hub: the entry needs a Member identity');
            if (input.registry === null || typeof input.registry !== 'object' || typeof input.registry.run !== 'function') {
                throw new TypeError('shell-task hub: the entry needs the Member\'s shell-task registry');
            }
            if (input.lane === null || typeof input.lane !== 'object' || input.lane.read === undefined || input.lane.write === undefined) {
                throw new TypeError('shell-task hub: the entry needs the compiled lane');
            }
            if (input.lane.memberIdentity !== input.memberIdentity) {
                throw new TypeError(`shell-task hub: the lane belongs to '${input.lane.memberIdentity}', not '${input.memberIdentity}'`);
            }
            // RESUME-REPLACEMENT: a Member's realm may be re-mounted (session resume). The
            // LAST attach wins for that instance — the same rule the install registry
            // already applies — and the previous detach only removes the entry if it is
            // still the one it created. Both entries are for the SAME Member, so this
            // never lets one Member borrow another's lane.
            const entry = {
                lane: input.lane,
                registry: input.registry,
                ...(input.authority === undefined ? {} : { authority: input.authority }),
            };
            entries.set(input.memberIdentity, entry);
            let detached = false;
            return () => {
                if (detached)
                    return;
                detached = true;
                if (entries.get(input.memberIdentity) === entry)
                    entries.delete(input.memberIdentity);
            };
        },
        async run(input) {
            let entry;
            try {
                entry = expect(input.memberInstanceId);
            }
            catch (error) {
                return refusal(codeOf(error, 'SHELL_TASK_HUB_UNBOUND'), error instanceof Error ? error.message : String(error));
            }
            if (entry.authority === undefined) {
                return refusal('SHELL_TASK_APPROVAL_UNWIRED', 'no approval authority is attached to this Member\'s shell-task entry; a task never runs unapproved');
            }
            if (!isNonBlank(input.correlation)) {
                return refusal('SHELL_TASK_APPROVAL_UNWIRED', 'the run needs the correlation of the durable allow it consumes');
            }
            if (!isNonBlank(input.rootSessionId)) {
                return refusal('SHELL_TASK_APPROVAL_UNWIRED', 'the run needs the TeamSession root of the approval scope');
            }
            // ONE scope per run: the Control authority owns the durable allow and its
            // exactly-once consumption; the registry consumes it through the injected
            // adapter.
            //
            // THE DURABLE ROW IS THE SCOPE (2026-12-11, found live): `guardOperation`
            // matches a request by its FULL identity — root, subject, `actionName`,
            // `toolName`, correlation, fingerprint — so a scope synthesized from
            // defaults can never name a request a Member filed under its own
            // `actionName` (`team_request_control` REQUIRES that name), and every run
            // answered `no-request` / `APPROVAL_DENIED` no matter what the Leader
            // allowed. The caller now resolves the row by correlation and passes the
            // three identity fields in `approvalScope`; the hub copies them VERBATIM
            // and never recomputes one. The defaults below apply only when no durable
            // request exists for the correlation. (An `allow`-lane locator still never
            // runs here: the takeover refuses it APPROVAL_NOT_ASKED — it needs no
            // grant, so the member's ordinary `bash` is the right lane.)
            // and then the authority's own answer — `no-request` — stands.
            const actionName = isNonBlank(input.approvalScope?.actionName)
                ? input.approvalScope.actionName
                : isNonBlank(input.actionName)
                    ? input.actionName
                    : 'shell-task';
            const toolName = isNonBlank(input.approvalScope?.toolName)
                ? input.approvalScope.toolName
                : 'bash';
            const fingerprint = input.approvalScope?.operationFingerprint;
            const controlScope = {
                rootSessionId: input.rootSessionId,
                targetInstanceId: input.memberInstanceId,
                actionName,
                toolName,
                correlation: input.correlation,
                ...(isNonBlank(fingerprint) ? { operationFingerprint: fingerprint } : {}),
            };
            try {
                return await entry.registry.run({
                    toolName: input.toolName,
                    payload: input.payload,
                    scope: input.scope,
                    reason: input.reason,
                    lane: entry.lane,
                    controlScope,
                    authority: entry.authority,
                });
            }
            catch (error) {
                return refusal(codeOf(error, 'SHELL_TASK_UNKNOWN'), error instanceof Error ? error.message : String(error));
            }
        },
        async list(memberInstanceId) {
            const entry = expect(memberInstanceId);
            return entry.registry.list();
        },
        async read(memberInstanceId, taskId, opts) {
            const entry = expect(memberInstanceId);
            return entry.registry.read(taskId, opts);
        },
        async kill(memberInstanceId, taskId, reason) {
            const entry = expect(memberInstanceId);
            return entry.registry.kill(taskId, reason);
        },
        bindOwner(memberInstanceId, owner) {
            if (owner === null || owner === undefined) {
                throw new TypeError('shell-task hub: bindOwner needs the live runtime Agent');
            }
            expect(memberInstanceId).registry.bindOwner(owner);
        },
        members() {
            return Object.freeze([...entries.keys()]);
        },
    };
}
//# sourceMappingURL=shell-task-hub.js.map