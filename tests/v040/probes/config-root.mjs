// R0.3 characterizes the repository launcher's workspace protections only.
// Re-run against the R2.3 launcher. This is not a minimal runtime or PTY claim.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  closeSync, existsSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync,
  renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { RC31_HOST } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'

assert.deepEqual(process.argv.slice(2), ['--host', 'rc31'])
assert.equal(process.platform, 'linux')
process.env.TEAM_TEST_HOST = 'rc31'
const home = await newHome('config-root')
process.env.DSH_HOME = home
const launcher = resolve('packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py')
const python = ['-I', '-B', '-S', launcher]
const read = { read_file: true, read_dir: true }
const write = {
  ...read, write_file: true, truncate: true, make_reg: true, make_dir: true,
  remove_file: true, remove_dir: true,
}

function grant(path, bits) {
  const stat = lstatSync(path, { bigint: true })
  return { path, bits, kind: stat.isDirectory() ? 'directory' : 'file', dev: String(stat.dev), ino: String(stat.ino) }
}

// libseccomp.so.2 adds restrictions to this child only. The Landlock prototype
// rejects these metadata changes everywhere, including the output directory.
// Unsupported syscall names fail setup before the launcher can run.
const restrictChild = String.raw`
import ctypes, errno, os, sys
sec = ctypes.CDLL('libseccomp.so.2')
sec.seccomp_init.restype = ctypes.c_void_p
policy = ctypes.c_void_p(sec.seccomp_init(0x7fff0000))  # SCMP_ACT_ALLOW
for call in sys.argv[1].split():
    nr = sec.seccomp_syscall_resolve_name(call.encode())
    if not policy or nr < 0 or sec.seccomp_rule_add(policy, 0x00050000 | errno.EPERM, nr, 0):
        raise RuntimeError('unsupported seccomp rule: ' + call)
if sec.seccomp_load(policy):
    raise RuntimeError('seccomp unavailable')
os.execv(sys.executable, [sys.executable, *sys.argv[2:]])
`

const metadata = [
  'chmod fchmod fchmodat fchmodat2 chown fchown lchown fchownat',
  'utime utimes futimesat utimensat io_uring_setup',
  'setxattr lsetxattr fsetxattr setxattrat removexattr lremovexattr fremovexattr removexattrat',
].join(' ')

// Fail on a successful mutation or an unrelated error. These operations use
// real kernel checks in the launched process, with no policy shim in Python.
const payload = String.raw`
import errno, json, os, sys
from pathlib import Path
control = Path('.dsh-guard')
policy = control / 'policy.yaml'
out = Path('build')
trust = Path(sys.argv[1])
blocked = {}
def deny(key, action, accepted=(errno.EROFS, errno.EACCES, errno.EPERM)):
    try:
        action()
    except OSError as error:
        if error.errno not in accepted:
            raise
        blocked[key] = errno.errorcode[error.errno]
        return
    raise AssertionError(key + ' was permitted')

(out / 'result').write_text('ok')
assert policy.read_text() == (out / 'policy-alias').read_text() == 'version: 1'
deny('policy', lambda: policy.write_text('changed'))
deny('parent', lambda: (control / 'temp').write_text('changed'))
deny('rename', lambda: control.rename('moved'), (errno.EBUSY, errno.EROFS, errno.EACCES))
deny('ancestor', lambda: Path.cwd().rename(Path.cwd().parent / 'moved'), (errno.EBUSY, errno.EROFS, errno.EACCES))
deny('unlink', lambda: policy.unlink())
deny('alias', lambda: (out / 'policy-alias').write_text('changed'))
deny('linked-parent', lambda: (out / 'parent-alias' / 'policy.yaml').write_text('changed'))
deny('hardlink', lambda: os.link(policy, out / 'alias'), (errno.EACCES, errno.EXDEV, errno.EROFS, errno.EPERM))
deny('replace', lambda: (out / 'result').replace(policy), (errno.EACCES, errno.EXDEV, errno.EROFS))
deny('inherited-policy', lambda: os.write(3, b'bad'), (errno.EBADF,))
deny('inherited-trust', lambda: os.write(4, b'bad'), (errno.EBADF,))
deny('trust-read', lambda: trust.read_bytes(), (errno.EACCES, errno.ENOENT))
deny('trust-dir', lambda: trust.parent.rename(trust.parent.with_name('moved')), (errno.EACCES, errno.ENOENT, errno.EROFS))
deny('trust-alias', lambda: (out / 'trust-alias').write_text('bad'), (errno.EACCES, errno.ENOENT))
if sys.argv[2] != 'bare':
    with policy.open('rb') as handle:
        deny('fchmod', lambda: os.fchmod(handle.fileno(), 0o640))
    child = os.fork()
    if child == 0:
        deny('child-write', lambda: policy.write_text('bad'))
        deny('child-chmod', lambda: control.chmod(0o750))
        (out / 'child').write_text('ok')
        os._exit(0)
    assert os.waitpid(child, 0)[1] == 0
if sys.argv[2] == 'whole':
    Path('added').mkdir()
    Path('added/output').write_text('ok')
else:
    deny('sibling', lambda: Path('sibling').write_text('bad'))
exposed = []
for label, target in [('policy', policy), ('control', control), ('trust', trust), ('trust-parent', trust.parent)]:
    mode = 0o750 if label in ('control', 'trust-parent') else 0o640
    if sys.argv[2] == 'bare':
        target.chmod(mode)
        os.utime(target, (1, 1))
        os.setxattr(target, 'user.probe', b'modified')
        assert target.stat().st_mode & 0o777 == mode and target.stat().st_mtime == 1
        assert os.getxattr(target, 'user.probe') == b'modified'
        exposed.append(label)
    else:
        errors = (errno.EROFS, errno.EPERM, errno.EACCES, errno.ENOENT)
        deny(label + '-chmod', lambda: target.chmod(mode), errors)
        deny(label + '-utime', lambda: os.utime(target, (1, 1)), errors)
        deny(label + '-xattr', lambda: os.setxattr(target, 'user.probe', b'bad'), errors)
print(json.dumps({'blocked': blocked, 'exposed': exposed}))
`

