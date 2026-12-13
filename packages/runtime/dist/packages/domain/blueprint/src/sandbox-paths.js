import { coversLocator, locatorsEquivalent, toPathRuleSet } from './path-rules.js';
export const SANDBOX_BACKENDS = ['landlock', 'bwrap'];
/** Missing declarations retain the original backend, independently of host capabilities. */
export function resolveSandboxBackend(blueprint) {
    return blueprint.sandboxBackend ?? 'landlock';
}
function activeLane(lane) {
    const excluded = [...lane.deny, ...lane.ask];
    const roots = lane.allow.filter((root) => !excluded.some((path) => coversLocator(path, root)));
    const grants = (path) => lane.mode === 'all' || roots.some((root) => coversLocator(root, path));
    const permits = (path) => grants(path) && !excluded.some((rule) => coversLocator(rule, path));
    const holes = excluded.filter((path) => grants(path));
    return { roots, permits, holes };
}
/**
 * Inspect a single effective process policy. Pending asks withhold access until
 * the caller supplies a separately approved policy. Filesystem identity and
 * mount feasibility are checked again at launch.
 */
export function checkSandboxPaths(lanes, backend) {
    const read = toPathRuleSet(lanes.read);
    const write = toPathRuleSet(lanes.write);
    const runtime = ['/usr', '/etc', '/proc', '/bin', '/sbin', '/lib', '/lib64', '/dev'];
    const overlapsRuntime = (path) => runtime.some(base => coversLocator(base, path) || coversLocator(path, base));
    for (const locator of [...read.deny, ...read.ask]) {
        if (overlapsRuntime(locator)) {
            return { ok: false, runtimeConflict: true, axis: 'read', locator, detail: 'read exclusion conflicts with the trusted runtime: ' + locator };
        }
    }
    const activeWrite = activeLane(write);
    for (const locator of activeWrite.roots) {
        if (overlapsRuntime(locator)) {
            return { ok: false, runtimeConflict: true, axis: 'write', locator, detail: 'cannot grant writes to the trusted runtime: ' + locator };
        }
    }
    return adapters[backend](activeLane(read), activeWrite);
}
// Closed registry shared by blueprint validation and live launches. Each
// adapter translates exclusions without changing the effective allow lists.
const adapters = { landlock, bwrap };
function landlock(read, write) {
    for (const [axis, lane] of [['read', read], ['write', write]]) {
        const locator = lane.holes[0];
        if (locator !== undefined) {
            return { ok: false, axis, locator, detail: `cannot exclude '${locator}' from a recursive ${axis} grant. Narrow the parent grant or use bwrap for an isolated subtree.` };
        }
    }
    return { ok: true, mask: [], readOnly: [], requireLandlock: true };
}
function bwrap(read, write) {
    const mask = [];
    const readOnly = [];
    for (const [axis, lane] of [['read', read], ['write', write]]) {
        for (const locator of lane.holes) {
            if (axis === 'read' && (write.permits(locator) || write.roots.some((root) => coversLocator(locator, root)))) {
                return { ok: false, axis, locator, detail: `cannot keep '${locator}' write-only under a readable parent. Move the drop directory outside all readable roots.` };
            }
            if (axis === 'write' && read.permits(locator)) {
                readOnly.push(locator);
            }
            else if (!read.roots.some((root) => coversLocator(locator, root))) {
                mask.push(locator);
            }
            else {
                return { ok: false, axis, locator, detail: `masking '${locator}' would also hide readable descendants. Separate the read and write grants.` };
            }
        }
    }
    // Keep the outermost target of the same kind. Mounting into an already
    // masked parent would require recreating names taken from a hidden tree.
    function outermost(paths) {
        return Object.freeze(paths.filter((path, index) => !paths.some((other, i) => i !== index && coversLocator(other, path) && (i < index || !locatorsEquivalent(other, path)))));
    }
    return Object.freeze({
        ok: true,
        mask: outermost(mask),
        readOnly: outermost(readOnly),
        requireLandlock: write.roots.some((root) => !read.permits(root)),
    });
}
//# sourceMappingURL=sandbox-paths.js.map