/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"readiness","evidence":["test:pass"],"tests":[["v040-r51-readiness-lifetimes","Headless and optional-surface controllers release acquired steps once in reverse","The controller advances through required steps without a surface, awaits readiness, and makes overlapping shutdown idempotent"],["v040-r51-readiness-failures","Startup exceptions settle failed at their stage and release fulfilled steps in reverse","Synchronous and asynchronous startup failures preserve their error and clean up only acquired steps"],["v040-r51-readiness-cancel-overlap","Cancellation during startup awaits the in-flight step and overlaps safely","In-flight startup is not pre-empted and overlapping cancellation shares one reverse cleanup"],["v040-r51-readiness-release-retry","A failing middle release blocks cleanup and retries single-flight with reentrant cancel","A middle release exception preserves the stack for retry while concurrent retries and synchronous reentrant cancellation share one cleanup"],["v040-r51-readiness-staged-rollback","A rejecting step unwinds its staged and earlier acquisitions in reverse","Every acquisition staged before a post-registration failure is released in reverse order, including a fulfilled cleanup returned by the prior step"],["v040-r51-readiness-malformed-cleanup","Malformed staged and fulfilled cleanup values fail startup and roll back","Invalid cleanup values are rejected instead of ignored, validated staged work unwinds, and later startup stages do not run"],["v040-r51-readiness-staged-cancel","Concurrent cancellation awaits late staged work and releases it in reverse","Cancellation during an in-flight staged acquisition shares one cleanup and includes acquisitions staged before the step settles"],["v040-r51-readiness-cancelled-rejection","Cancellation during an in-flight staged acquisition treats a late rejection as cancelled","Staged cleanups are still released in reverse and a rejection racing cancellation does not replace cancellation with startup failure"],["v040-r51-readiness-failed-release-retry","A failed cleanup for a failed acquisition blocks and retries single-flight","Cancellation cannot bypass a blocked startup rollback, fulfilled cleanups are not repeated, and concurrent retries finish the original failure"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { ReadinessController, createReadiness } from '../../../packages/runtime/src/composition/readiness.ts'

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

test('Headless and optional-surface controllers release acquired steps once in reverse', async () => {
  const order = []
  const headless = createReadiness({
    startStorage() {
      order.push('start:storage')
      return () => { order.push('release:storage') }
    },
    registerServices() {
      order.push('start:services')
      return () => { order.push('release:services') }
    },
  })

  assert.ok(headless instanceof ReadinessController)
  assert.deepEqual(order, ['start:storage'])
  assert.deepEqual(headless.status, { state: 'starting', stage: 'start-storage' })
  const headlessReady = await headless.ready
  assert.deepEqual(headlessReady, { state: 'ready', stage: 'complete' })
  assert.ok(Object.isFrozen(headlessReady))
  assert.deepEqual(headless.snapshot(), headlessReady)
  assert.deepEqual(order, ['start:storage', 'start:services'])

  const [first, second] = await Promise.all([headless.cancel(), headless.cancel()])
  const cancelled = { state: 'cancelled', stage: 'complete' }
  assert.deepEqual(first, cancelled)
  assert.deepEqual(second, cancelled)
  assert.deepEqual(order, ['start:storage', 'start:services', 'release:services', 'release:storage'])
  assert.deepEqual(await headless.ready, headlessReady)
  assert.deepEqual(headless.snapshot(), cancelled)

  const withSurface = []
  const optional = createReadiness({
    startStorage() {
      withSurface.push('start:storage')
      return () => { withSurface.push('release:storage') }
    },
    registerServices() {
      withSurface.push('start:services')
      return () => { withSurface.push('release:services') }
    },
    startSurface() {
      withSurface.push('start:surface')
      return () => { withSurface.push('release:surface') }
    },
  })

  assert.deepEqual(withSurface, ['start:storage'])
  assert.deepEqual(await optional.ready, { state: 'ready', stage: 'complete' })
  assert.deepEqual(withSurface, ['start:storage', 'start:services', 'start:surface'])
  assert.deepEqual(await optional.cancel(), cancelled)
  assert.deepEqual(withSurface, [
    'start:storage', 'start:services', 'start:surface',
    'release:surface', 'release:services', 'release:storage',
  ])
})

test('Startup exceptions settle failed at their stage and release fulfilled steps in reverse', async () => {
  const storageFailure = new Error('storage startup failed')
  const rejectedStorage = createReadiness({
    startStorage() { throw storageFailure },
    registerServices() { assert.fail('registerServices must not run after a storage failure') },
  })
  assert.deepEqual(await rejectedStorage.ready, {
    state: 'failed', stage: 'start-storage', startupError: storageFailure,
  })

  const serviceFailure = new Error('services startup failed')
  const serviceOrder = []
  const rejectedServices = createReadiness({
    startStorage() {
      serviceOrder.push('acquire:storage')
      return () => { serviceOrder.push('release:storage') }
    },
    registerServices() {
      serviceOrder.push('enter:services')
      throw serviceFailure
    },
    startSurface() { assert.fail('startSurface must not run after a services failure') },
  })
  assert.deepEqual(await rejectedServices.ready, {
    state: 'failed', stage: 'register-services', startupError: serviceFailure,
  })
  assert.deepEqual(serviceOrder, ['acquire:storage', 'enter:services', 'release:storage'])

  const surfaceFailure = new Error('surface startup failed')
  const surfaceOrder = []
  const rejectedSurface = createReadiness({
    startStorage() {
      surfaceOrder.push('acquire:storage')
      return () => { surfaceOrder.push('release:storage') }
    },
    registerServices() {
      surfaceOrder.push('acquire:services')
      return () => { surfaceOrder.push('release:services') }
    },
    startSurface() {
      surfaceOrder.push('enter:surface')
      return Promise.reject(surfaceFailure)
    },
  })
  assert.deepEqual(await rejectedSurface.ready, {
    state: 'failed', stage: 'start-surface', startupError: surfaceFailure,
  })
  assert.deepEqual(surfaceOrder, [
    'acquire:storage', 'acquire:services', 'enter:surface',
    'release:services', 'release:storage',
  ])
})

test('Cancellation during startup awaits the in-flight step and overlaps safely', async () => {
  const order = []
  const serviceStart = deferred()
  const serviceEntered = deferred()
  const serviceRelease = deferred()
  const serviceReleaseEntered = deferred()
  const controller = createReadiness({
    startStorage() {
      order.push('start:storage')
      return () => { order.push('release:storage') }
    },
    async registerServices() {
      order.push('start:services')
      serviceEntered.resolve()
      await serviceStart.promise
      return () => {
        order.push('release:services')
        serviceReleaseEntered.resolve()
        return serviceRelease.promise.then(() => { order.push('released:services') })
      }
    },
  })

  await serviceEntered.promise
  const firstCancel = controller.cancel()
  assert.deepEqual(controller.snapshot(), { state: 'cancelling', stage: 'register-services' })
  const secondCancel = controller.cancel()
  assert.deepEqual(order, ['start:storage', 'start:services'])

  serviceStart.resolve()
  await serviceReleaseEntered.promise
  assert.deepEqual(controller.snapshot(), { state: 'cancelling', stage: 'register-services' })
  assert.equal(order.includes('release:storage'), false)
  const thirdCancel = controller.cancel()

  serviceRelease.resolve()
  const snapshots = await Promise.all([firstCancel, secondCancel, thirdCancel])
  for (const snapshot of snapshots) {
    assert.deepEqual(snapshot, { state: 'cancelled', stage: 'complete' })
  }
  assert.deepEqual(order, [
    'start:storage', 'start:services', 'release:services', 'released:services', 'release:storage',
  ])
})

test('A failing middle release blocks cleanup and retries single-flight with reentrant cancel', async () => {
  const order = []
  const middleFailure = new Error('services release failed')
  const serviceRelease = deferred()
  const serviceReleaseEntered = deferred()
  const storageRelease = deferred()
  const storageReleaseEntered = deferred()
  let middleAttempts = 0
  let controller
  let reentrantCancel

  controller = createReadiness({
    startStorage() {
      order.push('acquire:storage')
      return () => {
        order.push('release:storage')
        storageReleaseEntered.resolve()
        return storageRelease.promise.then(() => { order.push('released:storage') })
      }
    },
    registerServices() {
      order.push('acquire:services')
      return () => {
        middleAttempts += 1
        order.push(`release:services:${middleAttempts}`)
        if (middleAttempts === 1) throw middleFailure
        reentrantCancel = controller.cancel()
        serviceReleaseEntered.resolve()
        return serviceRelease.promise.then(() => { order.push('released:services') })
      }
    },
    startSurface() {
      order.push('acquire:surface')
      return () => { order.push('release:surface') }
    },
  })

  const ready = await controller.ready
  assert.deepEqual(ready, { state: 'ready', stage: 'complete' })
  const blocked = await controller.cancel()
  assert.deepEqual(blocked, {
    state: 'release-blocked', stage: 'register-services', releaseError: middleFailure,
  })
  assert.deepEqual(controller.snapshot(), blocked)
  assert.deepEqual(await controller.ready, ready)
  assert.deepEqual(order, [
    'acquire:storage', 'acquire:services', 'acquire:surface',
    'release:surface', 'release:services:1',
  ])

  assert.deepEqual(await controller.cancel(), blocked)
  assert.equal(middleAttempts, 1)

  const retryOne = controller.retryRelease()
  const retryTwo = controller.retryRelease()
  await serviceReleaseEntered.promise
  assert.equal(middleAttempts, 2)
  assert.equal(controller.snapshot().state, 'cancelling')
  assert.equal(controller.snapshot().stage, 'register-services')
  assert.ok(reentrantCancel)

  serviceRelease.resolve()
  await storageReleaseEntered.promise
  assert.equal(controller.snapshot().state, 'cancelling')
  assert.equal(controller.snapshot().stage, 'start-storage')
  assert.deepEqual(order, [
    'acquire:storage', 'acquire:services', 'acquire:surface',
    'release:surface', 'release:services:1',
    'release:services:2', 'released:services', 'release:storage',
  ])

  storageRelease.resolve()
  const snapshots = await Promise.all([retryOne, retryTwo, reentrantCancel])
  const cancelled = { state: 'cancelled', stage: 'complete' }
  for (const snapshot of snapshots) assert.deepEqual(snapshot, cancelled)
  assert.deepEqual(order, [
    'acquire:storage', 'acquire:services', 'acquire:surface',
    'release:surface', 'release:services:1',
    'release:services:2', 'released:services', 'release:storage', 'released:storage',
  ])
  assert.equal(middleAttempts, 2)
  assert.deepEqual(controller.snapshot(), cancelled)
  assert.deepEqual(await controller.ready, ready)
})

test('A rejecting step unwinds its staged and earlier acquisitions in reverse', async () => {
  const order = []
  const failure = new Error('post-registration validation failed')
  const controller = createReadiness({
    startStorage(stage) {
      order.push('acquire:storage:first')
      stage(() => { order.push('release:storage:first') })
      order.push('acquire:storage:second')
      stage(() => { order.push('release:storage:second') })
      order.push('return:storage')
      return () => { order.push('release:storage:returned') }
    },
    registerServices(stage) {
      order.push('acquire:services:partial')
      stage(() => { order.push('release:services:partial') })
      order.push('validate:services')
      throw failure
    },
    startSurface() {
      order.push('enter:surface')
      assert.fail('startSurface must not run after a failed acquisition')
    },
  })

  assert.deepEqual(await controller.ready, {
    state: 'failed', stage: 'register-services', startupError: failure,
  })
  assert.deepEqual(order, [
    'acquire:storage:first', 'acquire:storage:second', 'return:storage',
    'acquire:services:partial', 'validate:services',
    'release:services:partial', 'release:storage:returned',
    'release:storage:second', 'release:storage:first',
  ])
  assert.deepEqual(controller.snapshot(), {
    state: 'failed', stage: 'register-services', startupError: failure,
  })
})

test('Malformed staged and fulfilled cleanup values fail startup and roll back', async () => {
  const rejectedReturn = createReadiness({
    startStorage() { return 42 },
    registerServices() { assert.fail('services must not start after a malformed storage cleanup') },
  })
  const rejectedReturnReady = await rejectedReturn.ready
  assert.equal(rejectedReturnReady.state, 'failed')
  assert.equal(rejectedReturnReady.stage, 'start-storage')
  assert.ok(rejectedReturnReady.startupError instanceof TypeError)

  const validationOrder = []
  const rejectedServicesReturn = createReadiness({
    startStorage(stage) {
      stage(() => { validationOrder.push('release:storage') })
    },
    async registerServices(stage) {
      stage(() => { validationOrder.push('release:services') })
      return 'not-a-cleanup'
    },
    startSurface() { assert.fail('surface must not start after a malformed services cleanup') },
  })
  const malformedReady = await rejectedServicesReturn.ready
  assert.equal(malformedReady.state, 'failed')
  assert.equal(malformedReady.stage, 'register-services')
  assert.ok(malformedReady.startupError instanceof TypeError)
  assert.deepEqual(validationOrder, ['release:services', 'release:storage'])

  const stagedOrder = []
  const rejectedStage = createReadiness({
    startStorage(stage) {
      stage(() => { stagedOrder.push('release:storage') })
      stage('not-a-cleanup')
    },
    registerServices() { assert.fail('services must not start after a malformed staged cleanup') },
  })
  const malformedStageReady = await rejectedStage.ready
  assert.equal(malformedStageReady.state, 'failed')
  assert.equal(malformedStageReady.stage, 'start-storage')
  assert.ok(malformedStageReady.startupError instanceof TypeError)
  assert.deepEqual(stagedOrder, ['release:storage'])
})

test('Concurrent cancellation awaits late staged work and releases it in reverse', async () => {
  const order = []
  const entered = deferred()
  const gate = deferred()
  let surfaceStarted = false
  const controller = createReadiness({
    startStorage(stage) {
      stage(() => { order.push('release:storage') })
    },
    async registerServices(stage) {
      stage(() => { order.push('release:services:early') })
      entered.resolve()
      await gate.promise
      stage(() => { order.push('release:services:late') })
      return () => { order.push('release:services:returned') }
    },
    startSurface() {
      surfaceStarted = true
      return () => { order.push('release:surface') }
    },
  })

  await entered.promise
  const first = controller.cancel()
  const second = controller.cancel()
  assert.deepEqual(controller.snapshot(), { state: 'cancelling', stage: 'register-services' })
  assert.deepEqual(order, [])

  gate.resolve()
  const snapshots = await Promise.all([first, second])
  for (const snapshot of snapshots) {
    assert.deepEqual(snapshot, { state: 'cancelled', stage: 'complete' })
  }
  assert.equal(surfaceStarted, false)
  assert.deepEqual(order, [
    'release:services:returned', 'release:services:late', 'release:services:early',
    'release:storage',
  ])
})

test('Cancellation during an in-flight staged acquisition treats a late rejection as cancelled', async () => {
  const order = []
  const entered = deferred()
  const gate = deferred()
  const lateFailure = new Error('late startup failure')
  const controller = createReadiness({
    startStorage(stage) {
      stage(() => { order.push('release:storage') })
    },
    async registerServices(stage) {
      stage(() => { order.push('release:services') })
      entered.resolve()
      await gate.promise
      throw lateFailure
    },
  })

  await entered.promise
  const cancelling = controller.cancel()
  assert.deepEqual(controller.snapshot(), { state: 'cancelling', stage: 'register-services' })
  gate.resolve()
  assert.deepEqual(await cancelling, { state: 'cancelled', stage: 'complete' })
  assert.deepEqual(controller.snapshot(), { state: 'cancelled', stage: 'complete' })
  assert.deepEqual(order, ['release:services', 'release:storage'])
})

test('A failed cleanup for a failed acquisition blocks and retries single-flight', async () => {
  const order = []
  const startupFailure = new Error('services startup failed after staging')
  const releaseFailure = new Error('storage partial release failed')
  let storageAttempts = 0
  const controller = createReadiness({
    startStorage(stage) {
      stage(() => {
        storageAttempts += 1
        order.push(`release:storage:${storageAttempts}`)
        if (storageAttempts === 1) throw releaseFailure
        order.push('released:storage')
      })
    },
    registerServices(stage) {
      stage(() => { order.push('release:services') })
      throw startupFailure
    },
    startSurface() { assert.fail('surface must not start after a failed acquisition') },
  })

  const blocked = await controller.ready
  assert.deepEqual(blocked, {
    state: 'release-blocked',
    stage: 'start-storage',
    startupError: startupFailure,
    releaseError: releaseFailure,
  })
  assert.deepEqual(controller.snapshot(), blocked)
  assert.deepEqual(order, ['release:services', 'release:storage:1'])

  assert.deepEqual(await controller.cancel(), blocked)
  assert.equal(storageAttempts, 1)
  assert.deepEqual(await controller.ready, blocked)

  const retryOne = controller.retryRelease()
  const cancelDuringRetry = controller.cancel()
  const retryTwo = controller.retryRelease()
  const snapshots = await Promise.all([retryOne, cancelDuringRetry, retryTwo])
  const failed = { state: 'failed', stage: 'register-services', startupError: startupFailure }
  for (const snapshot of snapshots) assert.deepEqual(snapshot, failed)
  assert.deepEqual(controller.snapshot(), failed)
  assert.deepEqual(await controller.ready, blocked)
  assert.deepEqual(await controller.retryRelease(), failed)
  assert.equal(storageAttempts, 2)
  assert.deepEqual(order, [
    'release:services', 'release:storage:1', 'release:storage:2', 'released:storage',
  ])
})
