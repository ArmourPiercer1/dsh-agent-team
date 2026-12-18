/**
 * Alpha.5 P1-05 — the confined per-Member filesystem Provider.
 *
 * WHY A SUBCLASS AND NOT A NEW PROVIDER: the Member data plane must keep the
 * host Provider's exact semantics (atomic writes, version guards, symlink
 * handling, diff basis, watch) and add ONLY an admission decision. Inheriting
 * from the live Provider class — sampled from the running service, never
 * imported by name — gives that for free and keeps this lane free of any
 * upstream dependency (CORE PATCH BUDGET = 0, and no lockfile change).
 *
 * WHAT IT ENFORCES: every target-bearing method asks the compiled
 * {@link MemberPolicy} before delegating. `read*`/`listDir`/`stat`/`lstat`/
 * `watch` consult the read axis; `writeText`/`editText` consult the write axis
 * AND, when the target already exists, also require read coverage (`write ⇒
 * read`, the native read-then-write contract). The path identity check is
 * P1-03's `evaluateLocatorAccess`: authored containment first, then the
 * provider-resolved real path, so a symlink that escapes the authorized subtree
 * is refused even though its authored name is inside.
 *
 * THE 0.2.2-rc.5 ADDITIONS (`patchText`, `deleteFile`, `moveFile`) are confined
 * the same way and are the B5 closure of the rc.5 review: before them,
 * `apply_patch`, delete and move reached the base Provider with the Member's
 * lane never consulted. `patchText` is judged like `editText`, `deleteFile`
 * like a write of the file it removes, and `moveFile` judges BOTH paths (the
 * source being removed and the destination being published) before either
 * effect. Because this repo compiles against rc.2's provider type, the three
 * are declared as extra methods reached through one local, commented cast, and
 * a base that implements none of them is a TYPED `IO_POLICY_UNSUPPORTED`
 * refusal rather than an untyped crash or a fallthrough (see
 * {@link FsNewMethodSurface} and `team-services/src/fs.ts` in the factory).
 *
 * `ask` IS A REFUSAL HERE (A5-DUAL-PLANE-01, 2026-11-05): the compiled lane can
 * carry the disposition `ask`, and this plane owns no approval consumer
 * (`resolveAskClassCall` is the designed seam and has no production caller), so
 * an ask-covered locator — authored or reached through an alias — throws the
 * typed `IO_ASK_REQUIRES_APPROVAL` BEFORE `super.<method>` runs. Refusing is the
 * fail-closed interim state; the alternative would be to treat the allow that
 * also covers the locator as an approval that was never requested or consumed.
 * Wiring real one-shot approval is BL-30's design, deliberately not done here.
 *
 * WHAT IT DOES NOT DO: it does not resolve or read anything itself (every
 * operation is `super.<method>`), does not REQUEST or CONSUME approvals, and
 * does not weaken the host Provider — a refusal is raised BEFORE the operation,
 * a permitted call behaves byte-for-byte like the base Provider, and the
 * per-call HOST policy it forwards is narrowed to at most this deployment's own
 * default mode (PD-17: the session's workspace root must survive, its
 * escalation must not).
 *
 * @module @dsh-agent-team/runtime/team-services/fs
 */
import { laneCoversDeny, locatorWithinRuleSet } from '../../member-io-policy/src/path-rules.js';
import { NODE_PATH_IDENTITY_RESOLVER, evaluateLocatorAccess, resolveTargetIdentity, } from '../../member-io-policy/src/provider-capabilities.js';
import { authorizeAskWithReceipt, } from '../../member-io-policy/src/approved-ask-receipt.js';
import { LifecycleAdmissionClosedError, memberAdmissionCloseOf } from '../../lifecycle/admission-state.js';
import { TeamIoDenial } from './types.js';
import { currentToolPolicy, verifyArtifactRead } from './tool-execution.js';
/** Host sandbox modes, strictest first — the ladder `hostPolicyOf` narrows on. */
const STRICTNESS = Object.freeze(['read-only', 'workspace-write', 'danger-full-access']);
/**
 * The write half of the managed surface (everything else is read).
 *
 * rc.5's three additions are WRITE-axis entry points and are judged exactly
 * like the two they extend: `patchText` like `editText` (same path, same lane),
 * `deleteFile` like a write of the file it removes, and `moveFile` on BOTH
 * paths — the source is removed (a write on an existing file) and the
 * destination is published (a write, plus a read when it already exists).
 */
