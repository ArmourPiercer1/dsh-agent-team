import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const PREVIEW = '/dsh-session-guard/preview'
const COMMIT = '/dsh-session-guard/commit'
const policy = directory => `version: 1\ntools:\n  read:\n    read:\n      allow: [${directory}]\n`

function assertJsonHeaders(response) {
  const headers = response.headers()
  assert.match(headers['content-type'] ?? '', /^application\/json\b/)
  assert.equal(headers['cache-control'], 'no-store')
  assert.equal(headers['x-frame-options'], 'SAMEORIGIN')
}

async function assertNavigationHeaders(response, origin) {
  const headers = await response.request().allHeaders()
  assert.equal(headers.origin, origin)
  assert.equal(response.request().isNavigationRequest(), true)
  assert.equal(response.frame().parentFrame() !== null, true)
  assert.equal(headers['content-type'], 'application/x-www-form-urlencoded')
}

export async function checkHuman({ page, browser, url, workspace, calls }) {
  assert.ok(browser.contexts().includes(page.context()), 'the guarded page must belong to the browser')
  const origin = new URL(url).origin
  const pathIs = (candidate, path) => new URL(candidate).pathname === path
  const region = page.getByRole('region', { name: 'Session permissions' })
  const button = name => region.getByRole('button', { name, exact: true })
  const previewNode = region.locator('pre[aria-label="Permission change preview"]')
  let sessionId

  const review = async () => {
    const control = button('Review permissions')
    await control.waitFor()
    const [response] = await Promise.all([
      page.waitForResponse(reply => reply.request().method() === 'POST' && pathIs(reply.url(), PREVIEW)),
      control.click(),
    ])
    assert.equal(response.status(), 200)
    assertJsonHeaders(response)
    const form = new URLSearchParams(response.request().postData() ?? '')
    assert.deepEqual([...form.keys()], ['id'])
    const requested = form.get('id')
    assert.equal(typeof requested, 'string')
    assert.ok(requested.length > 0)
    const { id, outcome, action, previous, challenge, digest, preview, expires } = await response.json()
    assert.equal(id, requested)
    if (sessionId === undefined) sessionId = id
    assert.equal(id, sessionId)
    assert.equal(outcome, 'preview')
    assert.equal(action, 'enable')
    assert.equal(previous, undefined)
    assert.equal(typeof challenge, 'string')
    assert.ok(challenge.length > 0)
    assert.equal(typeof digest, 'string')
    assert.ok(digest.length > 0)
    assert.equal(typeof preview, 'string')
    assert.ok(preview.length > 0)
    assert.equal(typeof expires, 'number')
    assert.ok(Number.isFinite(expires))
    await button('Confirm enable').waitFor()
    await button('Cancel').waitFor()
    await previewNode.waitFor({ state: 'visible' })
    assert.ok(((await previewNode.textContent()) ?? '').trim().length > 0)
    return { challenge }
  }

  const act = async (label, expected) => {
    const control = button(label)
    await control.waitFor()
    const [response] = await Promise.all([
      page.waitForResponse(reply => reply.request().method() === 'POST' && pathIs(reply.url(), COMMIT)),
      control.click(),
    ])
    assert.equal(response.status(), 200)
    assertJsonHeaders(response)
    await assertNavigationHeaders(response, origin)
    const { outcome } = await response.json()
    assert.equal(outcome, expected)
    await region.getByText(expected, { exact: true }).waitFor()
  }

  await button('Review permissions').waitFor()
  await region.getByText('Needs review', { exact: true }).waitFor()
  assert.equal(calls(), 0)

  const initial = await review()
  const confirm = button('Confirm enable')
  await confirm.evaluate(element => element.click())
  assert.equal(await confirm.isVisible(), true)
  assert.equal(await button('Cancel').isVisible(), true)
  assert.equal(await previewNode.isVisible(), true)
  assert.equal(calls(), 0)

  const [simulatedResponse, simulated] = await Promise.all([
    page.waitForResponse(reply => reply.request().method() === 'POST' && pathIs(reply.url(), COMMIT)),
    page.evaluate(async ({ id, challenge }) => {
      const response = await fetch('/dsh-session-guard/commit', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ id, challenge, action: 'enable' }),
      })
      const { outcome } = await response.json()
      return { status: response.status, outcome }
    }, { id: sessionId, challenge: initial.challenge }),
  ])
  assert.equal(simulatedResponse.status(), 403)
  assertJsonHeaders(simulatedResponse)
  assert.equal(simulated.status, 403)
  assert.equal(simulated.outcome, 'invalid')
  const fetchHeaders = await simulatedResponse.request().allHeaders()
  assert.equal(fetchHeaders.origin, origin)
  assert.equal(simulatedResponse.request().isNavigationRequest(), false)
  assert.equal(simulatedResponse.request().resourceType(), 'fetch')
  assert.equal(await confirm.isVisible(), true)
  assert.equal(await button('Cancel').isVisible(), true)
  assert.equal(calls(), 0)

  await act('Cancel', 'cancelled')
  assert.equal(await button('Confirm enable').count(), 0)
  assert.equal(await button('Cancel').count(), 0)
  assert.equal(await button('Review permissions').isVisible(), true)
  assert.equal(calls(), 0)

  await review()
  const second = await page.context().newPage()
  try {
    await second.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await second.goto(origin, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    const outcome = await second.evaluate(async id => {
      const response = await fetch('/dsh-session-guard/preview', { method: 'POST', body: new URLSearchParams({id}) })
      return (await response.json()).outcome
    }, sessionId)
    assert.equal(outcome, 'preview')
  } finally {
    await second.close()
  }
  assert.equal(await button('Confirm enable').isVisible(), true)
  await act('Confirm enable', 'invalid')
  assert.equal(await button('Review permissions').isVisible(), true)
  assert.equal(calls(), 0)

  await review()
  await writeFile(join(workspace, '.dsh-guard', 'policy.yaml'), policy('sibling'))
  await act('Confirm enable', 'changed')
  assert.equal(await region.getByText('Trusted', { exact: true }).count(), 0)
  assert.equal(await button('Review permissions').isVisible(), true)
  assert.equal(calls(), 0)

  await review()
  await act('Confirm enable', 'enabled')
  await button('Change permissions').waitFor()
  assert.equal(await region.getByText('Trusted', { exact: true }).isVisible(), true)
  assert.equal(calls(), 0)
  return sessionId
}
