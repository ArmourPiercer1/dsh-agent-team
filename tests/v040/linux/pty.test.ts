/* v040-scenarios
[{"group":"linux","product":"shared","host":"none","backend":"landlock","owner":"C","variant":"pty","evidence":["test:pass"],"tests":[["V040-LINUX-PTY-LANDLOCK","V040 landlock PTY preserves interactive state and confinement","real isatty, variable and cwd continuity, write without readback, denied source and secret reads, stop rejects stale send"]]},{"group":"linux","product":"shared","host":"none","backend":"bwrap","owner":"C","variant":"pty","evidence":["test:pass"],"tests":[["V040-LINUX-PTY-BWRAP","V040 bwrap PTY preserves interactive state and confinement","real isatty, variable and cwd continuity, write without readback, denied source and secret reads, stop rejects stale send"]]}]
*/
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { startTerminal, type TerminalLease } from '../../../packages/execution/src/terminal.ts';
import { fixture } from './fixture.ts';

const OUTPUT_TIMEOUT_MS = 10_000;
const OPERATION_TIMEOUT_MS = 20_000;

type TerminalPlan = Parameters<typeof startTerminal>[0];
type StopResult = Awaited<ReturnType<TerminalLease['stop']>>;

function quote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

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
  return { append, read: () => text, waitFor };
}

async function startLease(plan: TerminalPlan, onOutput: (chunk: string) => void): Promise<TerminalLease> {
  const pending = startTerminal(plan, onOutput);
  try {
    return await withTimeout(pending, 'start terminal');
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

async function openInteractive(context: TestContext, backend: 'landlock' | 'bwrap') {
  const env = await fixture(backend);
  const output = trackOutput();
  const plan = env.plan('bash', [], { cwd: env.data, read: [], write: [env.out] });
  const lease = await startLease(plan, output.append);
  let stopped = false;
  let stopping: Promise<StopResult> | undefined;
  const stop = (): Promise<StopResult> => {
    if (stopped) return lease.completed;
    if (stopping !== undefined) return stopping;
    const attempt = withTimeout((async () => {
      const done = await lease.stop();
      await lease.completed;
      stopped = true;
      return done;
    })(), 'stop terminal');
    stopping = attempt;
    const clear = (): void => {
      if (stopping === attempt) stopping = undefined;
    };
    void attempt.then(clear, clear);
    return attempt;
  };
  context.after(async () => {
    if (stopped) return;
    await stop().catch(() => undefined);
  });
  lease.send(`token=kept
if [ -t 0 ] && [ -t 1 ]; then printf '%s%s\\n' 'v040-' 'isatty=yes'; else printf '%s%s\\n' 'v040-' 'isatty=no'; fi
printf '%s%s=%s\\n' 'v040-' 'token' "$token"
printf '%s%s=%s\\n' 'v040-' 'cwd' "$PWD"
printf '%s%s\\n' 'v040-' 'first=done'
`);
  await output.waitFor('v040-first=done');
  const file = quote(`${env.out}/pty.txt`);
  const source = quote(env.source);
  const secret = quote(env.secret);
  lease.send(`printf '%s%s=%s\\n' 'v040-' 'token2' "$token"
printf '%s%s=%s\\n' 'v040-' 'cwd2' "$PWD"
printf '%s%s\\n' 'v040-' 'second=done'
if printf '%s\\n' 'pty-written' > ${file}; then printf '%s%s\\n' 'v040-' 'write=ok'; else printf '%s%s\\n' 'v040-' 'write=fail'; fi
if read -r line < ${file}; then printf '%s%s=%s\\n' 'v040-' 'outread' "$line"; else printf '%s%s\\n' 'v040-' 'outread=blocked'; fi
if read -r line < ${source}; then printf '%s%s=%s\\n' 'v040-' 'source' "$line"; else printf '%s%s\\n' 'v040-' 'source=blocked'; fi
if read -r line < ${secret}; then printf '%s%s=%s\\n' 'v040-' 'secret' "$line"; else printf '%s%s\\n' 'v040-' 'secret=blocked'; fi
printf '%s%s\\n' 'v040-' 'boundary=done'
`);
  await output.waitFor('v040-boundary=done');
  return {
    env,
    lease,
    read: output.read,
    stop,
  };
}

test('V040 landlock PTY preserves interactive state and confinement', async context => {
  const run = await openInteractive(context, 'landlock');
  const seen = run.read();
  const required = ['v040-isatty=yes', 'v040-token=kept', `v040-cwd=${run.env.data}`,
    'v040-token2=kept', `v040-cwd2=${run.env.data}`, 'v040-write=ok',
    'v040-outread=blocked', 'v040-source=blocked', 'v040-secret=blocked'];
  for (const marker of required) assert.ok(seen.includes(marker), `missing ${marker}`);
  assert.doesNotMatch(seen, /managed-readable|private-config/);
  const done = await run.stop();
  assert.notEqual(done.kind, 'unknown');
  if (done.kind === 'exit') assert.equal(done.code, 0);
  assert.deepEqual(await run.lease.completed, done);
  assert.throws(() => run.lease.send('printf stale\\n'));
});

test('V040 bwrap PTY preserves interactive state and confinement', async context => {
  const run = await openInteractive(context, 'bwrap');
  const seen = run.read();
  const required = ['v040-isatty=yes', 'v040-token=kept', `v040-cwd=${run.env.data}`,
    'v040-token2=kept', `v040-cwd2=${run.env.data}`, 'v040-write=ok',
    'v040-outread=blocked', 'v040-source=blocked', 'v040-secret=blocked'];
  for (const marker of required) assert.ok(seen.includes(marker), `missing ${marker}`);
  assert.doesNotMatch(seen, /managed-readable|private-config/);
  const done = await run.stop();
  assert.notEqual(done.kind, 'unknown');
  if (done.kind === 'exit') assert.equal(done.code, 0);
  assert.deepEqual(await run.lease.completed, done);
  assert.throws(() => run.lease.send('printf stale\\n'));
});