const WRITE_METHODS = new Set(['writeText', 'writeBytes', 'editText', 'patchText', 'deleteFile', 'moveFile']);
/**
 * Build the admission function for one Member. All checks are fail-closed:
 * a resolver failure, an unsupported destination or an uncovered target, a
 * write without read coverage, and a CLOSED lifecycle admission all throw a
 * typed refusal; there is no path that returns "allow" by omission.
 *
 * LIFECYCLE ADMISSION (PD20-B1, the measured `a5sf-recon-shell` defect): this
 * function is the ONE boundary in front of every Member execution face
 * (confined `fs` / `subprocess` / `terminals` / search / web), and it is the
 * only one a RUNNING Member's own turn passes through on its way to a new
 * child process or a new byte. So it is where "an archive/dispose has been
 * requested in this process" is enforced at the NEXT TOOL BOUNDARY: the close
 * stamp (`lifecycle/admission-state`, written by the live binding of the
 * lifecycle `AdmissionClosePort` step 1) refuses the call before any locator is
 * resolved — no spawn, no byte, no lane fact. Before this check existed, the
 * only consumer of the close was the Team tool-dispatch route, so a Member's own
 * turn kept obtaining new confined terminal sessions until it ended (measured
 * window 8.56 s / 8.72 s, a second `bash` 290/427 ms before the commit).
 */
