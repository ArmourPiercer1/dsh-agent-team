/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"doctor","evidence":["test:pass"],"tests":[
  ["v040-doctor-1","真实包清单与完整标准输入判定为就绪","The CLI consumes seven observations from standard input, accepts a complete set and reports ready only with a valid manifest"],
  ["v040-doctor-2","逐项区分不可用与缺证据并给出中文处置","Distinguish unavailable and missing checks in the report and process exit code"],
  ["v040-doctor-3","恶意内容与错误对象不会泄漏秘密且不会抛出","Untrusted diagnostic input cannot disclose arbitrary values"],
  ["v040-doctor-4","异常输入和无效状态绝不推断为就绪","Invalid status, manifest and malformed or oversized standard input cannot report success"]
]}]
*/
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { CHECK_IDS, diagnose, doctor, readManifest } from '../../../scripts/v040/doctor.mjs'

const readyInput = () => Object.fromEntries(CHECK_IDS.map(id => [id, { state: 'ready' }]))
const doctorPath = fileURLToPath(new URL('../../../scripts/v040/doctor.mjs', import.meta.url))

function runDoctor(input, status) {
  const result = spawnSync(process.execPath, [doctorPath], {
    input,
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  })
  assert.equal(result.error, undefined)
  assert.equal(result.signal, null)
  assert.equal(result.stderr, '')
  assert.equal(result.status, status)
  return JSON.parse(result.stdout)
}

test('真实包清单与完整标准输入判定为就绪', () => {
  const manifest = readManifest()
  assert.equal(typeof manifest, 'object')
  assert.equal(typeof manifest.name, 'string')
  assert.equal(typeof manifest.version, 'string')
  const report = doctor(Object.freeze(readyInput()))
  assert.equal(report.status, 'ready')
  assert.equal(report.code, 'V040_DOCTOR_READY')
  assert.deepEqual(report.checks.map(check => check.id), CHECK_IDS)
  assert(report.checks.every(check => check.status === 'ready' && check.code.endsWith('_READY')))
  assert(report.checks.every(check => check.advice === '无需处理。'))

  const cliReport = runDoctor(JSON.stringify(readyInput()), 0)
  assert.equal(cliReport.status, 'ready')
  assert.equal(cliReport.code, 'V040_DOCTOR_READY')
  assert.deepEqual(cliReport.checks.map(check => check.id), CHECK_IDS)
  assert(cliReport.checks.every(check => check.status === 'ready' && check.code.endsWith('_READY')))

  const boundaryText = JSON.stringify(readyInput())
  const boundary = runDoctor(boundaryText + ' '.repeat(64 * 1024 - Buffer.byteLength(boundaryText)), 0)
  assert.equal(boundary.status, 'ready')
})

test('逐项区分不可用与缺证据并给出中文处置', () => {
  const input = readyInput()
  input.installation = { state: 'unavailable', reason: 'package-missing' }
  input.backend = { state: 'unavailable', reason: 'no-backend' }
  input.routing = { state: 'unavailable', reason: 'credentials-missing' }
  input.tools = { state: 'unavailable', reason: 'duplicate-handler' }
  input.configuration = { state: 'unknown' }
  input.storage = {}
  const manifest = { name: 'pkg', version: '1.0.0' }
  const report = diagnose(manifest, input)
  const byId = Object.fromEntries(report.checks.map(check => [check.id, check]))
  assert.equal(report.status, 'unavailable')
  assert.equal(byId.installation.code, 'V040_INSTALLATION_PACKAGE_MISSING')
  assert.equal(byId.backend.code, 'V040_BACKEND_NO_BACKEND')
  assert.equal(byId.routing.code, 'V040_ROUTING_CREDENTIALS_MISSING')
  assert.equal(byId.tools.code, 'V040_TOOLS_DUPLICATE_HANDLER')
  assert.match(byId.routing.advice, /不会读取密钥/)
  assert.equal(byId.configuration.status, 'missing-evidence')
  assert.equal(byId.configuration.code, 'V040_CONFIGURATION_EVIDENCE_MISSING')
  assert.match(byId.configuration.advice, /不能视为就绪/)
  assert.equal(byId.storage.status, 'missing-evidence')
  const partial = readyInput()
  partial.recovery = { state: 'unknown' }
  const second = diagnose(manifest, partial)
  assert.equal(second.status, 'missing-evidence')
  assert.equal(second.code, 'V040_DOCTOR_EVIDENCE_MISSING')
  assert.equal(second.checks.at(-1).code, 'V040_RECOVERY_EVIDENCE_MISSING')

  const failedInput = readyInput()
  failedInput.backend = { state: 'unavailable', reason: 'no-backend' }
  const failedReport = runDoctor(JSON.stringify(failedInput), 1)
  assert.equal(failedReport.status, 'unavailable')
  assert.equal(failedReport.code, 'V040_DOCTOR_UNAVAILABLE')
  assert.equal(failedReport.checks.find(check => check.id === 'backend').code, 'V040_BACKEND_NO_BACKEND')

  const partialReport = runDoctor(JSON.stringify(partial), 2)
  assert.equal(partialReport.status, 'missing-evidence')
  assert.equal(partialReport.code, 'V040_DOCTOR_EVIDENCE_MISSING')
  assert.equal(partialReport.checks.find(check => check.id === 'recovery').code, 'V040_RECOVERY_EVIDENCE_MISSING')
})

