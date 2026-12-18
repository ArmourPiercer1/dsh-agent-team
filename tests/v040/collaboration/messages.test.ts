/* v040-scenarios
[{"group":"collaboration","product":"team","host":"none","backend":"none","owner":"R4.4","variant":"messages","evidence":["test:pass"],"tests":[["R4.4-messages","R4.4 messages preserve FIFO delivery, unknown crash outcomes, and recovery","Exercises real storage bindings, 24 stable-ID messages, ordered claims, generation revocation, crash recovery, and idempotent event history."]]}]
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openStore } from '@dsh-agent-team/storage';
import { newHome } from '../support/home.mjs';
import { createWorkService } from '../../../packages/runtime/src/application/work.ts';
import { createMessages, MessageError, MESSAGE_ERROR_CODES as CODES } from '../../../packages/runtime/src/application/messages.ts';
import type { ClaimReceipt, Message, MessageBinding, MessageOutcome, SubmitMessage } from '../../../packages/runtime/src/application/messages.ts';

type Service = ReturnType<typeof createMessages>;
const durable = (opened: ReturnType<typeof openStore>): string => JSON.stringify([
  opened.db.prepare('SELECT session_id, instance_id, role, team, member FROM bindings ORDER BY session_id').all(),
  opened.db.prepare('SELECT subject, revision, value_json, applied_revision, pending_intent_json FROM subjects ORDER BY subject').all(),
  opened.db.prepare('SELECT subject, sequence, event_json FROM events ORDER BY subject, sequence').all(),
]);
const settle = (id: string, status: MessageOutcome['status'], detail: string, receipt: ClaimReceipt): MessageOutcome =>
  ({ id, status, detail, claimId: receipt.claimId, fence: receipt.fence });
const recoverArbitrary = (box: Service, value: string): readonly Message[] =>
  (box.recoverUnknown as unknown as (owner: string) => readonly Message[])(value);

test('R4.4 messages preserve FIFO delivery, unknown crash outcomes, and recovery', async () => {
  const homes: string[] = []; let store: ReturnType<typeof openStore> | undefined;
  try {
    const home = await newHome('collab-messages'); homes.push(home);
    const workspace = await newHome('collab-messages-ws'); homes.push(workspace);
    const first = openStore({ home, workspace, mode: 'initialize' }); store = first; let active = first;
    const instanceId = first.instanceId, team = 'team-r44', leader = 'leader-r44', member = 'member-r44';
    const leaderSession = 'session-leader-r44', memberSession = 'session-member-r44', subject = 'mailbox:team-r44';
    const idOf = (index: number): string => `msg-${String(index).padStart(2, '0')}`;
    const ids = Array.from({ length: 24 }, (_, index) => idOf(index));
    const memberIds = ids.filter((_, index) => index % 2 === 0), leaderIds = ids.filter((_, index) => index % 2 === 1);
    const bodyOf = (id: string): string => `delivery-payload:${id}:exact`;
    const ownerA = 'activation-a-r44', ownerB = 'activation-b-r44', ownerOther = 'observer-other-r44';
    const activationA = new AbortController(), currentA = (): boolean => !activationA.signal.aborted;
    first.repository.transaction((tx) => {
      tx.bind({ sessionId: leaderSession, instanceId, role: 'leader', team, member: leader });
      tx.bind({ sessionId: memberSession, instanceId, role: 'member', team, member });
    });
    const leaderBinding: MessageBinding = { sessionId: leaderSession, instanceId, role: 'leader', team, member: leader };
    const memberBinding: MessageBinding = { sessionId: memberSession, instanceId, role: 'member', team, member };
    const noWriteWith = (run: () => unknown, match: (error: unknown) => boolean): void => {
      const before = durable(active);
      assert.throws(run, match);
      assert.equal(durable(active), before);
    };
    const noWrite = (run: () => unknown, code: string): void =>
      noWriteWith(run, (error: unknown) => error instanceof MessageError && error.code === code);
    const noWriteStale = (run: () => unknown): void =>
      noWriteWith(run, (error: unknown) => error instanceof MessageError);
    const roster = createWorkService(first.repository, leaderBinding, { current: currentA });
    roster.create({ commandId: 'init', templates: ['worker'], limit: 2 });
    roster.evolve({ kind: 'create', id: member, template: 'worker', commandId: 'create', expectedRevision: 0 });
    const leaderBox = createMessages(first.repository, { subject, binding: leaderBinding, owner: ownerA, current: currentA });
    const memberBox = createMessages(first.repository, { subject, binding: memberBinding, generation: 1, owner: ownerA, current: currentA });
    const ownerless = { subject, binding: memberBinding, current: currentA } as unknown as Parameters<typeof createMessages>[1];
    noWrite(() => createMessages(first.repository, ownerless).query(), CODES.INVALID_INPUT);
    const currentless = { subject, binding: memberBinding, generation: 1, owner: ownerA } as unknown as Parameters<typeof createMessages>[1];
    noWrite(() => createMessages(first.repository, currentless).query(), CODES.INVALID_INPUT);
    const invalidCurrent = { subject, binding: memberBinding, generation: 1, owner: ownerA, current: true } as unknown as Parameters<typeof createMessages>[1];
    noWrite(() => createMessages(first.repository, invalidCurrent).query(), CODES.INVALID_INPUT);
    const duplicateRecovery = { subject, binding: memberBinding, generation: 1, owner: ownerA, current: currentA, interruptedOwner: ownerA } as unknown as Parameters<typeof createMessages>[1];
    noWrite(() => createMessages(first.repository, duplicateRecovery), CODES.INVALID_INPUT);
    noWrite(() => leaderBox.submit({ id: 'absent', recipient: 'not-a-member', body: 'refuse' }), CODES.FORBIDDEN);
    noWrite(() => createMessages(first.repository, { subject, binding: memberBinding, generation: 2, owner: ownerA, current: currentA }).query(), CODES.BINDING_MISMATCH);
    const badBindings: readonly MessageBinding[] = [
      { ...memberBinding, sessionId: 'session-unbound-r44' }, { ...memberBinding, role: 'leader' }, { ...memberBinding, member: 'member-other-r44' },
    ];
    for (const binding of badBindings) noWrite(() => createMessages(first.repository, { subject, binding, owner: ownerA, current: currentA }).query(), CODES.BINDING_MISMATCH);
    noWrite(() => memberBox.query({ recipient: leader }), CODES.FORBIDDEN);
    noWrite(() => memberBox.events(), CODES.FORBIDDEN);
    noWrite(() => memberBox.submit({ id: 'msg-forged', recipient: leader, body: 'forged', sender: leader } as unknown as SubmitMessage), CODES.INVALID_INPUT);
    const sent = ids.map((id, index) => {
      const fromLeader = index % 2 === 0;
      return (fromLeader ? leaderBox : memberBox).submit({ id, recipient: fromLeader ? member : leader, body: bodyOf(id) });
    });
    assert.deepEqual(sent.map(({ sequence }) => sequence), ids.map((_, index) => index + 1));
    const [sent0] = sent; assert.ok(sent0);
    assert.deepEqual(Object.keys(sent0), ['id', 'sequence', 'sender', 'recipient', 'body', 'status', 'detail']);
    assert.ok(sent.every((message, index) => message.status === 'queued' && message.detail === null && message.sender === (index % 2 === 0 ? leader : member) && message.recipient === (index % 2 === 0 ? member : leader)));
    const memberView = memberBox.query({ limit: 100 }), leaderView = leaderBox.query({ recipient: leader, limit: 100 });
    assert.deepEqual(memberView.messages.map(({ id, sender, sequence }) => [id, sender, sequence]), memberIds.map((id, index) => [id, leader, index * 2 + 1]));
    assert.deepEqual(leaderView.messages.map(({ id, sender, sequence }) => [id, sender, sequence]), leaderIds.map((id, index) => [id, member, (index + 1) * 2]));
    assert.deepEqual([memberView.counts.queued, leaderView.counts.queued], [12, 12]);
    const queuedSnapshot = durable(first);
    assert.deepEqual(leaderBox.submit({ id: ids[0], recipient: member, body: bodyOf(ids[0]) }), sent[0]);
    assert.equal(durable(first), queuedSnapshot);
    noWrite(() => leaderBox.submit({ id: ids[0], recipient: member, body: 'changed' }), CODES.MESSAGE_ID_CONFLICT);
    noWrite(() => memberBox.submit({ id: ids[0], recipient: member, body: bodyOf(ids[0]) }), CODES.MESSAGE_ID_CONFLICT);
    noWrite(() => leaderBox.submit({ id: ids[0], recipient: leader, body: bodyOf(ids[0]) }), CODES.MESSAGE_ID_CONFLICT);
    const memberClaim = memberBox.claim({ claimId: 'claim-member-1', limit: 4 });
    assert.deepEqual(Object.keys(memberClaim), ['claimId', 'fence', 'messages']); assert.equal(memberClaim.claimId, 'claim-member-1'); assert.ok(Number.isSafeInteger(memberClaim.fence) && memberClaim.fence > 0);
    assert.deepEqual(memberClaim.messages.map(({ id, sequence, status }) => [id, sequence, status]), memberIds.slice(0, 4).map((id, index) => [id, index * 2 + 1, 'claimed']));
    const [m0, m2, m4, m6] = memberClaim.messages; assert.ok(m0 && m2 && m4 && m6);
    const leaderClaim = leaderBox.claim({ claimId: 'claim-leader-1', limit: 3 });
    assert.deepEqual(leaderClaim.messages.map(({ id, sequence, status }) => [id, sequence, status]), leaderIds.slice(0, 3).map((id, index) => [id, (index + 1) * 2, 'claimed']));
    const [l1, l3, l5] = leaderClaim.messages; assert.ok(l1 && l3 && l5); assert.ok(leaderClaim.fence > memberClaim.fence);
    const claimedSnapshot = durable(first);
    assert.deepEqual(memberBox.claim({ claimId: 'claim-member-1', limit: 4 }), memberClaim);
    assert.equal(durable(first), claimedSnapshot);
    noWrite(() => memberBox.claim({ claimId: 'claim-member-1', limit: 3 }), CODES.MESSAGE_ID_CONFLICT);
    noWrite(() => memberBox.claim({ claimId: 'claim-member-2', limit: 4 }), CODES.OUTSTANDING_OUTCOMES);
    noWrite(() => leaderBox.recordOutcomes([settle(m0.id, 'delivered', 'spoof', memberClaim)]), CODES.MESSAGE_NOT_FOUND);
    const otherMember = createMessages(first.repository, { subject, binding: memberBinding, generation: 1, owner: ownerOther, current: currentA });
    assert.equal(durable(first), claimedSnapshot);
    noWrite(() => otherMember.claim({ claimId: 'claim-other', limit: 1 }), CODES.OUTSTANDING_OUTCOMES);
    noWrite(() => otherMember.recordOutcomes([settle(m0.id, 'delivered', 'other-owner', memberClaim)]), CODES.NOT_CLAIMED);
    noWrite(() => memberBox.recordOutcomes([{ id: m0.id, status: 'delivered', detail: 'x', claimId: memberClaim.claimId } as unknown as MessageOutcome]), CODES.INVALID_INPUT);
    noWrite(() => memberBox.recordOutcomes([{ id: m0.id, status: 'delivered', detail: 'x', fence: memberClaim.fence } as unknown as MessageOutcome]), CODES.INVALID_INPUT);
    noWrite(() => memberBox.recordOutcomes([{ ...settle(m0.id, 'delivered', 'x', memberClaim), extra: true } as unknown as MessageOutcome]), CODES.INVALID_INPUT);
    noWrite(() => recoverArbitrary(memberBox, ownerA), CODES.INVALID_INPUT);
    const unrecoveredSnapshot = durable(first);
    assert.deepEqual(memberBox.recoverUnknown(), []);
    assert.equal(durable(first), unrecoveredSnapshot);
    const writeEffect = async (message: Message): Promise<string> => {
      const name = `${message.id}.effect`, bytes = Buffer.from(message.body, 'utf8'), path = join(workspace, name);
      await writeFile(path, bytes, { mode: 0o600, flag: 'wx' });
      const stored = await readFile(path); assert.deepEqual(stored, bytes);
      return `effect:${name}:sha256:${createHash('sha256').update(stored).digest('hex')}`;
    };
    const deliverAll = async (box: Service, receipt: ClaimReceipt): Promise<readonly Message[]> => {
      const outcomes: MessageOutcome[] = [];
      for (const message of receipt.messages) outcomes.push(settle(message.id, 'delivered', await writeEffect(message), receipt));
      return box.recordOutcomes(outcomes);
    };
    const deliverClaim = async (box: Service, claimId: string, limit: number, expectedIds: readonly string[]): Promise<ClaimReceipt> => {
      const receipt = box.claim({ claimId, limit });
      assert.deepEqual(receipt.messages.map(({ id }) => id), expectedIds);
      assert.deepEqual((await deliverAll(box, receipt)).map(({ status }) => status), expectedIds.map(() => 'delivered'));
      return receipt;
    };
    const m0Detail = await writeEffect(m0); const memberSettled = memberBox.recordOutcomes([
      settle(m0.id, 'delivered', m0Detail, memberClaim),
      settle(m2.id, 'failed', 'permanent-rejection', memberClaim),
      settle(m4.id, 'unknown', 'transport-ack-lost', memberClaim),
    ]);
    assert.deepEqual(memberSettled.map(({ id, status, detail }) => [id, status, detail]), [[m0.id, 'delivered', m0Detail], [m2.id, 'failed', 'permanent-rejection'], [m4.id, 'unknown', 'transport-ack-lost']]);
    const l1Detail = await writeEffect(l1);
    const leaderSettled = leaderBox.recordOutcomes([settle(l1.id, 'delivered', l1Detail, leaderClaim)]); assert.deepEqual(leaderSettled.map(({ id, status }) => [id, status]), [[l1.id, 'delivered']]);
    assert.deepEqual(memberBox.query({ limit: 100 }).counts, { queued: 8, claimed: 1, delivered: 1, failed: 1, unknown: 1 });
    assert.deepEqual(leaderBox.query({ recipient: leader, limit: 100 }).counts, { queued: 9, claimed: 2, delivered: 1, failed: 0, unknown: 0 });
    const settledSnapshot = durable(first);
    assert.deepEqual(memberBox.recordOutcomes([settle(m0.id, 'delivered', m0Detail, memberClaim)]), [memberSettled[0]]);
    assert.equal(durable(first), settledSnapshot);
    noWrite(() => memberBox.recordOutcomes([settle(m0.id, 'failed', m0Detail, memberClaim)]), CODES.OUTCOME_CONFLICT);
    noWrite(() => memberBox.recordOutcomes([{ ...settle(m0.id, 'delivered', m0Detail, memberClaim), fence: memberClaim.fence + 1 }]), CODES.OUTCOME_CONFLICT);
    noWrite(() => memberBox.recordOutcomes([settle(m6.id, 'delivered', 'must-roll-back', memberClaim), settle(m0.id, 'failed', 'conflict', memberClaim)]), CODES.OUTCOME_CONFLICT);
    activationA.abort();
    assert.equal(currentA(), false);
    noWriteStale(() => memberBox.query({ limit: 100 }));
    noWriteStale(() => memberBox.submit({ id: 'msg-stale', recipient: leader, body: 'stale' }));
    noWriteStale(() => memberBox.claim({ claimId: 'claim-stale', limit: 1 }));
    noWriteStale(() => memberBox.recordOutcomes([settle(m6.id, 'delivered', 'stale', memberClaim)]));
    noWriteStale(() => memberBox.recoverUnknown());
    noWriteStale(() => memberBox.events());
    noWriteStale(() => leaderBox.query({ recipient: leader }));
    noWriteStale(() => leaderBox.submit({ id: 'msg-stale-leader', recipient: member, body: 'stale' }));
    noWriteStale(() => leaderBox.claim({ claimId: 'claim-stale-leader', limit: 1 }));
    noWriteStale(() => leaderBox.recordOutcomes([settle(l3.id, 'delivered', 'stale', leaderClaim)]));
    noWriteStale(() => leaderBox.recoverUnknown());
    noWriteStale(() => leaderBox.events());
    first.close(); store = undefined;
    const resumed = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId: memberSession }); store = resumed; active = resumed;
    assert.equal(resumed.instanceId, instanceId); assert.deepEqual(resumed.binding, memberBinding);
    const activationB = new AbortController(), currentB = (): boolean => !activationB.signal.aborted;
    const resumedLeader = createMessages(resumed.repository, { subject, binding: leaderBinding, owner: ownerB, current: currentB, interruptedOwner: ownerA });
    const resumedMember = createMessages(resumed.repository, { subject, binding: memberBinding, generation: 1, owner: ownerB, current: currentB, interruptedOwner: ownerA });
    assert.deepEqual(resumedMember.query({ limit: 100 }).counts, { queued: 8, claimed: 1, delivered: 1, failed: 1, unknown: 1 });
    const resumedSnapshot = durable(resumed);
    assert.deepEqual(resumedLeader.submit({ id: m0.id, recipient: member, body: m0.body }), memberSettled[0]); assert.equal(durable(resumed), resumedSnapshot);
    noWrite(() => resumedMember.recordOutcomes([settle(m6.id, 'delivered', 'wrong-owner', memberClaim)]), CODES.NOT_CLAIMED);
    const sameRecoveryOwner = { subject, binding: memberBinding, generation: 1, owner: ownerB, current: currentB, interruptedOwner: ownerB } as unknown as Parameters<typeof createMessages>[1];
    noWrite(() => createMessages(resumed.repository, sameRecoveryOwner), CODES.INVALID_INPUT);
    noWrite(() => recoverArbitrary(resumedMember, ownerA), CODES.INVALID_INPUT);
    const observer = createMessages(resumed.repository, { subject, binding: memberBinding, generation: 1, owner: ownerB, current: currentB });
    const observerSnapshot = durable(resumed);
    assert.deepEqual(observer.recoverUnknown(), []); assert.equal(durable(resumed), observerSnapshot);
    noWrite(() => recoverArbitrary(observer, ownerA), CODES.INVALID_INPUT);
    assert.deepEqual(resumedMember.recoverUnknown().map(({ id, status, detail }) => [id, status, detail]), [[m6.id, 'unknown', 'interrupted']]);
    const memberRecoveredSnapshot = durable(resumed);
    assert.deepEqual(resumedMember.recoverUnknown(), []); assert.equal(durable(resumed), memberRecoveredSnapshot);
    assert.deepEqual(resumedLeader.recoverUnknown().map(({ id, status, detail }) => [id, status, detail]), [[l3.id, 'unknown', 'interrupted'], [l5.id, 'unknown', 'interrupted']]);
    const leaderRecoveredSnapshot = durable(resumed);
    assert.deepEqual(resumedLeader.recoverUnknown(), []); assert.equal(durable(resumed), leaderRecoveredSnapshot);
    const protectedMember = resumedMember.query({ limit: 100 }).messages.filter(({ id }) => id === m0.id || id === m2.id || id === m4.id);
    assert.deepEqual(protectedMember.map(({ id, status, detail }) => [id, status, detail]), [[m0.id, 'delivered', m0Detail], [m2.id, 'failed', 'permanent-rejection'], [m4.id, 'unknown', 'transport-ack-lost']]);
    const protectedLeader = resumedLeader.query({ recipient: leader, limit: 100 }).messages.filter(({ id }) => id === l1.id || id === l3.id || id === l5.id);
    assert.deepEqual(protectedLeader.map(({ id, status, detail }) => [id, status, detail]), [[l1.id, 'delivered', l1Detail], [l3.id, 'unknown', 'interrupted'], [l5.id, 'unknown', 'interrupted']]);
    const revokedMember = createMessages(resumed.repository, { subject, binding: memberBinding, generation: 1, owner: ownerA, current: currentA });
    noWriteStale(() => revokedMember.recordOutcomes([settle(m6.id, 'delivered', 'late', memberClaim)]));
    noWriteStale(() => revokedMember.query({ limit: 100 }));
    await deliverClaim(resumedMember, 'claim-member-2', 4, memberIds.slice(4, 8));
    await deliverClaim(resumedMember, 'claim-member-3', 100, memberIds.slice(8));
    await deliverClaim(resumedLeader, 'claim-leader-2', 5, leaderIds.slice(3, 8));
    await deliverClaim(resumedLeader, 'claim-leader-3', 100, leaderIds.slice(8));
    const finalMember = resumedMember.query({ limit: 100 }), finalLeader = resumedLeader.query({ recipient: leader, limit: 100 });
    assert.deepEqual(finalMember.counts, { queued: 0, claimed: 0, delivered: 9, failed: 1, unknown: 2 });
    assert.deepEqual(finalLeader.counts, { queued: 0, claimed: 0, delivered: 10, failed: 0, unknown: 2 });
    noWrite(() => resumedMember.events(0, 1000), CODES.FORBIDDEN);
    noWrite(() => resumedMember.query({ recipient: leader }), CODES.FORBIDDEN);
    const delivered = [...finalMember.messages, ...finalLeader.messages].filter(({ status }) => status === 'delivered');
    assert.equal(delivered.length, 19); assert.deepEqual((await readdir(workspace)).sort(), delivered.map(({ id }) => `${id}.effect`).sort());
    const historySnapshot = durable(resumed), history = resumedLeader.events(0, 1000); assert.equal(durable(resumed), historySnapshot);
    assert.deepEqual([history.filter(({ type }) => type === 'message.submitted').length, history.filter(({ type }) => type === 'message.claimed').length, history.filter(({ type }) => type === 'message.outcome').length], [24, 24, 24]);
    assert.deepEqual(history.filter(({ type, body }) => type === 'message.outcome' && body.id === m4.id).map(({ body }) => body.status), ['unknown']);
    assert.deepEqual(history.filter(({ type, body }) => type === 'message.outcome' && body.id === m6.id).map(({ body }) => body.status), ['unknown']);
    assert.deepEqual(history.filter(({ type, body }) => type === 'message.outcome' && body.id === m0.id).map(({ body }) => [body.status, body.detail]), [['delivered', m0Detail]]);
    assert.deepEqual(history.filter(({ type, body }) => type === 'message.outcome' && body.id === l1.id).map(({ body }) => [body.status, body.detail]), [['delivered', l1Detail]]);
    assert.equal(history.filter(({ type, body }) => type === 'message.claimed' && body.id === m6.id).length, 1);
    const currentRoster = createWorkService(resumed.repository, leaderBinding, { current: currentB });
    currentRoster.evolve({ kind: 'terminate', id: member, expectedRevision: 1, commandId: 'retire' });
    const afterTermination = durable(resumed);
    const retry = { id: m0.id, recipient: member, body: bodyOf(m0.id) };
    assert.deepEqual(resumedLeader.submit(retry), finalMember.messages.find(message => message.id === m0.id));
    assert.equal(durable(resumed), afterTermination);
    noWrite(() => resumedLeader.submit({ ...retry, id: 'new-after-termination' }), CODES.FORBIDDEN);
    noWrite(() => resumedMember.query(), CODES.BINDING_MISMATCH);
  } finally {
    try { store?.close(); } finally { await Promise.all(homes.map((path) => rm(path, { recursive: true, force: true }))); }
  }
});