export function createMemberFsGuard(policy, resolver = NODE_PATH_IDENTITY_RESOLVER, authority, toolPolicies) {
    if (toolPolicies !== undefined) {
        // Cache only guards over static compiler output. Each operation selects
        // its caller independently and rechecks liveness after path resolution.
        const guards = new Map();
        return async (...args) => {
            const effective = currentToolPolicy(toolPolicies, policy);
            const [method, path] = args;
            if (await verifyArtifactRead(method, path)) {
                // An exact grant replaces ordinary allow/ask coverage only. A provider
                // alias must still obey both the member's and the tool's explicit denies.
                const target = await resolveTargetIdentity({ locator: path, access: 'read', resolver });
                const denied = (locator) => laneCoversDeny(toolPolicies.ceiling.read, locator) ||
                    laneCoversDeny(effective.read, locator);
                if (!target.ok || denied(path) || denied(target.value.resolved)) {
                    throw new TeamIoDenial('IO_READ_DENIED', 'artifact target is unresolved or explicitly denied', { memberIdentity: policy.memberIdentity, method, target: path });
                }
                currentToolPolicy(toolPolicies, policy);
                const closed = memberAdmissionCloseOf(policy.memberIdentity);
                if (closed !== undefined)
                    throw new LifecycleAdmissionClosedError(closed, method, path);
                return;
            }
            let guard = guards.get(effective.toolBindingIdentity);
            if (!guard) {
                const { memberIdentity, toolBindingIdentity, policyRevision, read, write } = effective;
                guard = createMemberFsGuard({ memberIdentity, toolBindingIdentity, policyRevision, read, write }, resolver, authority);
                guards.set(effective.toolBindingIdentity, guard);
            }
            await guard(...args);
            currentToolPolicy(toolPolicies, policy);
        };
    }
    const policyRevision = policy.policyRevision ?? policy.revision ?? '';
    /**
     * write ⇒ read, but only for an EXISTING target: creating a brand-new file has nothing to read,
     * and the upstream read-before-write policy is likewise conditioned on the file existing.
     *
     * One function for EVERY write method (writeText / editText / patchText / deleteFile / moveFile's
     * two paths): the rule is the native read-before-mutate contract, not a per-method opinion.
     */
    async function requireReadCoverage(method, hostPath, resolved) {
        let exists = true;
        try {
            await resolver.lstat(resolved);
        }
        catch (error) {
            // Only "no such file" means "nothing to read". Any other failure (EACCES,
            // ELOOP, a resolver fault) is NOT evidence of absence: refuse instead of
            // silently skipping the read-before-write requirement.
            if (error.code !== 'ENOENT') {
                throw new TeamIoDenial('IO_POLICY_UNSUPPORTED', `could not determine whether '${hostPath}' exists (${error instanceof Error ? error.message : String(error)}); write admission cannot be proven`, { memberIdentity: policy.memberIdentity, method, target: hostPath });
            }
            exists = false;
        }
        if (!exists)
            return;
        if (!locatorWithinRuleSet(policy.read, hostPath)) {
            throw new TeamIoDenial('IO_WRITE_REQUIRES_READ', `native ${method} must read '${hostPath}' before rewriting it, but the Member read axis does not cover it; write does not imply read`, { memberIdentity: policy.memberIdentity, method, target: hostPath });
        }
        const readDecision = await evaluateLocatorAccess({ lane: policy.read, locator: hostPath, access: 'read', resolver });
        if (readDecision.decision !== 'allow') {
            throw new TeamIoDenial('IO_WRITE_REQUIRES_READ', `native ${method} must read '${hostPath}' before rewriting it, and the read axis refused it (${readDecision.decision})`, { memberIdentity: policy.memberIdentity, method, target: hostPath });
        }
    }
    return async function guard(method, hostPath, _annotations, operation) {
        // The lifecycle admission close comes FIRST: the lane decision is not even
        // taken for a Member whose archive/dispose has been requested, so there is
        // no allow fact to misread as "this Member was still operable".
        const closed = memberAdmissionCloseOf(policy.memberIdentity);
        if (closed !== undefined)
            throw new LifecycleAdmissionClosedError(closed, method, hostPath);
        const write = WRITE_METHODS.has(method);
        const lane = write ? policy.write : policy.read;
        // moveFile is the ONE method whose effect covers TWO paths, and BOTH must be admitted under
        // ONE decision: a receipt for (a→b) must not authorize (a→c), and neither path may be acted on
        // when the other is refused. It is therefore handled as a pair before the single-path flow.
        if (method === 'moveFile') {
            const destinationPath = operation?.destinationPath;
            if (typeof destinationPath !== 'string' || destinationPath === '') {
                throw new TeamIoDenial('IO_POLICY_UNSUPPORTED', 'moveFile admission requires BOTH paths; a call without a destination path cannot be admitted', { memberIdentity: policy.memberIdentity, method, target: hostPath });
            }
            const sourceDecision = await evaluateLocatorAccess({ lane, locator: hostPath, access: 'write', resolver });
            const destinationDecision = await evaluateLocatorAccess({ lane, locator: destinationPath, access: 'write', resolver });
            for (const [path, decided] of [[hostPath, sourceDecision], [destinationPath, destinationDecision]]) {
                if (decided.decision === 'deny') {
                    throw new TeamIoDenial('IO_WRITE_DENIED', decided.detail, { memberIdentity: policy.memberIdentity, method, target: path });
                }
            }
            let sourceResolved;
            let destinationResolved;
            if (sourceDecision.decision === 'ask' || destinationDecision.decision === 'ask') {
                const authorized = await authorizeAskWithReceipt({
                    memberIdentity: policy.memberIdentity,
                    policyRevision,
                    ...(policy.toolBindingIdentity === undefined ? {} : { toolBindingIdentity: policy.toolBindingIdentity }),
                    lane,
                    method,
                    locator: hostPath,
                    access: 'write',
                    destinationPath,
                    resolver,
                    ...(authority === undefined ? {} : { authority }),
                });
                if (!authorized.ok) {
                    throw new TeamIoDenial('IO_ASK_RECEIPT_REFUSED', `${authorized.code}: ${authorized.detail}`, { memberIdentity: policy.memberIdentity, method, target: `${hostPath} -> ${destinationPath}` });
                }
                sourceResolved = authorized.resolved;
                destinationResolved = authorized.resolvedDestination ?? destinationPath;
            }
            else if (sourceDecision.decision === 'allow' && destinationDecision.decision === 'allow') {
                sourceResolved = sourceDecision.resolved;
                destinationResolved = destinationDecision.resolved;
            }
            else {
                throw new TeamIoDenial('IO_POLICY_UNSUPPORTED', 'the move admission reached a decision this plane cannot honour', { memberIdentity: policy.memberIdentity, method, target: hostPath });
            }
            // write ⇒ read for the SOURCE (it is removed) and for the DESTINATION when it already exists.
            await requireReadCoverage(method, hostPath, sourceResolved);
            await requireReadCoverage(method, destinationPath, destinationResolved);
            return;
        }
        const decision = await evaluateLocatorAccess({ lane, locator: hostPath, access: write ? 'write' : 'read', resolver });
        let resolved;
        if (decision.decision === 'allow') {
            resolved = decision.resolved;
        }
        else if (decision.decision === 'ask') {
            // THE R3 RECEIPT PATH (owner ruling 20261124-0151 §2). An ask is a
            // decision, and the ONLY way this plane may satisfy it is a receipt
            // minted for THIS execution after the one-shot grant was consumed. The
            // receipt is read from the body's own authorization scope; a missing,
            // closed, revoked, cross-member, cross-path or replay receipt is the
            // same typed refusal as before. NOTHING here turns an ask into a lane
            // allow, and `deny` was already decided above.
            if (!write) {
                throw new TeamIoDenial('IO_ASK_REQUIRES_APPROVAL', decision.detail, { memberIdentity: policy.memberIdentity, method, target: hostPath });
            }
            const authorized = await authorizeAskWithReceipt({
                memberIdentity: policy.memberIdentity,
                policyRevision,
                ...(policy.toolBindingIdentity === undefined ? {} : { toolBindingIdentity: policy.toolBindingIdentity }),
                lane,
                method,
                locator: hostPath,
                access: 'write',
                ...(operation?.content === undefined ? {} : { content: operation.content }),
                ...(operation?.edit === undefined ? {} : { edit: operation.edit }),
                ...(operation?.hunks === undefined ? {} : { hunks: operation.hunks }),
                resolver,
                ...(authority === undefined ? {} : { authority }),
            });
            if (!authorized.ok) {
                throw new TeamIoDenial('IO_ASK_RECEIPT_REFUSED', `${authorized.code}: ${authorized.detail}`, { memberIdentity: policy.memberIdentity, method, target: hostPath });
            }
            resolved = authorized.resolved;
        }
        else {
            throw new TeamIoDenial(decision.decision === 'deny'
                ? (write ? 'IO_WRITE_DENIED' : 'IO_READ_DENIED')
                : 'IO_POLICY_UNSUPPORTED', decision.detail, { memberIdentity: policy.memberIdentity, method, target: hostPath });
        }
        if (!write)
            return;
        await requireReadCoverage(method, hostPath, resolved);
    };
}
/**
 * Create the confined Provider class for one Member: the live Provider class is
 * the base, every target-bearing method guards first and delegates second.
 * The returned constructor is mountable through Cordis (`ctx.plugin`) and
 * registers the same `fs` service name in the context it is mounted under.
 *
 * @param Base - the live provider class (rc.2 or rc.5).
 * @param guard - the Member's admission function.
 * @param memberIdentity - the Member whose refusals are recorded; carried only
 *   by the "base does not implement this rc.5 method" refusal. `install.ts`
 *   always supplies it; the default exists for derivation-only callers (the
 *   SLICE-35/36 fixtures) that mount the class without a Member.
 */
