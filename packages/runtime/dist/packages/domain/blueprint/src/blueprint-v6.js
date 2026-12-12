/** v6 adds a single optional backend selector to the closed v5 grammar. */
import { deepFreeze, teamContractError } from '../../../contracts/src/index.js';
import { BLUEPRINT_V5_TOP_LEVEL_FIELDS, toHashableBlueprintV5, validateBlueprintV5Document } from './blueprint-v5.js';
import { intersectPathRuleSets, toPathRuleSet } from './path-rules.js';
import { checkSandboxPaths, resolveSandboxBackend, SANDBOX_BACKENDS } from './sandbox-paths.js';
export const BLUEPRINT_V6_SCHEMA_VERSION = 6;
export const BLUEPRINT_V6_TOP_LEVEL_FIELDS = Object.freeze([...BLUEPRINT_V5_TOP_LEVEL_FIELDS, 'sandboxBackend']);
/** A single approved scope cannot release the other axis or any other pending ask. */
function* possibleGrants(paths) {
    yield paths;
    for (const axis of ['read', 'write']) {
        const lane = paths[axis];
        for (const locator of lane.ask) {
            yield {
                ...paths,
                [axis]: { ...lane, allow: [...lane.allow, locator], ask: lane.ask.filter((path) => path !== locator) },
            };
        }
    }
}
/** Apply the same hard exclusions to launch, approval and static validation. */
export function memberDeniesBinding(member, binding) {
    const caps = member.capabilities;
    return (binding.execution.implementationOrigin === 'dsh-native' && !!caps?.builtinToolDeny.includes(binding.name))
        || !!caps?.permissions?.deny.some(rule => rule.tool === binding.name && rule.resource.kind === 'any');
}
/** Only reachable process bindings require OS enforcement. Mediated FS uses its own per-call guard. */
function validateProcessPolicies(core) {
    const backend = resolveSandboxBackend(core);
    for (const [i, ceiling] of (core.memberIoCeilings ?? []).entries()) {
        const member = core.members.find((template) => template.templateId === ceiling.templateId);
        if (!member)
            continue;
        for (const [j, binding] of (core.toolBindings ?? []).entries()) {
            if (binding.execution.executionBoundary !== 'confined-subprocess' || binding.authorization === 'deny')
                continue;
            if (memberDeniesBinding(member, binding))
                continue;
            const sources = [
                { path: `$.memberIoCeilings[${String(i)}].io`, io: ceiling.io },
                { path: `$.toolBindings[${String(j)}].io`, io: binding.io },
            ];
            const refuse = (path, reason) => {
                const detail = `${member.templateId} / ${binding.owner}/${binding.name}: ${backend} ${reason} (${path})`;
                throw teamContractError('MALFORMED_DTO', detail, {
                    problems: [{ code: 'sandbox-backend-incompatible', path, detail }],
                });
            };
            for (const source of sources) {
                if (source.io.network.mode === 'restricted') {
                    refuse(`${source.path}.network`, 'cannot enforce destination filters. Use a supported network mode.');
                }
            }
            const intersect = (axis) => intersectPathRuleSets(toPathRuleSet(ceiling.io[axis]), toPathRuleSet(binding.io[axis]));
            const effective = { read: intersect('read'), write: intersect('write') };
            for (const axis of ['read', 'write']) {
                if (effective[axis].mode === 'all') {
                    refuse(`$.toolBindings[${String(j)}].io.${axis}.mode`, 'requires a bounded path list on the member or the binding.');
                }
            }
            for (const paths of possibleGrants(effective)) {
                const result = checkSandboxPaths(paths, backend);
                if (result.ok)
                    continue;
                const { axis, locator } = result;
                for (const source of sources) {
                    const lane = toPathRuleSet(source.io[axis]);
                    for (const rule of ['deny', 'ask']) {
                        const index = lane[rule].indexOf(locator);
                        if (index >= 0)
                            refuse(`${source.path}.${axis}.${rule}[${String(index)}]`, result.detail);
                    }
                }
                refuse('$.sandboxBackend', result.detail);
            }
        }
    }
}
export function validateBlueprintV6Document(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw teamContractError('MALFORMED_DTO', 'a v6 blueprint document must be a record', { path: '$' });
    }
    const { schemaVersion, sandboxBackend, ...rest } = raw;
    if (schemaVersion !== BLUEPRINT_V6_SCHEMA_VERSION) {
        throw teamContractError(Number.isInteger(schemaVersion) ? 'SCHEMA_VERSION_MISMATCH' : 'SCHEMA_VERSION_UNSUPPORTED', 'the v6 grammar requires schemaVersion 6', { path: '$.schemaVersion' });
    }
    const core5 = validateBlueprintV5Document({ ...rest, schemaVersion: 5 });
    if (sandboxBackend !== undefined && sandboxBackend !== 'landlock' && sandboxBackend !== 'bwrap') {
        const detail = '$.sandboxBackend must be landlock or bwrap';
        throw teamContractError('MALFORMED_DTO', detail, {
            problems: [{ code: 'unknown-enum', path: '$.sandboxBackend', detail, legalValues: [...SANDBOX_BACKENDS] }],
        });
    }
    const core = {
        ...core5,
        schemaVersion: BLUEPRINT_V6_SCHEMA_VERSION,
        ...(sandboxBackend === undefined ? {} : { sandboxBackend }),
    };
    validateProcessPolicies(core);
    return deepFreeze(core);
}
export function toHashableBlueprintV6(core) {
    const { sandboxBackend, ...rest } = core;
    return {
        ...toHashableBlueprintV5({ ...rest, schemaVersion: 5 }),
        schemaVersion: BLUEPRINT_V6_SCHEMA_VERSION,
        ...(sandboxBackend === undefined ? {} : { sandboxBackend }),
    };
}
//# sourceMappingURL=blueprint-v6.js.map