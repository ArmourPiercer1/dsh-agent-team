import type { TeamState } from '@dsh-agent-team/domain';
import type { createWorkService } from './work.ts';
import type { MailboxProjection, Message, MessageService } from './messages.ts';

export type WorkService = ReturnType<typeof createWorkService>;
export type WorkOutcome = NonNullable<ReturnType<WorkService['result']>>;
export type MailboxQuery = NonNullable<Parameters<MessageService['query']>[0]>;
export type WaitReason = 'message' | 'approval' | 'timeout' | 'aborted' | 'closed' | 'disposed' | 'unauthorized';
export type WaitOutcome = Readonly<{ reason: WaitReason; message: Message | null; cursor: number }>;
export type WaitRequest = Readonly<{ after: number; timeoutMs: number; abort?: AbortSignal; close?: AbortSignal; dispose?: AbortSignal }>;
export type WakeSource = Readonly<{ subscribe(wake: () => void): () => void }>;
export type WaitTimer = Readonly<{ after(milliseconds: number, run: () => void): () => void }>;
export type ApprovalInterrupt = Readonly<{ pending(): boolean; subscribe(wake: () => void): () => void }>;
export type WorkQueryDeps = Readonly<{
  work: Pick<WorkService, 'get' | 'result'>;
  messages: Pick<MessageService, 'query'>;
  approvals?: ApprovalInterrupt;
  wakes: WakeSource;
  timer: WaitTimer;
}>;
export type WorkQueries = Readonly<{
  team(): TeamState | null;
  result(work: string): WorkOutcome | null;
  inbox(query?: MailboxQuery): MailboxProjection;
  wait(request: WaitRequest): Promise<WaitOutcome>;
}>;

type WaitDeps = Readonly<{ messages: Pick<MessageService, 'query'>; approvals: ApprovalInterrupt | undefined; wakes: WakeSource; timer: WaitTimer }>;
const MAX = Number.MAX_SAFE_INTEGER, MAX_TIMEOUT = 2_147_483_647;
function fail(message: string): never { throw new Error(message); }
function object(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) fail('invalid integer');
  return value;
}
function isSignal(value: unknown): value is AbortSignal {
  return object(value) && typeof value.aborted === 'boolean' && typeof value.addEventListener === 'function' && typeof value.removeEventListener === 'function';
}
function optionalSignal(value: unknown): AbortSignal | undefined {
  if (value === undefined) return undefined;
  if (!isSignal(value)) fail('invalid abort signal');
  return value;
}
function unauthorized(error: unknown): boolean {
  if (!object(error)) return false;
  const code = error.code;
  return code === 'BINDING_MISMATCH' || code === 'TEAM_MISMATCH' || code === 'FORBIDDEN';
}
export function createWorkQueries(deps: WorkQueryDeps): WorkQueries {
  if (!object(deps) || !object(deps.work) || typeof deps.work.get !== 'function' || typeof deps.work.result !== 'function' ||
      !object(deps.messages) || typeof deps.messages.query !== 'function' || !object(deps.wakes) || typeof deps.wakes.subscribe !== 'function' ||
      !object(deps.timer) || typeof deps.timer.after !== 'function') fail('invalid query dependencies');
  if (deps.approvals !== undefined && (!object(deps.approvals) || typeof deps.approvals.pending !== 'function' || typeof deps.approvals.subscribe !== 'function')) fail('invalid approval interrupt');
  const { work, messages, approvals, wakes, timer } = deps;
  return Object.freeze<WorkQueries>({
    team: () => work.get(),
    result: (workId: string) => work.result(workId),
    inbox: (query?: MailboxQuery) => messages.query(query),
    wait: (request: WaitRequest) => waitForMessage({ messages, approvals, wakes, timer }, request),
  });
}

