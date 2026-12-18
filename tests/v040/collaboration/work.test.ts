/* v040-scenarios
[{"group":"collaboration","product":"team","host":"none","backend":"none","owner":"R4.4","variant":"work","evidence":["test:pass"],"tests":[["R4.4-work","R4.4 work ledger persists delegation results and retries","Validates synchronous and asynchronous delegation, result retrieval, history, stale membership, rejection and durable idempotency across a real store reopen."]]}]
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '@dsh-agent-team/storage';
import type { Repository } from '@dsh-agent-team/storage';
import { DomainError } from '../../../packages/domain/src/index.ts';
import type { Member, TeamState } from '../../../packages/domain/src/index.ts';
import { createWorkService } from '../../../packages/runtime/src/application/work.ts';
import type { WorkBinding } from '../../../packages/runtime/src/application/work.ts';
import { newHome } from '../support/home.mjs';

const TEAM = 'team-collab';
const OTHER_TEAM = 'team-other';
const LEADER = 'leader-1';
const MEMBER = 'worker-1';
const MEMBER2 = 'worker-2';
const LEADER_SESSION = 'session-work-leader';
const MEMBER_SESSION = 'session-work-member';
const MEMBER2_SESSION = 'session-work-member-two';
const FORMER_SESSION = 'session-work-former';
const OUTSIDER_SESSION = 'session-work-outsider';
const UNBOUND_SESSION = 'session-work-unbound';
const SYNC_RESULT = { ok: true, items: ['a', 'b'], meta: { retries: 0, note: null } };
const ASYNC_RESULT = { ok: true, output: 'async', meta: { retries: 1 } };

const identity = (
  sessionId: string, instanceId: string, role: 'leader' | 'member', team: string, member: string,
): WorkBinding => Object.freeze({ sessionId, instanceId, role, team, member });

const service = (
  repository: Repository,
  binding: WorkBinding,
  current: () => boolean,
  generation?: number,
) => {
  const options: Readonly<{ current: () => boolean; generation?: number }> =
    generation === undefined ? { current } : { current, generation };
  return createWorkService(repository, binding, options);
};

const rejects = (run: () => unknown, code: string): void => {
  assert.throws(run, (error: unknown) => error instanceof DomainError && error.code === code);
};

const seat = (team: TeamState, id: string): Member => {
  const found = team.members.find((item) => item.id === id);
  assert.ok(found);
  return found;
};

test('R4.4 work ledger persists delegation results and retries', async () => {
  const home = await newHome('collab-work-home');
  const workspace = await newHome('collab-work-space');
  let store = openStore({ home, workspace, mode: 'initialize' });
  try {
    const { instanceId } = store;
    const leaderBinding = identity(LEADER_SESSION, instanceId, 'leader', TEAM, LEADER);
    const memberBinding = identity(MEMBER_SESSION, instanceId, 'member', TEAM, MEMBER);
    const secondBinding = identity(MEMBER2_SESSION, instanceId, 'member', TEAM, MEMBER2);
    const formerBinding = identity(FORMER_SESSION, instanceId, 'leader', TEAM, 'former-leader');
    const outsiderBinding = identity(OUTSIDER_SESSION, instanceId, 'member', OTHER_TEAM, 'outsider');
    store.repository.transaction((tx) => {
      tx.bind({ ...leaderBinding });
      tx.bind({ ...memberBinding });
      tx.bind({ ...secondBinding });
      tx.bind({ ...formerBinding });
      tx.bind({ ...outsiderBinding });
    });

    const initialActivation = new AbortController();
    const initialCurrent = (): boolean => !initialActivation.signal.aborted;
    const createUnchecked = createWorkService as unknown as (
      repository: Repository,
      binding: WorkBinding,
      options?: unknown,
    ) => unknown;
    rejects(() => createUnchecked(store.repository, leaderBinding), 'INVALID_INPUT');
    rejects(() => createUnchecked(store.repository, leaderBinding, {}), 'INVALID_INPUT');
    rejects(() => createUnchecked(store.repository, memberBinding, { current: initialCurrent }), 'INVALID_INPUT');
    rejects(
      () => createUnchecked(store.repository, leaderBinding, { current: initialCurrent, generation: 1 }),
      'INVALID_INPUT',
    );

    const leader = service(store.repository, leaderBinding, initialCurrent);
    const member = service(store.repository, memberBinding, initialCurrent, 1);
    const second = service(store.repository, secondBinding, initialCurrent, 1);
    const wrongGeneration = service(store.repository, memberBinding, initialCurrent, 2);
    const secondGeneration2 = service(store.repository, secondBinding, initialCurrent, 2);
    const truthyMember = service(
      store.repository,
      memberBinding,
      (() => 'true') as unknown as () => boolean,
      1,
    );
    const former = service(store.repository, formerBinding, initialCurrent);
    const outsider = service(store.repository, outsiderBinding, initialCurrent, 1);
    const unbound = service(
      store.repository,
      identity(UNBOUND_SESSION, instanceId, 'leader', TEAM, LEADER),
      initialCurrent,
    );
    const staleBinding: WorkBinding = { ...leaderBinding, member: MEMBER };
    const elevatedBinding: WorkBinding = { ...memberBinding, role: 'leader' };
    const stale = service(store.repository, staleBinding, initialCurrent);
    const elevated = service(store.repository, elevatedBinding, initialCurrent);

    assert.equal(leader.get(), null);
    rejects(() => unbound.get(), 'FORBIDDEN');
    rejects(() => stale.get(), 'FORBIDDEN');
    rejects(() => elevated.get(), 'FORBIDDEN');
    rejects(() => member.create({ commandId: 'member-create', templates: ['worker'], limit: 4 }), 'FORBIDDEN');
    rejects(() => member.evolve({
      kind: 'assign', id: MEMBER, work: 'forbidden-work', mode: 'sync', commandId: 'member-assign', expectedRevision: 0,
    }), 'FORBIDDEN');
    assert.equal(leader.get(), null);

    const seed = leader.create({ commandId: 'create-team', templates: ['worker'], limit: 4 });
    assert.deepEqual(seed, { id: TEAM, leader: LEADER, templates: ['worker'], limit: 4, revision: 0, members: [] });
    assert.deepEqual(leader.create({ commandId: 'create-team', templates: ['worker'], limit: 4 }), seed);
    rejects(() => leader.create({ commandId: 'create-other', templates: ['other'], limit: 4 }), 'TEAM_EXISTS');
    rejects(() => former.get(), 'FORBIDDEN');
    rejects(() => former.evolve({
      kind: 'create', id: 'late-member', template: 'worker', commandId: 'former-create', expectedRevision: 0,
    }), 'FORBIDDEN');
    assert.equal(outsider.get(), null);
    assert.deepEqual(leader.get(), seed);

    leader.evolve({ kind: 'create', id: MEMBER, template: 'worker', commandId: 'add-worker', expectedRevision: 0 });
    leader.evolve({ kind: 'create', id: MEMBER2, template: 'worker', commandId: 'add-second', expectedRevision: 1 });
    const added = leader.get();
    assert.ok(added);
    assert.equal(added.revision, 2);
    assert.deepEqual(added.members, [
      { id: MEMBER, template: 'worker', status: 'CREATED', generation: 1, history: [] },
      { id: MEMBER2, template: 'worker', status: 'CREATED', generation: 1, history: [] },
    ]);
    assert.deepEqual(member.get(), {
      id: TEAM, leader: LEADER, templates: ['worker'], limit: 4, revision: 2, members: [seat(added, MEMBER)],
    });
    rejects(() => wrongGeneration.get(), 'FORBIDDEN');
    rejects(() => wrongGeneration.result('sync-work'), 'FORBIDDEN');
    rejects(() => secondGeneration2.get(), 'FORBIDDEN');
    rejects(() => truthyMember.get(), 'FORBIDDEN');

    leader.evolve({ kind: 'assign', id: MEMBER, work: 'sync-work', mode: 'sync', commandId: 'assign-sync', expectedRevision: 2 });
    const running = leader.get();
    assert.ok(running);
    assert.equal(running.revision, 3);
    assert.deepEqual(seat(running, MEMBER), {
      id: MEMBER, template: 'worker', status: 'RUNNING', generation: 1, active: 'sync-work',
      history: [{ work: 'sync-work', mode: 'sync', status: 'active' }],
    });
    assert.deepEqual(member.get(), {
      id: TEAM, leader: LEADER, templates: ['worker'], limit: 4, revision: 3, members: [seat(running, MEMBER)],
    });
    rejects(() => leader.evolve({
      kind: 'assign', id: MEMBER, work: 'second-live', mode: 'async', commandId: 'invalid-assign', expectedRevision: 3,
    }), 'INVALID_TRANSITION');
    rejects(() => leader.evolve({
      kind: 'finish', id: MEMBER, work: 'async-work', commandId: 'finish-sync', expectedRevision: 3,
    }), 'WORK_NOT_ACTIVE');
    assert.deepEqual(leader.get(), running);

    const finishedSync = leader.evolve({
      kind: 'finish', id: MEMBER, work: 'sync-work', commandId: 'finish-sync', expectedRevision: 3, result: SYNC_RESULT,
    });
    assert.equal(finishedSync.revision, 4);
    assert.deepEqual(seat(finishedSync, MEMBER), {
      id: MEMBER, template: 'worker', status: 'SETTLED', generation: 1,
      history: [{ work: 'sync-work', mode: 'sync', status: 'finished' }],
    });
    const syncOutcome = { work: 'sync-work', revision: 4, mode: 'sync' as const, result: SYNC_RESULT };
    assert.deepEqual(leader.result('sync-work'), syncOutcome);
    assert.deepEqual(member.result('sync-work'), syncOutcome);
    rejects(() => second.result('sync-work'), 'FORBIDDEN');
    assert.equal(leader.result('missing-work'), null);

    assert.deepEqual(leader.evolve({
      kind: 'finish', id: MEMBER, work: 'sync-work', commandId: 'finish-sync', expectedRevision: 3, result: SYNC_RESULT,
    }), finishedSync);
    rejects(() => leader.evolve({
      kind: 'finish', id: MEMBER, work: 'sync-work', commandId: 'finish-sync', expectedRevision: 3,
      result: { ...SYNC_RESULT, ok: false },
    }), 'STALE_REVISION');
    rejects(() => leader.evolve({
      kind: 'finish', id: MEMBER, work: 'sync-work', commandId: 'finish-sync-new', expectedRevision: 3, result: SYNC_RESULT,
    }), 'STALE_REVISION');
    assert.deepEqual(leader.get(), finishedSync);
    assert.deepEqual(leader.result('sync-work'), syncOutcome);

    leader.evolve({ kind: 'assign', id: MEMBER, work: 'async-work', mode: 'async', commandId: 'assign-async', expectedRevision: 4 });
    const finishedAsync = leader.evolve({
      kind: 'finish', id: MEMBER, work: 'async-work', commandId: 'finish-async', expectedRevision: 5, result: ASYNC_RESULT,
    });
    assert.equal(finishedAsync.revision, 6);
    assert.deepEqual(seat(finishedAsync, MEMBER), {
      id: MEMBER, template: 'worker', status: 'SETTLED', generation: 1,
      history: [
        { work: 'sync-work', mode: 'sync', status: 'finished' },
        { work: 'async-work', mode: 'async', status: 'finished' },
      ],
    });
    const asyncOutcome = { work: 'async-work', revision: 6, mode: 'async' as const, result: ASYNC_RESULT };
    assert.deepEqual(leader.result('async-work'), asyncOutcome);
    rejects(() => leader.evolve({
      kind: 'archive', id: MEMBER, commandId: 'add-worker', expectedRevision: 6,
    }), 'INVALID_INPUT');
    assert.deepEqual(leader.get(), finishedAsync);

    rejects(() => leader.evolve({
      kind: 'restore', id: MEMBER2, commandId: 'restore-cycle', expectedRevision: 6,
    }), 'INVALID_TRANSITION');
    const archived = leader.evolve({ kind: 'archive', id: MEMBER2, commandId: 'restore-cycle', expectedRevision: 6 });
    assert.equal(archived.revision, 7);
    assert.deepEqual(seat(archived, MEMBER2), {
      id: MEMBER2, template: 'worker', status: 'ARCHIVED', generation: 1, history: [],
    });
    rejects(() => second.get(), 'FORBIDDEN');
    rejects(() => second.result('other-work'), 'FORBIDDEN');
    const reactivated = leader.evolve({ kind: 'restore', id: MEMBER2, commandId: 'restore-again', expectedRevision: 7 });
    assert.equal(reactivated.revision, 8);
    assert.deepEqual(seat(reactivated, MEMBER2), {
      id: MEMBER2, template: 'worker', status: 'SETTLED', generation: 1, history: [],
    });
    assert.equal(second.result('other-work'), null);
    const assignedSecond = leader.evolve({
      kind: 'assign', id: MEMBER2, work: 'other-work', mode: 'async', commandId: 'assign-other', expectedRevision: 8,
    });
    assert.equal(assignedSecond.revision, 9);
    assert.deepEqual(seat(assignedSecond, MEMBER2), {
      id: MEMBER2, template: 'worker', status: 'RUNNING', generation: 1, active: 'other-work',
      history: [{ work: 'other-work', mode: 'async', status: 'active' }],
    });
    const archivedRunning = leader.evolve({
      kind: 'archive', id: MEMBER2, commandId: 'archive-running', expectedRevision: 9,
    });
    assert.equal(archivedRunning.revision, 10);
    assert.deepEqual(seat(archivedRunning, MEMBER2), {
      id: MEMBER2, template: 'worker', status: 'ARCHIVED', generation: 1,
      history: [{ work: 'other-work', mode: 'async', status: 'cancelled' }],
    });
    rejects(() => second.get(), 'FORBIDDEN');
    rejects(() => second.result('other-work'), 'FORBIDDEN');
    const reactivatedAgain = leader.evolve({ kind: 'restore', id: MEMBER2, commandId: 'restore-third', expectedRevision: 10 });
    assert.equal(reactivatedAgain.revision, 11);
    assert.equal(second.result('other-work'), null);
    const unloaded = leader.evolve({ kind: 'unload', id: MEMBER2, commandId: 'unload-second', expectedRevision: 11 });
    assert.equal(unloaded.revision, 12);
    assert.deepEqual(seat(unloaded, MEMBER2), {
      id: MEMBER2, template: 'worker', status: 'SETTLED', generation: 2,
      history: [{ work: 'other-work', mode: 'async', status: 'cancelled' }],
    });
    rejects(() => second.get(), 'FORBIDDEN');
    rejects(() => second.result('other-work'), 'FORBIDDEN');
    assert.equal(secondGeneration2.result('other-work'), null);
    assert.deepEqual(secondGeneration2.get(), {
      id: TEAM, leader: LEADER, templates: ['worker'], limit: 4, revision: 12, members: [seat(unloaded, MEMBER2)],
    });
    const disposed = leader.evolve({ kind: 'terminate', id: MEMBER2, commandId: 'dispose-second', expectedRevision: 12 });
    assert.equal(disposed.revision, 13);
    assert.deepEqual(seat(disposed, MEMBER2), {
      id: MEMBER2, template: 'worker', status: 'DISPOSED', generation: 2,
      history: [{ work: 'other-work', mode: 'async', status: 'cancelled' }],
    });
    rejects(() => secondGeneration2.get(), 'FORBIDDEN');
    rejects(() => secondGeneration2.result('other-work'), 'FORBIDDEN');
    rejects(() => leader.evolve({
      kind: 'assign', id: MEMBER2, work: 'late-work', mode: 'sync', commandId: 'late-assign', expectedRevision: 13,
    }), 'INVALID_TRANSITION');
    rejects(() => leader.evolve({ kind: 'unload', id: MEMBER2, commandId: 'late-unload', expectedRevision: 13 }), 'INVALID_TRANSITION');
    rejects(() => leader.evolve({ kind: 'terminate', id: MEMBER2, commandId: 'late-dispose', expectedRevision: 13 }), 'INVALID_TRANSITION');
    assert.deepEqual(leader.get(), disposed);

    const expectedTeam = disposed;
    const activeLeader = service(store.repository, leaderBinding, () => true);
    initialActivation.abort();
    assert.equal(initialCurrent(), false);
    rejects(() => leader.get(), 'FORBIDDEN');
    rejects(() => leader.result('sync-work'), 'FORBIDDEN');
    rejects(() => leader.create({ commandId: 'create-team', templates: ['worker'], limit: 4 }), 'FORBIDDEN');
    rejects(() => leader.evolve({
      kind: 'finish', id: MEMBER, work: 'async-work', commandId: 'finish-async', expectedRevision: 5, result: ASYNC_RESULT,
    }), 'FORBIDDEN');
    rejects(() => member.get(), 'FORBIDDEN');
    rejects(() => member.result('async-work'), 'FORBIDDEN');
    assert.deepEqual(activeLeader.get(), expectedTeam);
    assert.deepEqual(activeLeader.result('sync-work'), syncOutcome);
    assert.equal(activeLeader.result('other-work'), null);

    store.close();
    store = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId: LEADER_SESSION });
    assert.equal(store.instanceId, instanceId);
    assert.deepEqual(store.binding, leaderBinding);
    const resumedActivation = new AbortController();
    const resumedCurrent = (): boolean => !resumedActivation.signal.aborted;
    const restored = service(store.repository, leaderBinding, resumedCurrent);
    const resumedMember = service(store.repository, memberBinding, resumedCurrent, 1);
    const resumedSecond = service(store.repository, secondBinding, resumedCurrent, 2);
    const resumedStaleSecond = service(store.repository, secondBinding, resumedCurrent, 1);
    const resumedWrongGeneration = service(store.repository, memberBinding, resumedCurrent, 2);
    assert.deepEqual(restored.get(), expectedTeam);
    assert.deepEqual(resumedMember.get(), {
      id: TEAM, leader: LEADER, templates: ['worker'], limit: 4, revision: 13, members: [seat(expectedTeam, MEMBER)],
    });
    assert.deepEqual(restored.result('sync-work'), syncOutcome);
    assert.deepEqual(restored.result('async-work'), asyncOutcome);
    assert.equal(restored.result('other-work'), null);
    assert.deepEqual(resumedMember.result('async-work'), asyncOutcome);
    rejects(() => resumedSecond.get(), 'FORBIDDEN');
    rejects(() => resumedSecond.result('other-work'), 'FORBIDDEN');
    rejects(() => resumedStaleSecond.get(), 'FORBIDDEN');
    rejects(() => resumedStaleSecond.result('other-work'), 'FORBIDDEN');
    rejects(() => resumedWrongGeneration.get(), 'FORBIDDEN');
    rejects(() => resumedWrongGeneration.result('async-work'), 'FORBIDDEN');
    rejects(() => resumedSecond.result('async-work'), 'FORBIDDEN');

    assert.deepEqual(restored.create({ commandId: 'create-team', templates: ['worker'], limit: 4 }), expectedTeam);
    assert.deepEqual(restored.evolve({
      kind: 'finish', id: MEMBER, work: 'async-work', commandId: 'finish-async', expectedRevision: 5, result: ASYNC_RESULT,
    }), expectedTeam);
    rejects(() => restored.evolve({
      kind: 'finish', id: MEMBER, work: 'async-work', commandId: 'finish-async', expectedRevision: 5,
      result: { ...ASYNC_RESULT, meta: { retries: 2 } },
    }), 'STALE_REVISION');
    assert.deepEqual(restored.get(), expectedTeam);
    resumedActivation.abort();
    rejects(() => restored.get(), 'FORBIDDEN');
    rejects(() => restored.evolve({
      kind: 'finish', id: MEMBER, work: 'async-work', commandId: 'finish-async', expectedRevision: 5, result: ASYNC_RESULT,
    }), 'FORBIDDEN');
    rejects(() => resumedMember.get(), 'FORBIDDEN');
    rejects(() => resumedMember.result('sync-work'), 'FORBIDDEN');

    store.close();
    store = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId: MEMBER_SESSION });
    assert.deepEqual(store.binding, memberBinding);
    const finalActivation = new AbortController();
    const finalCurrent = (): boolean => !finalActivation.signal.aborted;
    const finalReader = service(store.repository, leaderBinding, finalCurrent);
    const finalMember = service(store.repository, memberBinding, finalCurrent, 1);
    assert.deepEqual(finalReader.get(), expectedTeam);
    assert.deepEqual(finalReader.result('sync-work'), syncOutcome);
    assert.deepEqual(finalReader.result('async-work'), asyncOutcome);
    assert.equal(finalReader.result('other-work'), null);
    assert.deepEqual(finalMember.result('async-work'), asyncOutcome);
    finalActivation.abort();
    rejects(() => finalReader.get(), 'FORBIDDEN');
    rejects(() => finalMember.result('sync-work'), 'FORBIDDEN');
  } finally {
    store.close();
  }
});