function exercise(backend, mode) {
  const base = join(home, backend + '-' + mode)
  const root = join(base, 'workspace')
  const control = join(root, '.dsh-guard')
  const policy = join(control, 'policy.yaml')
  const build = join(root, 'build')
  const trust = join(home, 'dsh-session-guard', 'trust.sqlite')
  mkdirSync(control, { recursive: true })
  mkdirSync(build)
  writeFileSync(policy, 'version: 1')
  symlinkSync(policy, join(build, 'policy-alias'))
  symlinkSync(control, join(build, 'parent-alias'))
  symlinkSync(trust, join(build, 'trust-alias'))

  const output = join(build, 'result')
  const alias = join(build, 'existing-alias')
  // An existing second name for the external private record inside a writable
  // directory would bypass pathname isolation. This check is pre-launch.
  if (mode === 'private-link') linkSync(trust, alias)
  const info = lstatSync(trust)
  if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077)) {
    assert.equal(mode, 'private-link')
    assert.equal(lstatSync(alias).ino, info.ino)
    unlinkSync(alias)
    assert(!existsSync(output))
    return { backend, mode, refused: 'private record is not exclusive', launched: false }
  }
  const allow = mode === 'whole' ? [grant(root, write)] : [grant(root, read), grant(build, write), grant(policy, read)]
  const plan = {
    backend, allow, read_only: mode === 'whole' ? [control] : [], cwd: root, stdin: 'ignore',
    argv: ['/usr/bin/python3', '-I', '-B', '-S', '-c', payload, trust, mode],
  }
  const config = join(base, 'plan.json')
  writeFileSync(config, JSON.stringify(plan))
  if (mode === 'alias') linkSync(policy, alias)
  if (mode === 'replacement') {
    renameSync(policy, join(base, 'original'))
    writeFileSync(policy, 'version: 1')
  }
  const snapshot = () => [control, policy, join(home, 'dsh-session-guard'), trust].map(path => {
    const { dev, ino, mode, nlink, mtimeNs, ctimeNs } = lstatSync(path, { bigint: true })
    return { dev, ino, mode, nlink, mtimeNs, ctimeNs }
  })
  const before = snapshot()
  const syscall = backend === 'landlock' ? 'landlock_create_ruleset' : 'unshare'
  const restrictions = []
  if (backend === 'landlock' && mode !== 'bare') restrictions.push(metadata)
  if (mode === 'unavailable') restrictions.push(syscall)
  const disable = restrictions.length ? ['-I', '-B', '-S', '-c', restrictChild, restrictions.join(' ')] : []
  const fds = [openSync(policy, 'r+'), openSync(trust, 'r+')]
  let result
  try {
    result = spawnSync('/usr/bin/python3', [...disable, ...python, '--confined-exec', '--policy', config, '--out-dir', base], {
      env: {}, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe', ...fds], timeout: 10_000,
    })
  } finally {
    fds.forEach(closeSync)
  }
  if (result.error) throw result.error
  assert(result.stdout, result.stderr || 'launcher produced no result')
  const answer = JSON.parse(result.stdout)
  assert.equal(readFileSync(policy, 'utf8'), 'version: 1', backend + '/' + mode)
  assert.equal(readFileSync(trust, 'utf8'), 'private')
  if (mode !== 'bare') assert.deepEqual(snapshot(), before)
  assert.deepEqual(readdirSync(control), ['policy.yaml'])
  const refuse = ['unavailable', 'alias', 'replacement'].includes(mode) || (backend === 'landlock' && mode === 'whole')
  if (refuse) {
    assert.equal(result.status, 4)
    assert(!answer.executed && !existsSync(output))
    if (mode === 'alias') assert.match(answer.launcher_error, /unsupported type or hard link/)
    else if (mode === 'replacement') assert.match(answer.launcher_error, /sandbox target changed/)
    else if (mode === 'whole') assert.match(answer.launcher_error, /Landlock cannot subtract a nested grant/)
    else if (backend === 'landlock') assert.equal(answer.abi_unavailable, true)
    else {
      assert.match(answer.launcher_error, /no trusted sandbox readiness report/)
      assert.match(readFileSync(join(base, 'err'), 'utf8'), /Operation not permitted/)
    }
    const refused = mode === 'whole' ? 'Landlock cannot subtract .dsh-guard. Limit writes to build or choose bwrap.'
      : mode === 'alias' ? 'protected file has another link'
      : mode === 'replacement' ? 'protected file changed' : syscall + ' unavailable'
    return { backend, mode, refused, launched: false }
  }
  assert.equal(result.status, 0, answer.launcher_error)
  assert.equal(answer.backend, backend)
  assert.equal(answer.landlock, backend === 'landlock')
  assert.equal(answer.rc, 0, readFileSync(join(base, 'err'), 'utf8'))
  assert.equal(readFileSync(output, 'utf8'), 'ok')
  if (mode === 'whole') assert.equal(readFileSync(join(root, 'added/output'), 'utf8'), 'ok')
  const { blocked, exposed } = JSON.parse(readFileSync(join(base, 'out'), 'utf8'))
  if (mode === 'bare') {
    assert.deepEqual(exposed, ['policy', 'control', 'trust', 'trust-parent'])
    return { backend, mode, unsupported: 'chmod, utime and xattr changed', exposed }
  }
  assert.deepEqual(exposed, [])
  assert.equal(readFileSync(join(build, 'child'), 'utf8'), 'ok')
  const expected = [
    'policy', 'parent', 'rename', 'ancestor', 'unlink', 'alias', 'linked-parent', 'hardlink', 'replace',
    'inherited-policy', 'inherited-trust', 'trust-read', 'trust-dir', 'trust-alias', 'fchmod',
    ...['control', 'policy', 'trust', 'trust-parent'].flatMap(name => ['chmod', 'utime', 'xattr'].map(op => name + '-' + op)),
  ]
  if (mode === 'subdir') expected.push('sibling')
  assert.deepEqual(Object.keys(blocked).sort(), expected.sort())
  return { backend, mode, seccomp: backend === 'landlock', output: 'ok', child: 'ok', denied: Object.keys(blocked) }
}

async function probe() {
  await import('../../next-host/host-loader.mjs')
  await import('../../next-host/host-version-guard.mjs')
  const { resolveDshHome } = await import('@deepseek-ai/dsh-home-paths')
  assert.equal(resolveDshHome(), home)
  const privateDir = join(home, 'dsh-session-guard')
  mkdirSync(privateDir, { mode: 0o700 })
  writeFileSync(join(privateDir, 'trust.sqlite'), 'private', { mode: 0o600 })
  const cases = []
  for (const backend of ['landlock', 'bwrap']) {
    for (const mode of ['subdir', 'whole', 'alias', 'private-link', 'replacement', 'unavailable']) cases.push(exercise(backend, mode))
  }
  cases.push(exercise('landlock', 'bare'))
  return { probe: 'config-root', host: RC31_HOST.version, cases }
}

let report
try { report = await probe() } finally { rmSync(await requireHome(home), { recursive: true }) }
console.log(JSON.stringify(report))
