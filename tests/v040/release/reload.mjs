import { execFileSync } from 'node:child_process'
import { chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'
import { createDomainCase, treeDigest } from '../fixtures/domains.mjs'
import { newHome, requireHome } from '../support/home.mjs'

async function verifyRefusal(team, kind) {
  const fixture = await newHome('refuse-' + kind)
  const saved = process.env.DSH_HOME
  try {
    await createDomainCase(fixture, kind)
    if (kind !== 'symlink') {
      const dir = join(fixture, 'dsh-team-v040')
      await chmod(dir, 0o700)
      for (const name of await readdir(dir)) await chmod(join(dir, name), 0o600)
    }
    const before = await treeDigest(fixture)
    process.env.DSH_HOME = fixture
    const host = {
      effect: create => create(), on() {},
      agents: { get() {} }, workspaceRegistry: { list: () => [] },
    }
    await assert.rejects(team.apply(host, { home: fixture }), { code: 'TEAM_STORAGE_FAILED' })
    assert.equal(await treeDigest(fixture), before, kind)
  } finally {
    if (saved === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = saved
    await rm(await requireHome(fixture), { recursive: true, force: true })
  }
}

// 0.3.x loaded the /host subpath. Keep the old root URL even on
// Node builds that invalidate their own resolution cache on uninstall.
// DSH itself installs, unloads, resolves and reactivates the new package.
async function reload() {
  const name = 'dsh-agent-team'
  const marker = '{"prior":true}'
  let home, legacy, digest
  await withTeamWeb({
    async previousTeam(profileHome) {
      home = profileHome
      const root = join(home, 'package')
      const entry = './packages/client/composition-shim/index.js'
      await mkdir(join(root, 'packages/client/composition-shim'), { recursive: true })
      await writeFile(join(root, 'package.json'), JSON.stringify({
        name, version: '0.3.6', type: 'module',
        exports: {
          '.': entry, './host': './host.js',
          './client': './packages/client/composition-shim/client-bundle.js',
          './package.json': './package.json',
        },
        dsh: { client: { platform: 'web' }, bundle: { patch: './cordis.patch.yml' } },
      }))
      await writeFile(join(root, 'packages/client/composition-shim/client-bundle.js'),
        'window.__ModuleLoader__.load({id:"dsh-agent-team",factory(){return {apply(){}}}})\n')
      await writeFile(join(root, 'host.js'), 'export function apply() {}\n')
      await writeFile(join(root, entry), 'export function apply() {}\n')
      await writeFile(join(root, 'cordis.patch.yml'), JSON.stringify([{ insert: [{ id: name, name: name + '/host' }] }]))
      const archive = join(home, 'prior.tgz')
      execFileSync('tar', ['czf', archive, '-C', home, 'package'])
      await mkdir(join(home, 'storages'), { recursive: true })
      legacy = join(home, 'storages/team_domain.json')
      await writeFile(legacy, marker)
      return { archive, entry }
    },
    respond() { throw Error('no Team turn should start') },
    async exercise({ page, restart, archive }) {
      digest = createHash('sha256').update(await readFile(archive)).digest('hex')
      const click = (name) => page.getByRole('button', { name, exact: true }).click()
      const notice = async () => {
        await click('新建团队')
        await page.getByText(/检测到旧版团队数据.*DSH_HOME/).first().waitFor()
        assert.equal(await readFile(legacy, 'utf8'), marker)
        await page.keyboard.press('Escape')
      }
      const installed = join(home, 'profiles/web/node_modules', name)
      const readManifest = async () => JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
      const cached = pathToFileURL(join(installed, (await readManifest()).exports['.']))
      await click('插件')
      await click('查看 dsh-agent-team')
      await click('卸载 dsh-agent-team')
      await click('卸载')
      await page.getByText(name, { exact: true }).first().waitFor({ state: 'hidden' })
      await click('添加插件')
      await page.getByRole('dialog').getByRole('textbox').first().fill(archive)
      await click('安装')
      await page.getByRole('button', { name: '立即启用', exact: true }).waitFor()
      const active = pathToFileURL(join(installed, (await readManifest()).exports['.']))
      assert.notEqual(cached.href, active.href)
      const team = await import(active.href)
      assert.equal((await import(cached.href)).apply, team.apply)
      for (const kind of ['mixed', 'symlink', 'unknown', 'interrupted']) await verifyRefusal(team, kind)
      await click('立即启用')
      await notice()
      page = (await restart()).page
      await notice()
    },
  })
  return digest
}

console.log('rc31 hot reload and cold restart passed for ' + await reload())