function waitForMessage(deps: WaitDeps, request: WaitRequest): Promise<WaitOutcome> {
  if (!object(request)) fail('invalid wait request');
  const after = integer(request.after, 0, MAX), timeoutMs = integer(request.timeoutMs, 1, MAX_TIMEOUT);
  const abort = optionalSignal(request.abort), close = optionalSignal(request.close), dispose = optionalSignal(request.dispose);
  const { messages, approvals, wakes, timer } = deps;
  return new Promise<WaitOutcome>((resolve, reject) => {
    let settled = false, ready = false, running = false, dirty = false, cursor = after;
    const stops: Array<() => void> = [];
    const outcome = (reason: WaitReason, message: Message | null = null): WaitOutcome => Object.freeze({ reason, message, cursor });
    const cleanup = (): void => {
      while (stops.length > 0) { const stop = stops.pop(); if (stop !== undefined) { try { stop(); } catch {} } }
    };
    const finish = (value: WaitOutcome): void => { if (settled) return; settled = true; cleanup(); resolve(value); };
    const stopWith = (error: unknown): void => { if (settled) return; settled = true; cleanup(); reject(error); };
    const release = (stop: () => void): void => {
      if (settled) { try { stop(); } catch {} } else stops.push(stop);
    };
    const failed = (error: unknown): true => {
      if (unauthorized(error)) finish(outcome('unauthorized')); else stopWith(error);
      return true;
    };
    const check = (): boolean => {
      if (approvals !== undefined) {
        let pending: unknown = undefined;
        try { pending = approvals.pending(); } catch (error) { return failed(error); }
        if (settled) return true;
        if (typeof pending !== 'boolean') { stopWith(new TypeError('invalid approval state')); return true; }
        if (pending) { finish(outcome('approval')); return true; }
      }
      let raw: unknown = undefined;
      try { raw = messages.query({ afterSequence: cursor, limit: 1 }); } catch (error) { return failed(error); }
      if (settled) return true;
      if (!object(raw) || !Array.isArray(raw.messages)) { stopWith(new TypeError('invalid mailbox projection')); return true; }
      const message: unknown = raw.messages[0];
      if (message === undefined) return false;
      if (!object(message)) { stopWith(new Error('invalid message order')); return true; }
      const sequence = message.sequence;
      if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence <= cursor) {
        stopWith(new Error('invalid message order'));
        return true;
      }
      cursor = sequence;
      finish(outcome('message', message as unknown as Message));
      return true;
    };
    const drain = (): void => {
      if (settled || running) return;
      running = true;
      try {
        do { dirty = false; if (check()) break; } while (dirty && !settled);
      } catch (error) { stopWith(error); } finally { running = false; }
    };
    const wake = (): void => { if (settled) return; dirty = true; if (ready && !running) drain(); };
    const listen = (signal: AbortSignal | undefined, reason: WaitReason): boolean => {
      if (signal === undefined) return false;
      if (signal.aborted) { finish(outcome(reason)); return true; }
      const listener = (): void => { finish(outcome(reason)); };
      try { signal.addEventListener('abort', listener, { once: true }); } catch (error) { stopWith(error); return true; }
      release(() => { signal.removeEventListener('abort', listener); });
      return settled;
    };
    if (listen(abort, 'aborted') || listen(close, 'closed') || listen(dispose, 'disposed')) return;
    const subscribe = (register: (callback: () => void) => () => void): void => {
      const stop = register(wake);
      if (typeof stop !== 'function') throw new TypeError('wake subscription must return cleanup');
      release(stop);
    };
    try {
      subscribe((callback) => wakes.subscribe(callback));
      if (settled) return;
      if (approvals !== undefined) subscribe((callback) => approvals.subscribe(callback));
    } catch (error) { stopWith(error); return; }
    if (settled) return;
    ready = true;
    drain();
    if (settled) return;
    const timeout = (): void => { if (settled) return; if (!running) drain(); if (!settled) finish(outcome('timeout')); };
    let cancel: (() => void) | undefined;
    try { cancel = timer.after(timeoutMs, timeout); } catch (error) { stopWith(error); return; }
    if (typeof cancel !== 'function') { stopWith(new TypeError('timer must return cleanup')); return; }
    release(cancel);
  });
}
