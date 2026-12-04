const port = process.argv[2]
const token = process.argv[3]
const method = process.argv[4]
const params = JSON.parse(process.argv[5] ?? '{}')
const url = `http://127.0.0.1:${port}/team-remote/${method}`
const res = await fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { cookie: token } : {}) },
  body: JSON.stringify({ type: 'client-request', rpcId: `ev-${Date.now()}`, method, payload: { version: 1, params } }),
})
console.log(`HTTP ${res.status}`)
console.log(await res.text())
