import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { TextDecoder } from 'node:util'

import { diagnose } from '../../packages/runtime/src/composition/diagnostics.ts'
export { diagnose, CHECK_IDS } from '../../packages/runtime/src/composition/diagnostics.ts'

const MAX_INPUT_BYTES = 64 * 1024

const INPUT_ERRORS = Object.freeze({
  'too-large': Object.freeze({ code: 'V040_DOCTOR_INPUT_TOO_LARGE', message: '标准输入超过 64 KiB 上限。' }),
  encoding: Object.freeze({ code: 'V040_DOCTOR_INPUT_ENCODING_INVALID', message: '标准输入不是有效的 UTF-8 文本。' }),
  json: Object.freeze({ code: 'V040_DOCTOR_INPUT_JSON_INVALID', message: '标准输入不是有效的 JSON。' }),
  object: Object.freeze({ code: 'V040_DOCTOR_INPUT_OBJECT_REQUIRED', message: '标准输入必须是 JSON 对象。' }),
  unreadable: Object.freeze({ code: 'V040_DOCTOR_INPUT_UNREADABLE', message: '无法读取标准输入。' }),
})

export function readManifest() {
  return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
}

export function doctor(product) {
  let manifest = null
  try { manifest = readManifest() } catch {}
  return diagnose(manifest, product)
}

function inputFailure(kind) {
  return Object.freeze({
    ...doctor({}),
    status: 'unavailable',
    code: 'V040_DOCTOR_UNAVAILABLE',
    error: INPUT_ERRORS[kind] ?? INPUT_ERRORS.unreadable,
  })
}

// Offline evidence only. Runtime collection lives in the installed plugin.
async function readReport(input) {
  if (input.isTTY) return doctor({})
  const chunks = []
  let size = 0
  try {
    for await (const chunk of input) {
      size += chunk.length
      if (size > MAX_INPUT_BYTES) return inputFailure('too-large')
      chunks.push(chunk)
    }
  } catch { return inputFailure('unreadable') }

  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)) }
  catch { return inputFailure('encoding') }
  if (!text.trim()) return doctor({})

  let value
  try { value = JSON.parse(text) } catch { return inputFailure('json') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return inputFailure('object')
  return doctor(value)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const report = await readReport(process.stdin)
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  process.exitCode = report.status === 'ready' ? 0 : report.status === 'unavailable' ? 1 : 2
}
