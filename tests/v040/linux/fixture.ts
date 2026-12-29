import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpath, mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  compilePolicy, launchRequirements, type Backend, type Capability, type Context, type PolicyInput, type Rules, type ToolKey,
} from '@dsh-agent-team/policy'
import { planLaunch, type LaunchPlan, type LaunchSpec } from '../../../packages/execution/src/sandbox/plan.ts'
import { newHome } from '../support/home.mjs'

export type NamespaceProvider = 'unshare' | 'bwrap'

export type NamespaceProbe =
  | Readonly<{ supported: true; status: 0; message: '' }>
  | Readonly<{ supported: false; status: number | null; message: string }>

export type Fixture = {
  namespaceProvider: NamespaceProvider
  helper: string
  helperSha256: string
  bash: { program: string; read: string[]; loader: string }
  workspace: string
  protectedRoot: string
  data: string
  out: string
  secret: string
  source: string
  plan: (
    tool: 'grep' | 'bash',
    args: string[],
    options?: {
      read?: string[]
      write?: string[]
      denyRead?: string[]
      denyWrite?: string[]
      cwd?: string
      generation?: number
      helperSha256?: string
    },
  ) => LaunchPlan
}

const ceilings: Rules = {
  read: { allow: ['.'], default: 'deny' },
  write: { allow: ['.'], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}

const guardSource = fileURLToPath(new URL('../../../packages/runtime/sandbox-provider/launcher/guard.c', import.meta.url))
const supervisorSource = fileURLToPath(new URL('../../../packages/runtime/sandbox-provider/launcher/supervisor.c', import.meta.url))
const probeEnvironment: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }

export function probe(env: NodeJS.ProcessEnv = probeEnvironment): NamespaceProbe {
  const result = spawnSync('/usr/bin/unshare', [
    '--user', '--map-current-user', '--pid', '--net', '--fork', '--kill-child=KILL', '/usr/bin/true',
  ], { env, encoding: 'utf8', timeout: 5_000, killSignal: 'SIGKILL' })
  const stderr = typeof result.stderr === 'string' ? result.stderr : ''
  if (result.error === undefined && result.status === 0 && stderr.length === 0) {
    return { supported: true, status: 0, message: '' }
  }
  const message = stderr.trim().slice(0, 200).replace(/[\r\n]/g, ' ') || result.error?.name || 'unavailable'
  return { supported: false, status: result.status, message }
}

function ldd(binary: string, env: NodeJS.ProcessEnv): { paths: string[]; loader: string } {
  const output = execFileSync('/usr/bin/ldd', [binary], { encoding: 'utf8', env })
  if (output.includes('not found')) throw new Error('missing runtime dependency')
  const paths: string[] = []
  let loader: string | undefined
  for (const line of output.split('\n')) {
    const found = /^\s*(?:.*=>\s*)?(\/[^\s()]+)\s+\(0x[0-9a-f]+\)\s*$/i.exec(line)?.[1]
    if (found === undefined) continue
    paths.push(found)
    if (!line.includes('=>')) loader = found
  }
  if (loader === undefined) throw new Error('missing runtime loader')
  return { paths, loader }
}

export async function runtime(binary: string, env: NodeJS.ProcessEnv) {
  const program = await realpath(binary)
  const { paths, loader } = ldd(program, env)
  const realLoader = await realpath(loader)
  const libraries = await Promise.all(paths.map(path => realpath(path)))
  return { program, loader: realLoader, read: [...new Set([program, ...libraries, ...paths])].sort() }
}

export async function fixture(
  backend: Backend,
  namespaceProvider: NamespaceProvider = 'bwrap',
): Promise<Fixture> {
  if (backend !== 'landlock' && backend !== 'bwrap') throw new TypeError('invalid sandbox backend')
  if (namespaceProvider !== 'unshare' && namespaceProvider !== 'bwrap') throw new TypeError('invalid namespace provider')
  if (backend === 'bwrap' && namespaceProvider !== 'bwrap') {
    throw new TypeError('bwrap backend requires the bwrap namespace provider')
  }
  const home = await newHome('linux-fixture')
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', HOME: home, TMPDIR: home }
  const helper = `${home}/dsh-tool-guard`
  execFileSync('/usr/bin/gcc', [
    '-static', '-std=gnu11', '-Os', '-Wall', '-Wextra', '-Werror',
    '-Wl,--build-id=none', '-s', guardSource, supervisorSource, '-o', helper, '-lutil',
  ], { env })
  const helperSha256 = createHash('sha256').update(await readFile(helper)).digest('hex')
  const runtimes = {
    grep: await runtime('/usr/bin/grep', env),
    bash: await runtime('/usr/bin/bash', env),
  }
  const workspace = `${home}/workspace`
  const protectedRoot = `${workspace}/.dsh-guard`
  const data = `${workspace}/src`
  const out = `${workspace}/out`
  const secret = `${protectedRoot}/policy.yaml`
  const source = `${data}/info.txt`
  await mkdir(workspace, { mode: 0o700 })
  await mkdir(protectedRoot, { mode: 0o700 })
  await mkdir(data, { mode: 0o700 })
  await mkdir(out, { mode: 0o700 })
  await writeFile(secret, 'private-config\n', { mode: 0o600 })
  await writeFile(source, 'managed-readable\n')
  const plan: Fixture['plan'] = (tool, args, options) => {
    const runtime = runtimes[tool]
    const read = options?.read ?? (tool === 'grep' ? [data] : [])
    const write = options?.write ?? (tool === 'bash' ? [out] : [])
    const key: ToolKey = { source: 'native', owner: 'fixture', name: tool }
    const context: Context = {
      subject: { product: 'guard', host: 'v040-linux', session: 'fixture', generation: options?.generation ?? 1 },
      workspace, revision: 1,
    }
    const capability: Capability = {
      key,
      service: tool === 'grep' ? 'search' : 'pty',
      executor: tool === 'grep' ? 'process' : 'terminal',
      effects: tool === 'grep' ? ['read', 'execute'] as const : ['read', 'write', 'execute'] as const,
      runtime: { read: runtime.read, write: [] },
    }
    const readRule = { allow: read, deny: options?.denyRead ?? [], default: 'deny' as const }
    const template: Rules = tool === 'grep'
      ? { read: readRule, execute: 'allow' }
      : { read: readRule, write: { allow: write, deny: options?.denyWrite ?? [], default: 'deny' as const }, execute: 'allow' }
    const input: PolicyInput = {
      context, backend, capabilities: [capability],
      tools: [{ key, hard: [{ source: 'deployment', rules: ceilings }], template }],
    }
    const compiled = compilePolicy(input)
    if (!compiled.ok) throw new Error(compiled.reason)
    const launched = launchRequirements(compiled.value, { context, key })
    if (!launched.ok) throw new Error(launched.reason)
    const spec: LaunchSpec = {
      requirements: launched.value, helper,
      helperSha256: options?.helperSha256 ?? helperSha256,
      namespaceProvider,
      program: runtime.program, cwd: options?.cwd ?? workspace, args,
      executables: [runtime.program, runtime.loader],
      protectedRoots: [protectedRoot],
    }
    return planLaunch(spec)
  }
  return {
    namespaceProvider, helper, helperSha256, bash: runtimes.bash,
    workspace, protectedRoot, data, out, secret, source, plan,
  }
}
