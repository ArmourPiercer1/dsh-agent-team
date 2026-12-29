/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"delegate","evidence":["test:pass"],"tests":[
  ["v040-r51-delegate","R5.2 delegation persists work and launches at most once","Only a committed assignment can start work and repeated delegation never starts it again"]
]}]
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { openStore } from '@dsh-agent-team/storage';
import { DomainError } from '../../../packages/domain/src/index.ts';
import { createWorkService } from '../../../packages/runtime/src/application/work.ts';
import { createDelegator } from '../../../packages/runtime/src/composition/delegate.ts';
import { newHome, requireHome } from '../support/home.mjs';

const rejects = async (run, code) => {
  await assert.rejects(run, (error) => error instanceof DomainError && error.code === code);
};

test('R5.2 delegation persists work and launches at most once', async () => {
  const home = await newHome('team-delegate-home');
  const workspace = await newHome('team-delegate-space');
  await requireHome(home);
  await requireHome(workspace);
  let store = null;
  try {
    store = openStore({ home, workspace, mode: 'initialize' });
    const { instanceId } = store;
    const leaderBinding = { sessionId: 'delegate-leader', instanceId, role: 'leader', team: 'delegate-team', member: 'leader' };
    const workerBinding = { sessionId: 'delegate-worker', instanceId, role: 'member', team: 'delegate-team', member: 'worker' };
    const secondBinding = { sessionId: 'delegate-worker-two', instanceId, role: 'member', team: 'delegate-team', member: 'worker-two' };
    store.repository.transaction((tx) => {
      tx.bind({ ...leaderBinding });
      tx.bind({ ...workerBinding });
      tx.bind({ ...secondBinding });
    });
    const controller = new AbortController();
    const current = () => !controller.signal.aborted;
    const leaderWork = createWorkService(store.repository, leaderBinding, { current });
    const workerWork = createWorkService(store.repository, workerBinding, { current, generation: 1 });
    leaderWork.create({ commandId: 'create-team', templates: ['worker'], limit: 4 });
    leaderWork.evolve({ kind: 'create', id: 'worker', template: 'worker', commandId: 'create-worker', expectedRevision: 0 });
    leaderWork.evolve({ kind: 'create', id: 'worker-two', template: 'worker', commandId: 'create-worker-two', expectedRevision: 1 });

    const lookup = (work) => {
      const team = leaderWork.get();
      for (const member of team?.members ?? []) {
        const item = member.history.find((entry) => entry.work === work);
        if (item !== undefined) return { work, member: member.id, mode: item.mode, status: item.status, generation: member.generation };
      }
      return null;
    };
    const launches = [];
    let releaseWait;
    const launched = Promise.withResolvers();
    const launch = (request) => {
      launches.push({ ...request });
      if (request.work === 'unknown-work') throw new Error('launch outcome lost');
      if (request.work === 'cancelled-work') return new Promise((resolve) => { releaseWait = resolve; launched.resolve(); });
    };
    const delegator = createDelegator({ work: leaderWork, lookup, launch, signal: controller.signal });

    const syncRequest = { commandId: 'delegate-sync', member: 'worker', work: 'sync-work', mode: 'sync', expectedRevision: 2, generation: 1 };
    assert.deepEqual(await delegator.delegate(syncRequest), { work: 'sync-work', status: 'acknowledged' });
    assert.equal(launches.length, 1);
    assert.deepEqual(launches[0], { work: 'sync-work', member: 'worker', mode: 'sync', commandId: 'delegate-sync', generation: 1 });
    assert.equal(workerWork.get().members[0]?.active, 'sync-work');
    assert.deepEqual(await delegator.delegate(syncRequest), { work: 'sync-work', status: 'existing' });
    assert.equal(launches.length, 1);
    leaderWork.evolve({ kind: 'finish', id: 'worker', work: 'sync-work', commandId: 'finish-sync', expectedRevision: 3, result: { ok: true } });
    assert.deepEqual(workerWork.result('sync-work'), { work: 'sync-work', revision: 4, mode: 'sync', result: { ok: true } });
    assert.deepEqual(await delegator.sync({ member: 'worker', work: 'sync-work', commandId: 'delegate-sync', expectedRevision: 2, generation: 1 }), { work: 'sync-work', status: 'existing' });
    assert.equal(launches.length, 1);

    assert.deepEqual(await delegator.delegate({ commandId: 'delegate-async', member: 'worker', work: 'async-work', mode: 'async', expectedRevision: 4, generation: 1 }), { work: 'async-work', status: 'acknowledged' });
    assert.equal(launches.length, 2);
    assert.equal(launches[1]?.mode, 'async');
    leaderWork.evolve({ kind: 'finish', id: 'worker', work: 'async-work', commandId: 'finish-async', expectedRevision: 5 });

    const unknownRequest = { commandId: 'delegate-unknown', member: 'worker-two', work: 'unknown-work', mode: 'async', expectedRevision: 6, generation: 1 };
    assert.deepEqual(await delegator.delegate(unknownRequest), { work: 'unknown-work', status: 'unknown' });
    const afterUnknown = launches.length;
    assert.deepEqual(await delegator.delegate(unknownRequest), { work: 'unknown-work', status: 'existing' });
    assert.equal(launches.length, afterUnknown);

    const memberDelegator = createDelegator({ work: workerWork, lookup, launch, signal: controller.signal });
    const beforeDenied = launches.length;
    await rejects(() => memberDelegator.sync({ member: 'worker-two', work: 'unauthorized-work', commandId: 'unauthorized', expectedRevision: 7 }), 'FORBIDDEN');
    assert.equal(launches.length, beforeDenied);
    assert.equal(lookup('unauthorized-work'), null);

    const cancelController = new AbortController();
    const cancelling = createDelegator({ work: leaderWork, lookup, launch, signal: cancelController.signal });
    const cancelRequest = { commandId: 'delegate-cancel', member: 'worker', work: 'cancelled-work', mode: 'async', expectedRevision: 7, generation: 1 };
    const pending = cancelling.delegate(cancelRequest);
    await Promise.race([launched.promise, pending]);
    assert.equal(typeof releaseWait, 'function');
    const beforeCancel = launches.length;
    cancelController.abort();
    assert.deepEqual(await pending, { work: 'cancelled-work', status: 'cancelled' });
    assert.equal(launches.length, beforeCancel);
    releaseWait('started');
    assert.deepEqual(lookup('cancelled-work'), { work: 'cancelled-work', member: 'worker', mode: 'async', status: 'active', generation: 1 });
    assert.equal(workerWork.get().members[0]?.active, 'cancelled-work');
    const replay = createDelegator({ work: leaderWork, lookup, launch, signal: new AbortController().signal });
    assert.deepEqual(await replay.delegate(cancelRequest), { work: 'cancelled-work', status: 'existing' });
    assert.equal(launches.length, beforeCancel);

    leaderWork.evolve({ kind: 'archive', id: 'worker', commandId: 'archive-worker', expectedRevision: 8 });
    assert.equal(lookup('cancelled-work')?.status, 'cancelled');
    await rejects(() => replay.delegate(cancelRequest), 'INVALID_TRANSITION');
    assert.equal(launches.length, beforeCancel);

    leaderWork.evolve({ kind: 'finish', id: 'worker-two', work: 'unknown-work', commandId: 'finish-unknown', expectedRevision: 9 });
    leaderWork.evolve({ kind: 'archive', id: 'worker-two', commandId: 'archive-worker-two', expectedRevision: 10 });
    const beforeArchived = launches.length;
    await rejects(() => replay.sync({ member: 'worker-two', work: 'archived-work', commandId: 'archived', expectedRevision: 11 }), 'INVALID_TRANSITION');
    assert.equal(launches.length, beforeArchived);

    leaderWork.evolve({ kind: 'restore', id: 'worker-two', commandId: 'restore-worker-two', expectedRevision: 11 });
    leaderWork.evolve({ kind: 'unload', id: 'worker-two', commandId: 'unload-worker-two', expectedRevision: 12 });
    await rejects(() => replay.sync({ member: 'worker-two', work: 'gen-work', commandId: 'gen-one', expectedRevision: 13, generation: 1 }), 'FORBIDDEN');
    assert.deepEqual(await replay.sync({ member: 'worker-two', work: 'gen-work', commandId: 'gen-two', expectedRevision: 13, generation: 2 }), { work: 'gen-work', status: 'acknowledged' });

    const halted = new AbortController();
    halted.abort();
    const stopped = createDelegator({ work: leaderWork, lookup, launch, signal: halted.signal });
    const beforeStopped = launches.length;
    assert.deepEqual(await stopped.async({ member: 'worker', work: 'never-work', commandId: 'never', expectedRevision: 14 }), { work: 'never-work', status: 'cancelled' });
    assert.equal(launches.length, beforeStopped);
    assert.equal(lookup('never-work'), null);
  } finally {
    try {
      if (store !== null) store.close();
    } finally {
      await rm(await requireHome(home), { recursive: true });
      await rm(await requireHome(workspace), { recursive: true });
    }
  }
});
