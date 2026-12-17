import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { testSecret as secret, TestServer, type Reply } from './harness.js'

const failureLimit = 3
let harness: TestServer

function send(method: string, path: string, headers: Record<string, string>, body = ''): Promise<Reply> {
  return harness.send(method, path, headers, body)
}

function delivery(id: string, signWith = secret, extra: Record<string, string> = {}): Promise<Reply> {
  return harness.delivery(id, { secret: signWith, headers: extra })
}

before(async () => {
  harness = await TestServer.start({ webhookFailureLimit: failureLimit })
})

after(async () => {
  await harness.close()
})

test('failed signatures exhaust the per-source budget but signed deliveries still pass', async () => {
  const source = { 'x-forwarded-for': '198.51.100.7' }
  for (let attempt = 0; attempt < failureLimit; attempt += 1) {
    const reply = await delivery(`bad-${attempt}`, 'wrong-secret', source)
    assert.equal(reply.status, 401, reply.body)
  }
  const limited = await delivery('bad-over', 'wrong-secret', source)
  assert.equal(limited.status, 429)
  assert.equal(limited.headers['retry-after'], '60')

  // A correctly signed delivery from the exhausted source is never rate-limited.
  const accepted = await delivery('good-1', secret, source)
  assert.equal(accepted.status, 202, accepted.body)
  const duplicate = await delivery('good-1', secret, source)
  assert.equal(duplicate.status, 200, duplicate.body)

  // Other sources behind the same trusted proxy keep their own budget.
  const other = await delivery('bad-other', 'wrong-secret', { 'x-forwarded-for': '198.51.100.8' })
  assert.equal(other.status, 401)

  // Valid deliveries do not consume budget: many in a row all succeed.
  for (let index = 0; index < failureLimit * 2; index += 1) {
    const reply = await delivery(`good-batch-${index}`, secret, { 'x-forwarded-for': '198.51.100.9' })
    assert.equal(reply.status, 202, reply.body)
  }
  const fresh = await delivery('bad-fresh', 'wrong-secret', { 'x-forwarded-for': '198.51.100.9' })
  assert.equal(fresh.status, 401)
})

test('oversized webhook bodies count as unauthenticated failures', async () => {
  const source = { 'x-forwarded-for': '198.51.100.20' }
  for (let attempt = 0; attempt < failureLimit; attempt += 1) {
    const reply = await send('POST', '/webhooks/github', { 'content-length': '2000000', ...source })
    assert.equal(reply.status, 413)
  }
  const limited = await send('POST', '/webhooks/github', { 'content-length': '2000000', ...source })
  assert.equal(limited.status, 429)
})

test('host checks run before URL parsing and match port-qualified allowlist entries', async () => {
  assert.equal((await send('GET', '/health', { host: 'localhost' })).status, 200)
  assert.equal((await send('GET', '/health', { host: 'localhost:8787' })).status, 200)
  assert.equal((await send('GET', '/health', { host: 'evil.example' })).status, 400)
  const malformed = await send('GET', '/health', { host: '[bad' })
  assert.equal(malformed.status, 400)
  assert.match(malformed.body, /untrusted host/)
})
