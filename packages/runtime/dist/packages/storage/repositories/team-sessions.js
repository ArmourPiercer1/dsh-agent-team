/**
 * TeamSessionsRepository — the `team_sessions` store: the durable
 * TeamSession records, keyed by root session id (one row per team).
 *
 * Write inputs are the frozen contracts v1 INPUT types (branded ids;
 * identity parsing happens in the contracts layer, never re-implemented
 * here); read keys and deletes take plain strings and are parsed through
 * the contracts parsers. The uniqueness rule (at most one TeamSession per
 * root session) is enforced through the frozen contracts assertion
 * `assertTeamSessionUnique`, preserved in `details.contractsCode`.
 *
 * @module @dsh-agent-team/storage/repositories/team-sessions
 */
import { assertNoLegacyFields, assertTeamSessionUnique, createTeamSessionRecord, deserializeTeamSessionRecord, parseBlueprintSnapshotRef, parseRootSessionId, serializeTeamSessionRecord, } from '../../contracts/src/index.js';
import { normalizeValidationError, teamDomainError } from '../schema/index.js';
import { BaseRepository } from './base.js';
/**
 * The `team_sessions` repository.
 */
export class TeamSessionsRepository extends BaseRepository {
    /**
     * @param handle - the open `team_domain` handle.
     */
    constructor(handle) {
        super(handle, 'team_sessions');
    }
    /**
     * Durably put one TeamSession record, keyed by root session id.
     * Idempotent when the identical bytes are stored; a different record at
     * the same key raises `RECORD_DUPLICATE` with
     * `contractsCode: 'DUPLICATE_TEAM_SESSION'`.
     * @param input - the contracts v1 input (schemaVersion is stamped here).
     * @returns the frozen stamped record.
     */
    async put(input) {
        let record;
        try {
            assertNoLegacyFields(input, 'TeamSessionRecord');
            record = createTeamSessionRecord(input);
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName);
        }
        const key = String(record.rootSessionId);
        await this.putRecord(key, serializeTeamSessionRecord(record), (existing) => {
            let other;
            try {
                other = deserializeTeamSessionRecord(existing);
            }
            catch (error) {
                throw normalizeValidationError(error, this.storeName, key);
            }
            try {
                assertTeamSessionUnique(record.rootSessionId, [other]);
            }
            catch (error) {
                throw this.conflictError(error, key);
            }
        });
        return record;
    }
    /**
     * Read one TeamSession record by root session id.
     * @returns the frozen record, or `undefined` when absent.
     * @throws `RECORD_INVALID` (contracts code preserved) for a malformed
     *   root session id, or a malformed/non-canonical stored row.
     */
    get(rootSessionId) {
        let key;
        try {
            key = String(parseRootSessionId(rootSessionId));
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName, rootSessionId);
        }
        return this.readRecord(key, deserializeTeamSessionRecord, serializeTeamSessionRecord);
    }
    /**
     * List every TeamSession record, sorted by root session id (byte order).
     */
    list() {
        const records = [];
        for (const [key, raw] of this.snapshotEntries()) {
            records.push(this.readRecordFromRaw(key, raw, deserializeTeamSessionRecord, serializeTeamSessionRecord));
        }
        records.sort((a, b) => (a.rootSessionId < b.rootSessionId ? -1 : a.rootSessionId > b.rootSessionId ? 1 : 0));
        return records;
    }
    /**
     * Durably advance the team's `generation` stamp by exactly one — the
     * S1-A lag-tolerant push stamp (Gate G8 supplement, adjudicated R60).
     *
     * The increment is one atomic `update` on the domain write chain (the
     * established `allocateSequence` pattern): the write is durable before
     * the in-memory row changes, and two advances of the same team
     * serialize on that chain (monotonic; no concurrent lost update). The
     * stamp is the EXISTING `team_sessions.generation` field — no new row,
     * field, store, or contract.
     *
     * A missing team row rejects through the public seam `missing-key`
     * code and surfaces as `SEAM_FAILURE` (the closed v1 error set has no
     * `RECORD_MISSING`; a stamp advance for a team that does not exist is
     * a domain-invariant violation the real wiring cannot produce, so the
     * loud failure is the intended behavior).
     * @param rootSessionId - the team root to stamp (plain string, parsed).
     * @returns the new generation (a freshly seeded team advances 1 → 2).
     */
    async advanceGeneration(rootSessionId) {
        let key;
        try {
            key = String(parseRootSessionId(rootSessionId));
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName, rootSessionId);
        }
        const nextRaw = await this.updateRaw(key, (current) => {
            let record;
            try {
                record = deserializeTeamSessionRecord(String(current));
            }
            catch (error) {
                throw normalizeValidationError(error, this.storeName, key);
            }
            return serializeTeamSessionRecord({ ...record, generation: record.generation + 1 });
        });
        let next;
        try {
            next = deserializeTeamSessionRecord(String(nextRaw));
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName, key);
        }
        return next.generation;
    }
    /**
     * ISSUE #823 (round 132) — REBIND the immutable Blueprint snapshot of an
     * EXISTING TeamSession to the row's current anchor (a shipped repair, not a
     * general mutation surface).
     *
     * THE LAW: this is the open-path recovery for a row whose previous boot
     * FAILED on a bound revision that the authoring authority now refuses (an
     * un-denyable `builtinToolDeny`, the #823 signature) while the row's anchor
     * document has since CHANGED. It is called only by the production host at
     * `create-or-open`/resume boot, only after:
     *   1. the durable compatibility row carries the `boot-runtime` FATAL
     *      marker, or the bound revision is statically inadmissible under the
     *      current deny surface; and
     *   2. the anchor parses runnable, has the SAME `blueprintId`, and differs
     *      from the bound ref in revision/contentHash; and
     *   3. the authority has FROZEN the anchor snapshot.
     * The caller owns (1)-(3); this method performs the single conditioned
     * durable write (generation-checked read-modify-write on the repository's
     * own write chain). Every other consumer keeps the invariant-10 contract:
     * a TeamSession's snapshot is immutable — this is the ONE named repair
     * path, and it never changes across a blueprintId boundary.
     *
     * @param rootSessionId - the TeamSession to rebind.
     * @param blueprint - the frozen anchor snapshot ref.
     * @returns the stored record after the transition.
     * @throws `RECORD_INVALID`/`MALFORMED_DTO` for malformed input, and
     *   `RECORD_MISSING`-class seam errors when the row disappeared.
     */
    async rebindBlueprint(rootSessionId, blueprint) {
        let key;
        try {
            key = String(parseRootSessionId(rootSessionId));
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName, rootSessionId);
        }
        const parsed = parseBlueprintSnapshotRef(blueprint);
        const nextRaw = await this.updateRaw(key, (current) => {
            let record;
            try {
                record = deserializeTeamSessionRecord(String(current));
            }
            catch (error) {
                throw normalizeValidationError(error, this.storeName, key);
            }
            if (String(record.blueprint.blueprintId) !== String(parsed.blueprintId)) {
                throw teamDomainError('RECORD_INVALID', `the blueprint rebind of TeamSession '${key}' would change its blueprintId (${String(record.blueprint.blueprintId)} -> ${String(parsed.blueprintId)}); a repaired REVISION of the SAME blueprint is the only legal repair`, { store: this.storeName, key, problem: 'blueprint-id-change-refused' });
            }
            return serializeTeamSessionRecord({ ...record, blueprint: parsed });
        });
        try {
            return deserializeTeamSessionRecord(String(nextRaw));
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName, key);
        }
    }
    /**
     * Durably delete one TeamSession record.
     * @returns `true` when the record existed, `false` otherwise.
     */
    async delete(rootSessionId) {
        let key;
        try {
            key = String(parseRootSessionId(rootSessionId));
        }
        catch (error) {
            throw normalizeValidationError(error, this.storeName, rootSessionId);
        }
        return this.deleteRow(key);
    }
}
//# sourceMappingURL=team-sessions.js.map