import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { realpath, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  compilePolicy, launchRequirements, type Backend, type Capability, type Context, type PolicyInput, type Rules, type ToolKey,
} from '@dsh-agent-team/policy'
import { planLaunch } from '../../../packages/execution/src/sandbox/plan.ts'
import { runProcess } from '../../../packages/execution/src/process.ts'
import { type NamespaceProvider, fixture, runtime } from './fixture.ts'

const probeSource = `#include <errno.h>
#include <sched.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
static const char *tag(int error) { return error == 0 ? "OK" : error == EPERM ? "EPERM" : "OTHER"; }
int main(int argc, char **argv) {
  errno = 0;
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  int socket_errno = fd < 0 ? errno : 0;
  if (fd >= 0) close(fd);
  if (argc > 1 && strcmp(argv[1], "socket") == 0) { printf("socket=%s\\n", tag(socket_errno)); return 0; }
  errno = 0;
  int rc = unshare(0);
  int unshare_errno = rc < 0 ? errno : 0;
  printf("socket=%s unshare=%s\\n", tag(socket_errno), tag(unshare_errno));
  return 0;
}
`

export async function verifyFilter(backend: Backend, provider: NamespaceProvider = 'bwrap'): Promise<void> {
  const fx = await fixture(backend, provider)
  const home = dirname(fx.workspace)
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', HOME: home, TMPDIR: home }
  const compileSource = join(home, 'seccomp-probe.c')
  const compileTarget = join(home, 'seccomp-probe')
  await writeFile(compileSource, probeSource)
  execFileSync('/usr/bin/gcc', [
    '-std=gnu11', '-D_GNU_SOURCE', '-Os', '-Wall', '-Wextra', '-Werror', '-s',
    compileSource, '-o', compileTarget,
  ], { env })
  const probe = await realpath(compileTarget)
  assert.equal(
    execFileSync(probe, ['socket'], { encoding: 'utf8', env }).trim(),
    'socket=OK',
    'unconfined socket unavailable',
  )

  const { helper, helperSha256 } = fx
  const key: ToolKey = { source: 'native', owner: 'fixture', name: 'grep' }
  const context: Context = {
    subject: { product: 'guard', host: 'v040-linux', session: 'fixture', generation: 1 },
    workspace: fx.workspace,
    revision: 1,
  }
  const { read: runtimeRead, loader } = await runtime(probe, env)
  const capability: Capability = {
    key, service: 'search', executor: 'process', effects: ['read', 'execute'],
    runtime: { read: runtimeRead, write: [] },
  }
  const ceilings: Rules = {
    read: { allow: ['.'], default: 'deny' },
    write: { allow: ['.'], default: 'deny' },
    execute: 'allow',
    web: 'deny',
  }
  const input: PolicyInput = {
    context, backend, capabilities: [capability],
    tools: [{
      key,
      hard: [{ source: 'deployment', rules: ceilings }],
      template: { read: { allow: [fx.data], deny: [], default: 'deny' }, execute: 'allow' },
    }],
  }
  const compiled = compilePolicy(input)
  if (!compiled.ok) throw new Error(compiled.reason)
  const launched = launchRequirements(compiled.value, { context, key })
  if (!launched.ok) throw new Error(launched.reason)
  const spec = {
    requirements: launched.value, namespaceProvider: provider, helper, helperSha256, program: probe,
    cwd: fx.workspace, args: [], executables: [probe, loader], protectedRoots: [fx.protectedRoot],
  } as const
  if (backend === 'bwrap') assert.throws(() => planLaunch({ ...spec, namespaceProvider: 'unshare' }))
  const plan = planLaunch(spec)

  const namespace = provider === 'unshare'
    ? ['--user', '--map-current-user', '--pid', '--net', '--fork']
    : ['--unshare-user', '--unshare-pid', '--as-pid-1', '--die-with-parent', '--unshare-net']
  assert.deepEqual(plan.command.args.slice(0, namespace.length), namespace)
  const netFlags = plan.command.args.filter(arg => /^--(?:unshare-)?net(?:=|$)/.test(arg))
  assert.deepEqual(netFlags, [provider === 'unshare' ? '--net' : '--unshare-net'])

  const result = await runProcess(plan)
  assert.equal(result.kind, 'exit')
  assert.equal(result.code, 0)
  assert.equal(result.output.trim(), 'socket=EPERM unshare=EPERM')
}