/**
 * The `editText` operation evidence, or undefined when the caller's `edit` value is not the literal
 * triple the provider contract names. Undefined is NOT a fallback allow: it means "no evidence", and
 * the verifier refuses a receipt-bearing ask that supplies none.
 */
function editEvidence(edit) {
    if (edit === null || typeof edit !== 'object')
        return undefined;
    const candidate = edit;
    if (typeof candidate.oldString !== 'string' || typeof candidate.newString !== 'string' || typeof candidate.replaceAll !== 'boolean')
        return undefined;
    return { oldString: candidate.oldString, newString: candidate.newString, replaceAll: candidate.replaceAll };
}
/**
 * The receipt evidence for a BYTE write.
 *
 * `writeText` binds the exact string the provider is about to store; a byte
 * write has no string, so the evidence is the EXACT bytes in a canonical,
 * lossless text form (standard base64, no padding games, no decoding on the
 * way back). An input that is not a `Uint8Array` supplies NO evidence, which
 * can only ever produce the receipt refusal — never an unchecked write.
 *
 * alpha.3's provider gained `writeBytes` (the byte companion of `writeText`);
 * rc.2/rc.5 do not declare it, so this evidence path is exercised only where
 * the host ships the method.
 */
function bytesEvidence(data) {
    return data instanceof Uint8Array ? Buffer.from(data).toString('base64') : undefined;
}
export function createConfinedFileSystemClass(Base, guard, memberIdentity = '') {
    /**
     * THE ONE VERSION CAST, and why it is needed. This repo compiles against
     * rc.2's provider type; rc.5's three additions are not on it, so `super`'s
     * type has no such members. The implementation is looked up ONCE on the BASE
     * prototype (property lookup follows the chain, so a subclass that inherits
     * the method is found too) and invoked with `this`. Nothing is re-implemented
     * here: the effect a permitted call produces is the base Provider's own.
     */
    const baseNew = Base.prototype;
    const baseWriteBytes = baseNew.writeBytes;
    const basePatchText = baseNew.patchText;
    const baseDeleteFile = baseNew.deleteFile;
    const baseMoveFile = baseNew.moveFile;
    class TeamConfinedFileSystem extends Base {
        /** Guard one target-bearing call, then delegate to the base Provider. */
        async admitted(method, target, operation) {
            const hostPath = this.processPath(target);
            await guard(method, hostPath, undefined, operation);
            return hostPath;
        }
        /**
         * The base implementation of an rc.5 method, or a TYPED refusal.
         *
         * The lane decision above has already been taken (an out-of-lane call never
         * reaches this point), so this is not a second authority: it answers the
         * separate question "can this backend perform the operation at all?".
         * Without it, an rc.2 backend would throw a bare `TypeError` on
         * `undefined(...)` — an untyped crash that a caller could mistake for a
         * tool bug instead of "this host generation does not have the method".
         */
        baseImplementation(method, implementation, target) {
            if (typeof implementation === 'function')
                return implementation;
            throw new TeamIoDenial('IO_POLICY_UNSUPPORTED', `this fs provider does not implement ${method}(); the operation was refused rather than falling through to a different path`, { memberIdentity, method, target });
        }
        async readText(target, signal) {
            await this.admitted('readText', target);
            return super.readText(target, signal);
        }
        async streamText(target, signal) {
            await this.admitted('streamText', target);
            return super.streamText(target, signal);
        }
        async readBytes(target, signal, maxBytes) {
            await this.admitted('readBytes', target);
            return super.readBytes(target, signal, maxBytes);
        }
        async readByteRange(target, range, signal) {
            await this.admitted('readByteRange', target);
            return super.readByteRange(target, range, signal);
        }
        async listDir(target, signal) {
            await this.admitted('listDir', target);
            return super.listDir(target, signal);
        }
        async stat(target, signal) {
            await this.admitted('stat', target);
            return super.stat(target, signal);
        }
        async lstat(path, opts, signal) {
            await guard('lstat', path);
            return super.lstat(path, opts, signal);
        }
        async watch(target, changed, signal) {
            await this.admitted('watch', target);
            return super.watch(target, changed, signal);
        }
        async writeText(target, content, expected, signal, policy) {
            // The approved-ask receipt binds THESE bytes: the guard is handed the
            // content it is about to write so a receipt cannot satisfy a different
            // payload. Every other method passes no operation and keeps R4.
            await this.admitted('writeText', target, { content });
            return super.writeText(target, content, expected, signal, this.hostPolicyOf(policy));
        }
        /**
         * alpha.3 `writeBytes` — the BYTE companion of `writeText`, judged by the
         * SAME write axis (and the same `write ⇒ read` rule for an existing
         * target). Without this override a byte write reached the real backend
         * with the Member's lane never consulted — the exact class of gap the
         * SLICE-35 derivation arm exists to catch. No `override` modifier: the
         * rc.2 type this file compiles against has no such member, and a base that
         * does not implement it is a TYPED `IO_POLICY_UNSUPPORTED` refusal.
         */
        async writeBytes(target, data, expected, signal, policy) {
            const evidence = bytesEvidence(data);
            const hostPath = await this.admitted('writeBytes', target, evidence === undefined ? undefined : { content: evidence });
            const implementation = this.baseImplementation('writeBytes', baseWriteBytes, hostPath);
            return implementation.call(this, target, data, expected, signal, this.hostPolicyOf(policy));
        }
        async editText(target, edit, expected, signal, policy) {
            // The receipt binds the EXACT literal transformation. A malformed edit object supplies no
            // evidence, and a receipt-bearing ask is then refused rather than checked against nothing.
            const evidence = editEvidence(edit);
            await this.admitted('editText', target, evidence === undefined ? undefined : { edit: evidence });
            return super.editText(target, edit, expected, signal, this.hostPolicyOf(policy));
        }
        /**
         * rc.5 `patchText` — judged EXACTLY like `editText`: the same target, the
         * write axis, and (when the file exists) the read coverage the native
         * read-before-mutate contract requires. `apply_patch` therefore cannot
         * reach the backend without the Member's lane. No `override` modifier: the
         * rc.2 type this file compiles against has no such member.
         */
        async patchText(target, hunks, expected, signal, policy) {
            // The receipt binds the EXACT hunk payload the Provider is about to apply.
            const hostPath = await this.admitted('patchText', target, { hunks });
            const implementation = this.baseImplementation('patchText', basePatchText, hostPath);
            return implementation.call(this, target, hunks, expected, signal, this.hostPolicyOf(policy));
        }
        /**
         * rc.5 `deleteFile` — judged like a WRITE of the file it removes: the write
         * axis decides, and because the target exists by construction the existing
         * `write ⇒ read` rule also applies (a lane that may delete but not read a
         * file is refused, exactly as a lane that may overwrite but not read it).
         */
        async deleteFile(target, expected, signal, policy) {
            const hostPath = await this.admitted('deleteFile', target);
            const implementation = this.baseImplementation('deleteFile', baseDeleteFile, hostPath);
            return implementation.call(this, target, expected, signal, this.hostPolicyOf(policy));
        }
        /**
         * rc.5 `moveFile` — TWO paths, and BOTH are judged before anything happens.
         *
         * The SOURCE is removed: it is an existing file the operation must rewrite,
         * so it gets the same admission `editText` gives (write axis + read
         * coverage). The DESTINATION is published: it gets the write admission
         * `writeText` gives, including the read requirement when the destination
         * already exists. Either refusal happens BEFORE the base Provider runs, so a
         * move whose destination is out of lane changes nothing at all (the source
         * is not removed either).
         *
         * WHY THERE IS NO SEPARATE "cross-root" REFUSAL: the Member lane has no root
         * of its own beyond its `allow` locators (each is a subtree root), and the
         * rule the product already owns is PER PATH. A move between two different
         * allow roots therefore succeeds only when the source passes the source
         * admission AND the destination passes the destination admission — which is
         * exactly the composition rule for "write here, delete there". Adding a
         * distinct cross-root ban would be a policy the owner never authored (a
         * second authority), and the rc.5 provider's own move is a publish-then-
         * remove with no rename, so no cross-filesystem constraint exists to mirror.
         * The arms pin both the admitted cross-root case and the refused one.
         */
        async moveFile(source, destination, options, signal, policy) {
            // ONE admission for the PAIR, before either effect: the receipt covers (source → destination)
            // as one operation, so a receipt for (a→b) can never authorize (a→c), and a refusal on either
            // path leaves the source in place.
            const sourcePath = this.processPath(source);
            const destinationPath = this.processPath(destination);
            await guard('moveFile', sourcePath, undefined, { destinationPath });
            const implementation = this.baseImplementation('moveFile', baseMoveFile, `${sourcePath} -> ${destinationPath}`);
            return implementation.call(this, source, destination, options, signal, this.hostPolicyOf(policy));
        }
        /**
         * The per-call HOST policy, always NARROWED, never substituted (PD-17).
         *
         * WHY IT IS FORWARDED AT ALL: the host `write`/`edit` tools build a policy
         * from the CALLING SESSION (mode + the session workspace root) and hand it
         * to the provider on every mutation. Without it the base `fs-sandbox`
         * falls back to the DEPLOYMENT default root, which is not the session
         * workspace, so a write the Member lane had just admitted inside its own
         * ceiling was refused by the HOST fence (`FS_SANDBOX_DENIED` under
         * `workspace-write`) — measured live: Member A could read `workspace/lane-a`
         * but not write it. The Member ceiling is decided BEFORE this call and is
         * not re-derived here; this only restores the host fence's own root.
         *
         * WHY IT CANNOT WIDEN ANYTHING: the forwarded mode is the STRICTER of the
         * caller's mode and this deployment's default (`read-only` <
         * `workspace-write` < `danger-full-access`). An escalation stamp can
         * therefore never make the host fence weaker than this deployment's own
         * default, and it can never make the MEMBER lane admit a locator it refused
         * — that decision is already final. When the base provider exposes no
         * `sandboxMode` (not a sandboxing backend) the policy is forwarded
         * untouched: there is no deployment mode to narrow against.
         */
        hostPolicyOf(policy) {
            if (policy === undefined || policy === null || typeof policy !== 'object')
                return policy;
            const deployment = this.sandboxMode;
            if (typeof deployment !== 'string')
                return policy;
            const caller = policy.mode;
            if (typeof caller !== 'string')
                return policy;
            const narrowed = STRICTNESS.indexOf(caller) < STRICTNESS.indexOf(deployment) ? caller : deployment;
            return Object.freeze({ ...policy, mode: narrowed });
        }
    }
    return TeamConfinedFileSystem;
}
//# sourceMappingURL=fs.js.map