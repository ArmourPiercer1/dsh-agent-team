import type { BlueprintContentHash, RemoteSafeRecord } from '../../../contracts/src/index.js';
import type { TeamBlueprintV5Core } from './blueprint-v5.js';
import type { SandboxBackend } from './sandbox-paths.js';
export declare const BLUEPRINT_V6_SCHEMA_VERSION = 6;
export declare const BLUEPRINT_V6_TOP_LEVEL_FIELDS: readonly string[];
export interface TeamBlueprintV6Core extends Omit<TeamBlueprintV5Core, 'schemaVersion'> {
    readonly schemaVersion: 6;
    readonly sandboxBackend?: SandboxBackend;
}
export type TeamBlueprintV6 = TeamBlueprintV6Core & {
    readonly contentHash: BlueprintContentHash;
};
/** Apply the same hard exclusions to launch, approval and static validation. */
export declare function memberDeniesBinding(member: TeamBlueprintV6Core['members'][number], binding: NonNullable<TeamBlueprintV6Core['toolBindings']>[number]): boolean;
export declare function validateBlueprintV6Document(raw: unknown): TeamBlueprintV6Core;
export declare function toHashableBlueprintV6(core: TeamBlueprintV6Core): RemoteSafeRecord;
//# sourceMappingURL=blueprint-v6.d.ts.map