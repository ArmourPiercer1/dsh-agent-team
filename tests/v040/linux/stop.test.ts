/* v040-scenarios
[{"group":"linux","product":"shared","host":"none","backend":"landlock","owner":"C","variant":"stop","evidence":["test:pass"],"tests":[["V040-LINUX-STOP-LANDLOCK","landlock revocation releases background bash fd and rejects stale terminal sends","generation 1 holds out fd 9; stop removes it at OS level; generation 2 reads data while old lease send throws"]]},{"group":"linux","product":"shared","host":"none","backend":"bwrap","owner":"C","variant":"stop","evidence":["test:pass"],"tests":[["V040-LINUX-STOP-BWRAP","bwrap revocation releases background bash fd and rejects stale terminal sends","generation 1 holds out fd 9; stop removes it at OS level; generation 2 reads data while old lease send throws"]]}]
*/
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { startTerminal, type TerminalLease } from '../../../packages/execution/src/terminal.ts';
import { fixture } from './fixture.ts';

const OUTPUT_TIMEOUT_MS = 20_000;
const OPERATION_TIMEOUT_MS = 20_000;

type TerminalPlan = Parameters<typeof startTerminal>[0];
type StopResult = Awaited<ReturnType<TerminalLease['stop']>>;

function withTimeout<T>(task: Promise<T>, label: string, timeoutMs = OPERATION_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), timeoutMs);
    void task.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function trackOutput() {
  let text = '';
  const waiters = new Set<() => void>();
  const append = (chunk: string): void => {
    if (chunk.length === 0) return;
    text += chunk;
    for (const waiter of [...waiters]) waiter();
  };
  const waitFor = (marker: string, timeoutMs = OUTPUT_TIMEOUT_MS): Promise<void> => {
    if (text.includes(marker)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const waiter = (): void => {
        if (settled || !text.includes(marker)) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        waiters.delete(waiter);
        resolve();
      };
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        waiters.delete(waiter);
        reject(new Error(`timed out waiting for ${marker}`));
      }, timeoutMs);
      waiters.add(waiter);
      waiter();
    });
  };
  return { append, waitFor };
}

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

function optionalRead<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error: unknown) {
    if ((error as { readonly code?: unknown }).code === 'ENOENT') return undefined;
    throw error;
  }
}

const holdsFd = (pid: number, file: string): boolean =>
  optionalRead(() => readlinkSync(`/proc/${pid}/fd/9`)) === file;

function findFdHolder(root: number, file: string): number | undefined {
  const pending = [root];
  const seen = new Set<number>();
  while (pending.length > 0) {
    const pid = pending.pop();
    if (pid === undefined || seen.has(pid)) continue;
    seen.add(pid);
    if (holdsFd(pid, file)) return pid;
    for (const task of optionalRead(() => readdirSync(`/proc/${pid}/task`)) ?? []) {
      const text = optionalRead(() => readFileSync(`/proc/${pid}/task/${task}/children`, 'utf8')) ?? '';
      for (const child of text.split(/\s+/)) if (child.length > 0) pending.push(Number(child));
    }
  }
  return undefined;
}

async function stopLease(
  lease: TerminalLease,
  label: string,
): Promise<[StopResult['kind'], StopResult['kind']]> {
  const [stopped, completed] = await withTimeout(
    Promise.all([lease.stop(), lease.completed]),
    label,
  );
  return [stopped.kind, completed.kind];
}

async function startLease(
  plan: TerminalPlan,
  onOutput: (chunk: string) => void,
  label: string,
): Promise<TerminalLease> {
  const pending = startTerminal(plan, onOutput);
  try {
    return await withTimeout(pending, label);
  } catch (error) {
    void pending.then(async lease => {
      try {
        await lease.stop();
        await lease.completed;
      } catch {}
    }, () => undefined);
    throw error;
  }
}

async function exercise(context: TestContext, backend: 'landlock' | 'bwrap') {
  const env = await fixture(backend);
  const file = join(env.out, `v040-${backend}-${process.pid}.fd`);
  const output = trackOutput();
  const leases = new Set<TerminalLease>();

  context.after(async () => {
    const errors: unknown[] = [];
    try {
      for (const lease of [...leases]) {
        try {
          await stopLease(lease, 'stop terminal during cleanup');
          leases.delete(lease);
        } catch (error) {
          errors.push(error);
        }
      }
    } finally {
      try {
        await rm(file, { force: true });
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
  });

  const first = await startLease(
    env.plan('bash', [], { generation: 1 }),
    output.append,
    'start generation 1',
  );
  leases.add(first);
  first.send(':\n');
  first.send(`exec 8>&1; coproc holder { exec 9>${quote(file)}; printf 'v040-hold-%s\\n' 'ready' >&8; read -r line; }\n`);
  await output.waitFor('v040-hold-ready');
  const holderPid = findFdHolder(process.pid, file);
  const firstDone = await stopLease(first, 'stop generation 1');
  leases.delete(first);
  const heldAfterStop = holderPid !== undefined && holdsFd(holderPid, file);
  const second = await startLease(
    env.plan('bash', [], { generation: 2, read: [env.data] }),
    output.append,
    'start generation 2',
  );
  leases.add(second);
  let staleAccepted = true;
  try { first.send('v040-stale\n'); } catch { staleAccepted = false; }
  second.send(`IFS= read -r line < ${quote(env.source)}; printf 'v040-gen2-%s\\n' "$line"\n`);
  await output.waitFor('v040-gen2-managed-readable');
  const secondDone = await stopLease(second, 'stop generation 2');
  leases.delete(second);
  return { heldBeforeStop: holderPid !== undefined, firstDone, heldAfterStop, staleAccepted, secondDone };
}

test('landlock revocation releases background bash fd and rejects stale terminal sends', async context => {
  const observed = await exercise(context, 'landlock');
  assert.equal(observed.heldBeforeStop, true);
  assert.deepEqual(observed.firstDone, ['stopped', 'stopped']);
  assert.equal(observed.heldAfterStop, false);
  assert.equal(observed.staleAccepted, false);
  assert.deepEqual(observed.secondDone, ['stopped', 'stopped']);
});

test('bwrap revocation releases background bash fd and rejects stale terminal sends', async context => {
  const observed = await exercise(context, 'bwrap');
  assert.equal(observed.heldBeforeStop, true);
  assert.deepEqual(observed.firstDone, ['stopped', 'stopped']);
  assert.equal(observed.heldAfterStop, false);
  assert.equal(observed.staleAccepted, false);
  assert.deepEqual(observed.secondDone, ['stopped', 'stopped']);
});
