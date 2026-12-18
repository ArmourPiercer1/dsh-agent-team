import { DomainError, DOMAIN_ERROR_CODES } from './errors.ts';
import type { DomainErrorCode } from './errors.ts';
export { DomainError, DOMAIN_ERROR_CODES };
export type { DomainErrorCode };

export type MemberStatus = 'CREATED' | 'RUNNING' | 'SETTLED' | 'ARCHIVED' | 'DISPOSED';
export type AssignmentMode = 'sync' | 'async';
export type AssignmentStatus = 'active' | 'finished' | 'cancelled';
export type Assignment = Readonly<{ work: string; mode: AssignmentMode; status: AssignmentStatus }>;
export type Member = Readonly<{ id: string; template: string; status: MemberStatus; generation: number; active?: string; history: readonly Assignment[] }>;
export type TeamState = Readonly<{ id: string; leader: string; templates: readonly string[]; limit: number; revision: number; members: readonly Member[] }>;
export type CreateTeamInput = Readonly<{ id: string; leader: string; templates: readonly string[]; limit: number }>;
export type MemberAction =
  | Readonly<{ kind: 'create'; actor: string; id: string; template: string }>
  | Readonly<{ kind: 'assign'; actor: string; id: string; work: string; mode: AssignmentMode }>
  | Readonly<{ kind: 'finish'; actor: string; id: string; work: string }>
  | Readonly<{ kind: 'archive' | 'restore' | 'terminate' | 'unload'; actor: string; id: string }>;

