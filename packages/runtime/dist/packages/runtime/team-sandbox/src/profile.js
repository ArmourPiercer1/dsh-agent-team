/** Compile effective IO once and translate its path constraints for the selected backend. */
import { checkSandboxPaths, SANDBOX_BACKENDS } from '../../../domain/blueprint/src/index.js';
import { coversLocator } from '../../member-io-policy/src/path-rules.js';
export const PROFILE_REFUSAL_CODES = [
    'PATH_LANE_UNRESTRICTED',
    'PATH_LANE_UNSUPPORTED',
    'PATH_NESTED_DENY_UNEXPRESSIBLE',
    'NETWORK_DENY_UNEXPRESSIBLE',
    'NO_NAMED_SUBTREE',
];
function refuse(code, detail) {
    return Object.freeze({ ok: false, code, detail });
}
const READ_BITS = Object.freeze({ readFile: true, readDir: true });
const WRITE_BITS = Object.freeze({ writeFile: true, makeReg: true, makeDir: true, removeDir: true, truncate: true, removeFile: true });
/**
 * Compile one execution profile. `read` and `write` are compiled independently:
 * a write-only subtree is a real, first-class outcome (it is exactly what a
 * Member with `write: allow` and no matching `read: allow` gets), not a bug.
 */
export function compileExecutionProfile(policy) {
    // The legacy runner accepts only resolved input. The live adapter separately
    // projects unapproved ask paths as exclusions until a receipt promotes one.
    if (policy.read.ask.length || policy.write.ask.length) {
        return refuse('PATH_LANE_UNSUPPORTED', 'unresolved ask in an execution profile');
    }
    const result = compileSandboxPolicy(policy);
    if (result.ok && !result.value.allowPaths.length)
        return refuse('NO_NAMED_SUBTREE', 'no allowed subtrees');
    return result;
}
export function compileSandboxPolicy(policy, backend = 'landlock') {
    if (!SANDBOX_BACKENDS.includes(backend))
        return refuse('PATH_LANE_UNSUPPORTED', 'unknown sandbox backend');
    if (policy.read.mode === 'all' || policy.write.mode === 'all') {
        return refuse('PATH_LANE_UNRESTRICTED', 'an unrestricted axis requires an explicit bounded OS policy');
    }
    const rules = checkSandboxPaths(policy, backend);
    if (!rules.ok)
        return refuse(rules.runtimeConflict ? 'PATH_LANE_UNSUPPORTED' : 'PATH_NESTED_DENY_UNEXPRESSIBLE', rules.detail);
    const readAllow = policy.read.allow.filter((locator) => !laneDenies(policy.read, locator));
    const writeAllow = policy.write.allow.filter((locator) => !laneDenies(policy.write, locator));
    const readWrite = readAllow.filter((locator) => writeAllow.includes(locator));
    const readOnly = readAllow.filter((locator) => !writeAllow.includes(locator));
    const writeOnly = writeAllow.filter((locator) => !readAllow.some(root => coversLocator(root, locator)));
    const allowPaths = [
        ...readWrite.map((path) => ({ path, accessBits: Object.freeze({ ...READ_BITS, ...WRITE_BITS }) })),
        ...readOnly.map((path) => ({ path, accessBits: READ_BITS })),
        ...writeAllow.filter(path => !readAllow.includes(path)).map((path) => ({ path, accessBits: WRITE_BITS })),
    ];
    return Object.freeze({
        ok: true,
        value: Object.freeze({
            sandbox: Object.freeze({ sandboxBackend: backend, mask: rules.mask, readOnly: rules.readOnly, requireLandlock: rules.requireLandlock }),
            allowPaths: Object.freeze(allowPaths),
            networkProfile: policy.network.access === 'deny' ? 'deny' : undefined,
            readPaths: Object.freeze([...readWrite, ...readOnly]),
            writeOnlyPaths: Object.freeze(writeOnly),
            readWritePaths: Object.freeze(readWrite),
        }),
    });
}
/** A locator denied by its own lane (deny wins over allow, segment-aware). */
function laneDenies(lane, locator) {
    return [...lane.deny, ...lane.ask].some(rule => coversLocator(rule, locator));
}
//# sourceMappingURL=profile.js.map