test('恶意内容与错误对象不会泄漏秘密且不会抛出', () => {
  const secret = 'sk-live-DO-NOT-PRINT'
  const input = readyInput()
  input.installation = { state: 'ready', authorization: secret }
  input.backend = { state: 'unavailable', reason: new Error(secret) }
  input.storage = { state: 'unavailable', reason: secret }
  input.tools = new Proxy({}, { get() { throw new Error(secret) } })
  const manifest = {
    name: 'safe', version: '1.0.0', token: secret,
    get note() { throw new Error(secret) },
  }
  const report = diagnose(manifest, input)
  const text = JSON.stringify(report)
  const byId = Object.fromEntries(report.checks.map(check => [check.id, check]))
  assert.equal(byId.installation.status, 'ready')
  assert.equal(byId.backend.code, 'V040_BACKEND_UNAVAILABLE')
  assert.equal(byId.storage.code, 'V040_STORAGE_UNAVAILABLE')
  assert.equal(byId.tools.status, 'missing-evidence')
  assert(!text.includes(secret))
  assert(!text.includes('DO-NOT-PRINT'))
  const broken = Object.defineProperty({}, 'name', { get() { throw new Error(secret) } })
  const fallback = diagnose(broken, input.tools)
  assert.equal(fallback.status, 'unavailable')
  assert.equal(fallback.checks[0].code, 'V040_INSTALLATION_MANIFEST_INVALID')
  assert(!JSON.stringify(fallback).includes(secret))

  const hostile = readyInput()
  hostile.installation = { state: 'ready', authorization: secret }
  hostile.backend = { state: 'unavailable', reason: secret }
  hostile.storage = { state: 'unavailable', reason: { message: secret } }
  const hostileRun = runDoctor(JSON.stringify(hostile), 1)
  assert(!JSON.stringify(hostileRun).includes(secret))
  assert(!JSON.stringify(hostileRun).includes('DO-NOT-PRINT'))

  const malformedRun = runDoctor(`{"token":"${secret}"`, 1)
  assert(!JSON.stringify(malformedRun).includes(secret))
  assert(!JSON.stringify(malformedRun).includes('DO-NOT-PRINT'))
  assert.equal(malformedRun.error.code, 'V040_DOCTOR_INPUT_JSON_INVALID')
})

test('异常输入和无效状态绝不推断为就绪', () => {
  const manifest = { name: 'pkg', version: '1.0.0' }
  for (const product of [undefined, null, [], { backend: { state: 'ok' } }, { recovery: { state: 'readyish' } }]) {
    const report = diagnose(manifest, product)
    assert.equal(report.status, 'missing-evidence')
    assert.equal(report.code, 'V040_DOCTOR_EVIDENCE_MISSING')
    assert(report.checks.every(check => check.status === 'missing-evidence'))
  }
  const invalidManifest = diagnose(new Error('private'), readyInput())
  assert.equal(invalidManifest.status, 'unavailable')
  assert.equal(invalidManifest.checks[0].status, 'unavailable')
  assert.equal(invalidManifest.checks[0].code, 'V040_INSTALLATION_MANIFEST_INVALID')
  assert(!JSON.stringify(invalidManifest).includes('private'))

  const secret = 'OVERSIZE-DO-NOT-ECHO'
  const badInputs = [
    [Buffer.from([0xff, 0xfe]), 'V040_DOCTOR_INPUT_ENCODING_INVALID'],
    [Buffer.from(`{"token":"${secret}"`), 'V040_DOCTOR_INPUT_JSON_INVALID'],
    [Buffer.from('[]'), 'V040_DOCTOR_INPUT_OBJECT_REQUIRED'],
    [Buffer.from(`${secret}${'x'.repeat(64 * 1024)}`), 'V040_DOCTOR_INPUT_TOO_LARGE'],
  ]
  for (const [input, code] of badInputs) {
    const report = runDoctor(input, 1)
    assert(!JSON.stringify(report).includes(secret))
    assert.equal(report.status, 'unavailable')
    assert.equal(report.code, 'V040_DOCTOR_UNAVAILABLE')
    assert.equal(report.error.code, code)
    assert(report.checks.every(check => check.status === 'missing-evidence'))
  }

  for (const empty of ['', ' \t\n']) assert.equal(runDoctor(empty, 2).status, 'missing-evidence')
  const incomplete = runDoctor('{}', 2)
  assert.equal(incomplete.status, 'missing-evidence')
  assert.equal(incomplete.code, 'V040_DOCTOR_EVIDENCE_MISSING')
  assert(incomplete.checks.every(check => check.status === 'missing-evidence'))

  const forged = runDoctor(JSON.stringify({
    status: 'ready', code: 'V040_DOCTOR_READY', backend: { state: 'ok' },
  }), 2)
  assert.equal(forged.status, 'missing-evidence')
  assert(forged.checks.every(check => check.status === 'missing-evidence'))
})