type Plain = Record<string, unknown>;
function fail(code: DomainErrorCode, message: string): never { throw new DomainError(code, message); }
function own(value: Plain, key: string): boolean { return Object.prototype.hasOwnProperty.call(value, key); }
function isPlain(value: unknown): value is Plain {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function isArray(value: unknown): value is readonly unknown[] { return Array.isArray(value); }
function hasKeys(value: Plain, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(value);
  return required.every((key) => own(value, key)) && keys.every((key) => required.includes(key) || optional.includes(key));
}
function isText(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function isPositiveSafeInt(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function isNonNegativeSafeInt(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0; }
function isMemberStatus(value: unknown): value is MemberStatus { return value === 'CREATED' || value === 'RUNNING' || value === 'SETTLED' || value === 'ARCHIVED' || value === 'DISPOSED'; }
function isMode(value: unknown): value is AssignmentMode { return value === 'sync' || value === 'async'; }
function isAssignmentStatus(value: unknown): value is AssignmentStatus { return value === 'active' || value === 'finished' || value === 'cancelled'; }

function freezeAssignment(work: string, mode: AssignmentMode, status: AssignmentStatus): Assignment {
  return Object.freeze({ work, mode, status });
}

function freezeMember(id: string, template: string, status: MemberStatus, generation: number, history: readonly Assignment[], active?: string): Member {
  const frozenHistory = Object.freeze(history.slice());
  if (active === undefined) return Object.freeze({ id, template, status, generation, history: frozenHistory });
  return Object.freeze({ id, template, status, generation, active, history: frozenHistory });
}

function readAssignment(raw: unknown): Assignment {
  if (!isPlain(raw)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Assignment must be an object');
  if (!hasKeys(raw, ['work', 'mode', 'status'])) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Malformed assignment fields');
  const { work, mode, status } = raw;
  if (!isText(work) || !isMode(mode) || !isAssignmentStatus(status)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Malformed assignment value');
  return freezeAssignment(work, mode, status);
}

function readMember(raw: unknown, templates: ReadonlySet<string>, workIds: Set<string>): Member {
  if (!isPlain(raw)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Member must be an object');
  if (!hasKeys(raw, ['id', 'template', 'status', 'generation', 'history'], ['active'])) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Malformed member fields');
  const { id, template, status, generation, history: rawHistory } = raw;
  if (!isText(id) || !isText(template) || !templates.has(template)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Invalid member identity or template');
  if (!isMemberStatus(status) || !isPositiveSafeInt(generation) || !isArray(rawHistory)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Invalid member state');
  const history: Assignment[] = [];
  let activeInHistory: string | undefined;
  let lastWork: string | undefined;
  for (const item of rawHistory) {
    const assignment = readAssignment(item);
    if (workIds.has(assignment.work)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Duplicate work id in team state');
    workIds.add(assignment.work);
    if (assignment.status === 'active') {
      if (activeInHistory !== undefined) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Multiple active assignments');
      activeInHistory = assignment.work;
    }
    lastWork = assignment.work;
    history.push(assignment);
  }
  let active: string | undefined;
  if (own(raw, 'active')) {
    const value = raw.active;
    if (!isText(value)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Invalid active work');
    active = value;
  }
  if (status === 'RUNNING') {
    if (active === undefined || activeInHistory !== active || lastWork !== active) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Running member needs one trailing active assignment');
  } else if (active !== undefined || activeInHistory !== undefined) {
    fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Inactive member cannot have active work');
  }
  if (status === 'CREATED' && history.length > 0) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Created member cannot have history');
  return freezeMember(id, template, status, generation, history, active);
}

function readTemplates(raw: unknown, code: DomainErrorCode): readonly string[] {
  if (!isArray(raw) || raw.length === 0) fail(code, 'Templates must be a non-empty array');
  const templates: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isText(item) || seen.has(item)) fail(code, 'Templates must be unique non-empty strings');
    seen.add(item);
    templates.push(item);
  }
  return Object.freeze(templates);
}

function readTeam(raw: unknown): TeamState {
  if (!isPlain(raw)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Team must be an object');
  if (!hasKeys(raw, ['id', 'leader', 'templates', 'limit', 'revision', 'members'])) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Malformed team fields');
  const { id, leader, templates: rawTemplates, limit, revision, members: rawMembers } = raw;
  if (!isText(id) || !isText(leader) || !isPositiveSafeInt(limit) || !isNonNegativeSafeInt(revision)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Invalid team scalar');
  if (!isArray(rawMembers)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Invalid team members');
  const templates = readTemplates(rawTemplates, DOMAIN_ERROR_CODES.INVALID_STATE);
  const templateSet = new Set(templates);
  const memberIds = new Set<string>();
  const workIds = new Set<string>();
  const members: Member[] = [];
  for (const item of rawMembers) {
    const member = readMember(item, templateSet, workIds);
    if (member.id === leader || memberIds.has(member.id)) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Member ids must be unique and distinct from leader');
    memberIds.add(member.id);
    members.push(member);
  }
  if (members.length > limit) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Team exceeds member limit');
  return Object.freeze({ id, leader, templates, limit, revision, members: Object.freeze(members) });
}

function readCreateInput(raw: unknown): CreateTeamInput {
  if (!isPlain(raw)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Team input must be an object');
  if (!hasKeys(raw, ['id', 'leader', 'templates', 'limit'])) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Malformed team input fields');
  const { id, leader, templates: rawTemplates, limit } = raw;
  if (!isText(id) || !isText(leader) || !isPositiveSafeInt(limit)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Invalid team input');
  const templates = readTemplates(rawTemplates, DOMAIN_ERROR_CODES.INVALID_INPUT);
  return Object.freeze({ id, leader, templates, limit });
}

export function createTeam(input: CreateTeamInput): TeamState {
  const seed = readCreateInput(input);
  return Object.freeze({ id: seed.id, leader: seed.leader, templates: seed.templates, limit: seed.limit, revision: 0, members: Object.freeze([]) });
}

function readAction(raw: unknown): MemberAction {
  if (!isPlain(raw)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Action must be an object');
  const actor = raw.actor;
  const kind = raw.kind;
  if (!isText(actor) || typeof kind !== 'string') fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Action requires actor and kind');
  switch (kind) {
    case 'create':
      if (!hasKeys(raw, ['kind', 'actor', 'id', 'template']) || !isText(raw.id) || !isText(raw.template)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Invalid create action');
      return Object.freeze({ kind, actor, id: raw.id, template: raw.template });
    case 'assign':
      if (!hasKeys(raw, ['kind', 'actor', 'id', 'work', 'mode']) || !isText(raw.id) || !isText(raw.work) || !isMode(raw.mode)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Invalid assign action');
      return Object.freeze({ kind, actor, id: raw.id, work: raw.work, mode: raw.mode });
    case 'finish':
      if (!hasKeys(raw, ['kind', 'actor', 'id', 'work']) || !isText(raw.id) || !isText(raw.work)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Invalid finish action');
      return Object.freeze({ kind, actor, id: raw.id, work: raw.work });
    case 'archive':
    case 'restore':
    case 'terminate':
    case 'unload':
      if (!hasKeys(raw, ['kind', 'actor', 'id']) || !isText(raw.id)) fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Invalid member action');
      return Object.freeze({ kind, actor, id: raw.id });
    default:
      return fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Unknown member action kind');
  }
}

function findMember(team: TeamState, id: string): Member {
  const member = team.members.find((item) => item.id === id);
  if (member === undefined) fail(DOMAIN_ERROR_CODES.MEMBER_NOT_FOUND, 'Member not found');
  return member;
}
function workExists(team: TeamState, work: string): boolean {
  return team.members.some((member) => member.history.some((entry) => entry.work === work));
}
function setAssignmentStatus(history: readonly Assignment[], work: string, status: 'finished' | 'cancelled'): readonly Assignment[] {
  return history.map((item) => freezeAssignment(item.work, item.mode, item.work === work ? status : item.status));
}
function cancelIfRunning(member: Member): readonly Assignment[] {
  const active = member.active;
  if (member.status !== 'RUNNING' || active === undefined) return member.history;
  return setAssignmentStatus(member.history, active, 'cancelled');
}
function commit(team: TeamState, members: readonly Member[]): TeamState {
  if (team.revision >= Number.MAX_SAFE_INTEGER) fail(DOMAIN_ERROR_CODES.INVALID_STATE, 'Team revision cannot advance');
  return Object.freeze({ id: team.id, leader: team.leader, templates: team.templates, limit: team.limit, revision: team.revision + 1, members: Object.freeze(members.slice()) });
}
function changeMember(state: TeamState, member: Member, status: MemberStatus, generation: number, history: readonly Assignment[], active?: string): TeamState {
  const updated = freezeMember(member.id, member.template, status, generation, history, active);
  return commit(state, state.members.map((item) => (item.id === member.id ? updated : item)));
}

export function evolve(team: TeamState, action: MemberAction): TeamState {
  const state = readTeam(team);
  const act = readAction(action);
  if (act.actor !== state.leader) fail(DOMAIN_ERROR_CODES.FORBIDDEN, 'Only the team leader may perform this action');
  if (act.kind === 'create') {
    if (!state.templates.includes(act.template)) fail(DOMAIN_ERROR_CODES.UNKNOWN_TEMPLATE, 'Unknown member template');
    if (act.id === state.leader || state.members.some((item) => item.id === act.id)) fail(DOMAIN_ERROR_CODES.MEMBER_EXISTS, 'Member id is already used or reserved');
    if (state.members.length >= state.limit) fail(DOMAIN_ERROR_CODES.LIMIT_REACHED, 'Member limit reached');
    const created = freezeMember(act.id, act.template, 'CREATED', 1, []);
    return commit(state, state.members.concat(created));
  }
  const member = findMember(state, act.id);
  switch (act.kind) {
    case 'assign':
      if (member.status !== 'CREATED' && member.status !== 'SETTLED') fail(DOMAIN_ERROR_CODES.INVALID_TRANSITION, 'Only a created or settled member may receive work');
      if (workExists(state, act.work)) fail(DOMAIN_ERROR_CODES.WORK_EXISTS, 'Work id has already been used');
      const assignment = freezeAssignment(act.work, act.mode, 'active');
      return changeMember(state, member, 'RUNNING', member.generation, member.history.concat(assignment), act.work);
    case 'finish':
      if (member.status !== 'RUNNING' || member.active !== act.work) fail(DOMAIN_ERROR_CODES.WORK_NOT_ACTIVE, 'Work is not active for this member');
      return changeMember(state, member, 'SETTLED', member.generation, setAssignmentStatus(member.history, act.work, 'finished'));
    case 'archive':
      if (member.status === 'ARCHIVED' || member.status === 'DISPOSED') fail(DOMAIN_ERROR_CODES.INVALID_TRANSITION, 'Member cannot be archived from its current status');
      return changeMember(state, member, 'ARCHIVED', member.generation, cancelIfRunning(member));
    case 'restore':
      if (member.status !== 'ARCHIVED') fail(DOMAIN_ERROR_CODES.INVALID_TRANSITION, 'Only an archived member may be restored');
      return changeMember(state, member, 'SETTLED', member.generation, member.history);
    case 'terminate':
      if (member.status === 'DISPOSED') fail(DOMAIN_ERROR_CODES.INVALID_TRANSITION, 'Member is already disposed');
      return changeMember(state, member, 'DISPOSED', member.generation, cancelIfRunning(member));
    case 'unload':
      if (member.status === 'DISPOSED') fail(DOMAIN_ERROR_CODES.INVALID_TRANSITION, 'A disposed member cannot be unloaded');
      if (member.generation >= Number.MAX_SAFE_INTEGER) fail(DOMAIN_ERROR_CODES.INVALID_TRANSITION, 'Member generation cannot advance');
      return changeMember(state, member, member.status, member.generation + 1, member.history, member.active);
    default:
      return fail(DOMAIN_ERROR_CODES.INVALID_INPUT, 'Unsupported member action');
  }
}
