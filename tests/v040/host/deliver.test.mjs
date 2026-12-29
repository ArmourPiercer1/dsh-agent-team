/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"deliver","evidence":["test:pass"],"tests":[
  ["v040-r51-deliver","R5.1 delivers claimed member messages through the injected host","Only the current claim confirms the outcome for a delivered member message"]
]}]
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { openStore } from '@dsh-agent-team/storage';
import { newHome, requireHome } from '../support/home.mjs';
import { createWorkService } from '../../../packages/runtime/src/application/work.ts';
import { createMessages } from '../../../packages/runtime/src/application/messages.ts';
import { createMessageDelivery } from '../../../packages/runtime/src/composition/deliver.ts';

test('R5.1 delivers claimed member messages through the injected host', async () => {
  const homes = [];
  let store;
  try {
    const home = await requireHome(await newHome('deliver-r51'));
    homes.push(home);
    const workspace = await requireHome(await newHome('deliver-ws-r51'));
    homes.push(workspace);
    store = openStore({ home, workspace, mode: 'initialize' });
    const { instanceId, repository } = store;
    const team = 'team-r51', leader = 'leader-r51', member = 'member-r51';
    const leaderBinding = { sessionId: 'session-leader-r51', instanceId, role: 'leader', team, member: leader };
    const memberBinding = { sessionId: 'session-member-r51', instanceId, role: 'member', team, member };
    const subject = 'mailbox:team-r51', owner = 'delivery-r51';
    const activation = new AbortController(), current = () => !activation.signal.aborted;
    repository.transaction((tx) => {
      tx.bind(leaderBinding);
      tx.bind(memberBinding);
    });
    const roster = createWorkService(repository, leaderBinding, { current });
    roster.create({ commandId: 'init-r51', templates: ['worker'], limit: 2 });
    roster.evolve({ kind: 'create', id: member, template: 'worker', commandId: 'create-r51', expectedRevision: 0 });
    const leaderBox = createMessages(repository, { subject, binding: leaderBinding, owner, current });
    const memberBox = createMessages(repository, { subject, binding: memberBinding, generation: 1, owner, current });
    const calls = [];
    let reply = () => [];
    const host = {
      send(batch, signal) {
        calls.push({ ids: batch.map(({ id }) => id), signal });
        return reply(batch, signal);
      },
    };
    const delivery = createMessageDelivery(memberBox, host);
    const deliverOnce = async (claimId, options = {}) => {
      const before = calls.length;
      const result = await delivery.deliver({ claimId, ...options });
      assert.equal(calls.length, before + 1);
      return result;
    };

    const ids = Array.from({ length: 24 }, (_, index) => `msg-${String(index).padStart(2, '0')}`);
    for (const id of ids) leaderBox.submit({ id, recipient: member, body: `body:${id}` });
    reply = (batch) => batch.slice().reverse().map(({ id, sequence }) => ({ id, status: 'delivered', detail: `ack:${sequence}` }));
    const first = await deliverOnce('claim-24');
    assert.equal(first.status, 'recorded');
    assert.deepEqual(calls[0].ids, ids);
    assert.deepEqual(first.outcomes.map(({ id }) => id), ids);
    assert.ok(first.outcomes.every(({ status, detail }, index) => status === 'delivered' && detail === `ack:${index + 1}`));
    const initial = memberBox.query({ limit: 100 });
    assert.deepEqual(initial.counts, { queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0 });
    assert.deepEqual(initial.messages.map(({ id }) => id), ids);

    memberBox.submit({ id: 'to-leader', recipient: leader, body: 'only-leader' });
    const leaderDelivery = createMessageDelivery(leaderBox, host);
    reply = (batch) => [{ id: batch[0].id, status: 'delivered' }];
    const isolated = await leaderDelivery.deliver({ claimId: 'leader-claim' });
    assert.deepEqual(isolated.outcomes.map(({ id, status }) => [id, status]), [['to-leader', 'delivered']]);
    assert.equal(leaderBox.query({ recipient: leader, limit: 100 }).counts.delivered, 1);
    assert.equal(memberBox.query({ limit: 100 }).counts.delivered, 24);
    assert.equal(calls.length, 2);

    leaderBox.submit({ id: 'busy-flight', recipient: member, body: 'busy' });
    let resolveBusy;
    reply = () => new Promise((resolve) => { resolveBusy = resolve; });
    const flight = delivery.deliver({ claimId: 'busy-flight-claim' });
    assert.equal((await delivery.deliver({ claimId: 'busy-other' })).status, 'busy');
    assert.equal(calls.length, 3);
    resolveBusy([{ id: 'busy-flight', status: 'delivered' }]);
    assert.equal((await flight).status, 'recorded');
    assert.equal(calls.length, 3);

    leaderBox.submit({ id: 'host-busy', recipient: member, body: 'host-busy' });
    reply = () => ({ refused: 'busy' });
    let result = await deliverOnce('host-busy-claim');
    assert.deepEqual([result.outcomes[0].status, result.outcomes[0].detail], ['failed', 'busy']);

    leaderBox.submit({ id: 'host-offline', recipient: member, body: 'host-offline' });
    reply = () => ({ refused: 'offline', detail: 'member offline' });
    result = await deliverOnce('host-offline-claim');
    assert.deepEqual([result.outcomes[0].status, result.outcomes[0].detail], ['failed', 'member offline']);

    leaderBox.submit({ id: 'host-canceled', recipient: member, body: 'host-canceled' });
    reply = (batch) => [{ id: batch[0].id, status: 'canceled' }];
    result = await deliverOnce('host-canceled-claim');
    assert.deepEqual([result.outcomes[0].status, result.outcomes[0].detail], ['failed', 'canceled']);

    leaderBox.submit({ id: 'empty-response', recipient: member, body: 'empty' });
    reply = () => [];
    result = await deliverOnce('empty-claim');
    assert.deepEqual([result.outcomes[0].status, result.outcomes[0].detail], ['unknown', 'missing-receipt']);

    leaderBox.submit({ id: 'stale-target', recipient: member, body: 'stale' });
    reply = (batch) => [{ id: 'msg-00', status: 'delivered' }, { id: batch[0].id, status: 'delivered' }];
    result = await deliverOnce('stale-claim');
    assert.deepEqual([result.outcomes[0].status, result.outcomes[0].detail], ['unknown', 'invalid-receipt']);

    leaderBox.submit({ id: 'late-cancel', recipient: member, body: 'late' });
    let resolveLate;
    reply = () => new Promise((resolve) => { resolveLate = resolve; });
    const cancel = new AbortController();
    const waiting = delivery.deliver({ claimId: 'cancel-claim', signal: cancel.signal });
    cancel.abort();
    resolveLate([{ id: 'late-cancel', status: 'delivered' }]);
    result = await waiting;
    assert.deepEqual([result.outcomes[0].status, result.outcomes[0].detail], ['unknown', 'canceled']);
    assert.equal(calls.length, 9);

    leaderBox.submit({ id: 'released-1', recipient: member, body: 'release' });
    let resolveRelease;
    reply = () => new Promise((resolve) => { resolveRelease = resolve; });
    const held = delivery.deliver({ claimId: 'release-claim' });
    delivery.release();
    resolveRelease([{ id: 'released-1', status: 'delivered' }]);
    const released = await held;
    assert.equal(released.status, 'released');
    assert.deepEqual(released.outcomes, []);
    assert.equal(calls.length, 10);
    assert.equal(memberBox.query({ limit: 100 }).messages.find(({ id }) => id === 'released-1').status, 'claimed');
    assert.equal((await delivery.deliver()).status, 'released');
    assert.equal(calls.length, 10);

    memberBox.submit({ id: 'pre-cancel', recipient: leader, body: 'queued' });
    const preCanceled = new AbortController();
    preCanceled.abort();
    const skipped = await leaderDelivery.deliver({ claimId: 'pre-cancel-claim', signal: preCanceled.signal });
    assert.equal(skipped.status, 'canceled');
    assert.equal(calls.length, 10);
    assert.equal(leaderBox.query({ recipient: leader, limit: 100 }).messages.find(({ id }) => id === 'pre-cancel').status, 'queued');
    leaderDelivery.release();
  } finally {
    try {
      store?.close();
    } finally {
      await Promise.all(homes.map(async path => rm(await requireHome(path), { recursive: true })));
    }
  }
});
