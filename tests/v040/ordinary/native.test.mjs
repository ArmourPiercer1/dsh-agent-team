/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R3.2","variant":"native-bindings","evidence":["test:pass"],"tests":[["v040-r32-commands","one managed preset keeps native search and the resident shell separate through replacement","native grep reads its declared folder while the native resident shell cannot read it; two sessions retain separate shell state; changing configuration retires both old shells before a new grant takes effect; with no peer API calls its held process disappears; exit disables the binding, unusable search constraints deny readiness and explicit reload recovers a transient launcher failure"],["v040-r32-native-install","the installed launcher has a verified private identity independent of package links","a linked package asset produces a separate executable in the private home; reuse verifies both the source and target, and a changed private copy is refused without replacement"]]}]
*/
import test from 'node:test'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chmod, link, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { activateGuard, preparePrograms } from '../../../packages/session-guard/src/index.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { fixture } from '../linux/fixture.ts'
import { installHost, addWorkspace, createAgent, callTool } from './host.mjs'

function optionalRead(read) {
  try {
    return read()
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

const holdsFd = (pid, file) =>
  optionalRead(() => readlinkSync(`/proc/${pid}/fd/9`)) === file

function findFdHolder(root, file) {
  const pending = [root]
  const seen = new Set()
  while (pending.length > 0) {
    const pid = pending.pop()
    if (pid === undefined || seen.has(pid)) continue
    seen.add(pid)
    if (holdsFd(pid, file)) return pid
    for (const task of optionalRead(() => readdirSync(`/proc/${pid}/task`)) ?? []) {
      const text = optionalRead(() => readFileSync(`/proc/${pid}/task/${task}/children`, 'utf8')) ?? ''
      for (const child of text.split(/\s+/)) if (child.length > 0) pending.push(Number(child))
    }
  }
  return undefined
}

async function until(check, label) {
  const end = Date.now() + 6000
  while (!check() && Date.now() < end) await delay(40)
  assert.ok(check(), label)
}

const policy = `version: 1
sandboxBackend: bwrap
tools:
  grep:
    read:
      allow: [.]
  bash:
    read:
      allow: [out]
    write:
      allow: [out]
`

test('one managed preset keeps native search and the resident shell separate through replacement', { timeout: 65000 }, async () => {
  const home = await newHome('ordinary-native')
  const fx = await fixture('bwrap')
  await chmod(home, 0o700)
  const previous = ['HOME','DSH_HOME','TMPDIR','DSH_AGENTS_HOME'].map(key => [key, process.env[key]])
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let activation, a, b
  try {
    Object.assign(process.env, { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, 'agents') })
    await writeFile(fx.secret, policy)
    await installHost(ctx, home, 'http://127.0.0.1', { delegates: [] })
    await ctx.plugin(load('@deepseek-ai/dsh-terminal').default)
    ctx.loader.builtins.terminal = load('@deepseek-ai/dsh-terminal').default
    const search = load('@deepseek-ai/dsh-tool-fs-search')
    ctx.loader.builtins.fsSearch = search
    ctx.loader.builtins.bashPersistent = load('@deepseek-ai/dsh-tool-bash-persistent')
    const programs = await preparePrograms(home, {
      helper: pathToFileURL(fx.helper), sha256: fx.helperSha256, resolveRg: search.resolveRgPath,
    })
    assert.ok(programs?.grep && programs?.bash)
    await addWorkspace(ctx, fx.workspace)
    activation = await activateGuard(ctx, {
      programs, home, user: String(process.geteuid()), hostId: randomUUID(), workspaces: () => ctx.workspaceRegistry.list(),
    })
    a = await createAgent(ctx, fx.workspace, activation.id)
    b = await createAgent(ctx, fx.workspace, activation.id)
    const first = a.agent, peer = b.agent
    const aid = first.session.id
    const ticket = activation.begin(aid)
    assert.ok(ticket)
    assert.equal((await callTool(ctx, first, 'bash', { command: 'printf unapproved' })).isError, true)
    activation.accept(aid, ticket)
    await activation.ready(first)
    assert.equal(activation.begin(peer.session.id), undefined)
    await activation.ready(peer)
    assert.deepEqual(ctx.tools.getAll(first).map(x => x.name).sort(), ['bash', 'grep'])
    const invoke = async (agent, name, args) => {
      const value = await callTool(ctx, agent, name, args)
      assert.equal(value.isError, false, name + ' ' + (value.error?.message ?? 'failed'))
      return value.value
    }
    const bash = (agent, command) => invoke(agent, 'bash', { command })
    const matches = await invoke(first, 'grep', { pattern: 'managed-readable', path: '.' })
    assert.match(JSON.stringify(matches), /managed-readable/)
    const none = await invoke(first, 'grep', { pattern: 'no-such-sample', path: '.' })
    assert.doesNotMatch(JSON.stringify(none), /managed-readable/)
    const attempt = "if IFS= read -r v < src/info.txt; then printf 'answer=%s' \"$v\"; else printf 'blocked'; fi"
    assert.match(await bash(first, "export MARK=alpha; printf 'created' > out/result; " + attempt), /blocked/)
    assert.equal(await readFile(join(fx.out,'result'), 'utf8'), 'created')
    assert.match(await bash(first, 'printf "mark=%s" "$MARK"'), /mark=alpha/)
    assert.match(await bash(peer, 'printf "peer=%s" "${MARK:-empty}"'), /peer=empty/)
    const terminals = ctx.agentPresets.serviceFor(first, 'terminals')
    assert.equal(ctx.terminals.list(first).length, 0)
    assert.equal(terminals.list(first).length, 1)
    assert.equal(terminals.list(peer).length, 1)
    assert.notEqual(terminals.list(first)[0].sessionId, terminals.list(peer)[0].sessionId)

    const held = join(fx.out, 'peer-guard')
    await bash(peer, "exec 9>out/peer-guard; printf holding")
    const peerPid = findFdHolder(process.pid, held)
    assert.ok(peerPid, 'the peer must actually hold its file')
    const changed = policy.replace('allow: [out]', 'allow: [src, out]')
    await writeFile(fx.secret, changed)
    const next = activation.reload(aid)
    assert.ok(next)
    // No status query, method or command on peer may be needed to retire it.
    await until(() => optionalRead(() => readFileSync(`/proc/${peerPid}/stat`, 'utf8')) === undefined, 'reload left the idle peer process running')
    assert.equal(activation.owns(first), false)
    assert.equal(activation.owns(peer), false)
    const oldCall = await callTool(ctx, peer, 'bash', { command: "printf 'stale' > out/result" })
    assert.equal(oldCall.isError, true)
    activation.accept(aid, next)
    await activation.ready(first)
    assert.equal(await readFile(join(fx.out,'result'), 'utf8'), 'created')
    assert.match(await bash(first, attempt), /answer=managed-readable/)
    assert.match(await bash(first, 'printf "new=%s" "${MARK:-empty}"'), /new=empty/)
    assert.match(await bash(first, 'if IFS= read -r x < .dsh-guard/policy.yaml; then printf exposed; else printf protected; fi'), /protected/)
    assert.equal(await readFile(fx.secret, 'utf8'), changed)
    await callTool(ctx, first, 'bash', { command: 'exit' })
    await until(() => !activation.owns(first), 'a dead terminal was reported as ready')
    await assert.rejects(activation.ready(first))
    assert.equal(activation.reload(aid), undefined)
    await activation.ready(first)
    assert.match(await bash(first, 'printf recovered'), /recovered/)

    const grepOnly = 'version: 1\ntools:\n  grep:\n    read:\n      allow: [.]\n'
    await writeFile(fx.secret, grepOnly)
    const unsupported = activation.reload(aid)
    assert.ok(unsupported)
    activation.accept(aid, unsupported)
    await assert.rejects(activation.ready(first), /unsupported|unavailable|refused|failed|exclusion/)
    assert.equal(activation.owns(first), false)

    await writeFile(fx.secret, grepOnly.replace('[.]', '[src]'))
    const valid = activation.reload(aid)
    assert.ok(valid)
    await chmod(programs.helper, 0o400)
    try {
      activation.accept(aid, valid)
      await assert.rejects(activation.ready(first))
      assert.equal(activation.owns(first), false)
    } finally { await chmod(programs.helper, 0o500) }
    assert.equal(activation.reload(aid), undefined)
    await activation.ready(first)
    assert.equal(activation.owns(first), true)
    await activation.close()
    assert.equal(terminals.list(first).length, 0)
    assert.equal(terminals.list(peer).length, 0)
  } finally {
    try {
      await Promise.allSettled([a?.dispose(), b?.dispose()])
      await activation?.close()
    } finally {
      await ctx.fiber.dispose()
      for (const [key,value] of previous) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      await rm(await requireHome(home), { recursive: true })
      await rm(await requireHome(dirname(fx.workspace)), { recursive: true })
    }
  }
})

test('the installed launcher has a verified private identity independent of package links', async () => {
  const home = await newHome('native-private')
  try {
    await chmod(home, 0o700)
    const source = join(home, 'package-entry'), other = join(home, 'store-entry')
    const data = 'fixture only'
    await writeFile(source, data, { flag: 'wx', mode: 0o700 })
    await link(source, other)
    const bundle = {
      helper: pathToFileURL(source), sha256: createHash('sha256').update(data).digest('hex'),
      resolveRg: async () => { throw new Error('no native search in fixture') },
    }
    const installed = await preparePrograms(home, bundle)
    assert.ok(installed?.bash)
    assert.equal(installed.grep, undefined)
    const target = installed.helper
    assert.notEqual((await lstat(source)).ino, (await lstat(target)).ino)
    assert.equal((await lstat(target)).mode & 0o777, 0o500)
    assert.equal((await preparePrograms(home, bundle)).helper, target)
    await writeFile(other, 'changed')
    await assert.rejects(preparePrograms(home, bundle), /asset mismatch/)
    await writeFile(other, data)
    await chmod(target, 0o700)
    await writeFile(target, 'bad-content!')
    await chmod(target, 0o500)
    await assert.rejects(preparePrograms(home, bundle), /private launcher unavailable/)
    assert.equal(await readFile(target, 'utf8'), 'bad-content!')
    assert.equal(await readFile(other, 'utf8'), data)

    const searchHome = await newHome('native-private-search')
    try {
      await chmod(searchHome, 0o700)
      const rgSource = join(searchHome, '@vscode', 'ripgrep-linux-x64', 'bin', 'rg')
      const rgOther = join(searchHome, 'store-entry')
      const rgData = 'fixture search bytes'
      await mkdir(dirname(rgSource), { recursive: true })
      await writeFile(rgSource, rgData, { flag: 'wx', mode: 0o700 })
      await link(rgSource, rgOther)
      assert.equal((await lstat(rgSource)).nlink, 2)
      const helperSource = join(searchHome, 'helper-source')
      await writeFile(helperSource, data, { flag: 'wx', mode: 0o700 })
      const searchBundle = {
        helper: pathToFileURL(helperSource),
        sha256: createHash('sha256').update(data).digest('hex'),
        resolveRg: async () => rgSource,
      }
      const search = await preparePrograms(searchHome, searchBundle)
      assert.ok(search?.grep && search?.glob)
      const privateRg = search.grep.path
      assert.equal(search.glob.path, privateRg)
      assert.notEqual(privateRg, rgSource)
      assert.equal(dirname(privateRg), searchHome)
      assert.equal(search.grep.capability.runtime.read[0], privateRg)
      assert.equal(search.grep.capability.runtime.read.includes(rgSource), false)
      const privateInfo = await lstat(privateRg)
      assert.notEqual(privateInfo.ino, (await lstat(rgSource)).ino)
      assert.equal(privateInfo.nlink, 1)
      assert.equal(privateInfo.mode & 0o777, 0o500)
      assert.equal(await readFile(privateRg, 'utf8'), rgData)
      assert.equal(await readFile(rgSource, 'utf8'), rgData)
      assert.equal((await lstat(rgSource)).nlink, 2)
      assert.equal((await preparePrograms(searchHome, searchBundle)).grep.path, privateRg)
      await chmod(privateRg, 0o700)
      await writeFile(privateRg, 'tampered-search')
      await chmod(privateRg, 0o500)
      await assert.rejects(preparePrograms(searchHome, searchBundle), /private ripgrep unavailable/)
      assert.equal(await readFile(privateRg, 'utf8'), 'tampered-search')
      assert.equal(await readFile(rgSource, 'utf8'), rgData)
    } finally {
      await rm(await requireHome(searchHome), { recursive: true })
    }
  } finally {
    await rm(await requireHome(home), { recursive: true })
  }
})
