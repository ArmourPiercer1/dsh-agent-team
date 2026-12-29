/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"member","evidence":["test:pass"],"tests":[["R4.1-member","R4.1 member domain keeps identities, authorization, and lifecycle history","Validates frozen team state, unique leader authorization, independent same-template members, global work uniqueness, archive and restore, unload generation changes, and terminal termination with preserved history."]]}]
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTeam, evolve, DomainError } from '../../../packages/domain/src/index.ts';
import type { Member, MemberAction, TeamState } from '../../../packages/domain/src/index.ts';

type Instance = Readonly<{ id: string; templateId: string; session: string }>;
type Step = Readonly<{
  action: 'create' | 'delegate' | 'settle' | 'archive' | 'restore' | 'dispose'; id: string; work?: string; refused?: boolean; stopBeforeArchive?: string;
  states: Readonly<Record<string, Member['status']>>; starts: readonly string[];
}>;
type Trace = Readonly<{
  blueprintId: string; leader: Readonly<{ id: string; templateId: string }>; instances: readonly Instance[];
  steps: readonly Step[]; history: Readonly<Record<string, readonly string[]>>;
}>;

const trace = JSON.parse(readFileSync(new URL('./member-trace.json', import.meta.url), 'utf8')) as Trace;
const actor = trace.leader.id;
const memberOf = (team: TeamState, id: string): Member => { const member = team.members.find((item) => item.id === id); assert.ok(member, `missing member ${id}`); return member; };
const activeWorks = (team: TeamState): string[] => team.members.flatMap(({ active }) => active === undefined ? [] : [active]);
const rejects = (run: () => unknown, code: string): void => { assert.throws(run, (error: unknown) => error instanceof DomainError && error.code === code); };
function assertFrozen(team: TeamState): void {
  assert.ok(Object.isFrozen(team) && Object.isFrozen(team.members));
  for (const member of team.members) assert.ok(Object.isFrozen(member) && Object.isFrozen(member.history) && member.history.every((entry) => Object.isFrozen(entry)));
}

function actionFor(step: Step): MemberAction {
  const base = { actor, id: step.id };
  if (step.action === 'create') return { ...base, kind: 'create', template: trace.instances.find((item) => item.id === step.id)!.templateId };
  if (step.action === 'delegate') return { ...base, kind: 'assign', work: step.work!, mode: 'async' };
  if (step.action === 'settle') return { ...base, kind: 'finish', work: step.work! };
  return { ...base, kind: step.action === 'dispose' ? 'terminate' : step.action };
}

function assertStep(team: TeamState, step: Step, beforeActive: readonly string[]): void {
  const states = Object.fromEntries(team.members.map((member): [string, Member['status']] => [member.id, member.status]));
  assert.deepEqual(states, step.states);
  assert.deepEqual(activeWorks(team).filter((work) => !beforeActive.includes(work)), step.starts);
  assertFrozen(team);
}

test('R4.1 member domain keeps identities, authorization, and lifecycle history', () => {
  const templates = [...new Set([trace.leader.templateId, ...trace.instances.map(({ templateId }) => templateId)])];
  let team = createTeam({ id: trace.blueprintId, leader: actor, templates, limit: trace.instances.length });
  assert.equal(team.leader, actor); assert.deepEqual(team.members, []); assertFrozen(team);
  rejects(() => evolve(team, { kind: 'create', actor, id: actor, template: trace.instances[0].templateId }), 'MEMBER_EXISTS');
  for (const step of trace.steps) {
    const before = team;
    const beforeActive = activeWorks(before);
    if (step.stopBeforeArchive !== undefined) assert.equal(memberOf(before, step.id).active, step.stopBeforeArchive);
    const run = () => evolve(before, actionFor(step));
    if (step.refused) {
      rejects(run, 'INVALID_TRANSITION');
      assert.equal(team, before);
    } else {
      team = run();
      assert.equal(team.revision, before.revision + 1);
    }
    assertStep(team, step, beforeActive);
    if (step.stopBeforeArchive !== undefined) assert.equal(memberOf(team, step.id).history.find(({ work }) => work === step.stopBeforeArchive)?.status, 'cancelled');
  }
  const histories = Object.fromEntries(team.members.map((member): [string, string[]] => [trace.instances.find(({ id }) => id === member.id)!.session, member.history.map(({ work }) => work)]));
  assert.deepEqual(histories, trace.history);
  const [a, b] = trace.instances.map(({ id }) => memberOf(team, id));
  assert.equal(a.template, trace.instances[0].templateId); assert.equal(b.template, trace.instances[1].templateId); assert.equal(a.template, b.template);
  assert.deepEqual(a.history.map(({ work, status }) => [work, status]), [['a1', 'cancelled'], ['a2', 'finished']]);
  assert.deepEqual(b.history.map(({ work, status }) => [work, status]), [['b1', 'active']]);
  const unloaded = evolve(team, { kind: 'unload', actor, id: b.id });
  const reloaded = memberOf(unloaded, b.id);
  assert.equal(reloaded.generation, b.generation + 1);
  assert.deepEqual({ ...reloaded, generation: b.generation }, b);
  assert.deepEqual(memberOf(unloaded, a.id), a); assert.equal(unloaded.revision, team.revision + 1); assertFrozen(unloaded);
  const finished = evolve(team, { kind: 'finish', actor, id: b.id, work: 'b1' });
  const done = memberOf(finished, b.id);
  assert.equal(done.status, 'SETTLED'); assert.equal(done.active, undefined);
  assert.deepEqual(done.history.map(({ work, status }) => [work, status]), [['b1', 'finished']]);
  assert.deepEqual(memberOf(finished, a.id), a); assert.equal(finished.revision, team.revision + 1); assertFrozen(finished);
  rejects(() => evolve(finished, { kind: 'assign', actor, id: b.id, work: 'a1', mode: 'sync' }), 'WORK_EXISTS');
  rejects(() => evolve(finished, { kind: 'assign', actor: 'another', id: b.id, work: 'fresh', mode: 'sync' }), 'FORBIDDEN');
});
