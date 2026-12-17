import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createControlPlaneServer } from '../app.js'
import { JsonlOutbox } from '../outbox.js'

const secret = 'wiring-test-secret'
const failureLimit = 3
let server: Server
let port: number
let directory: string

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

function send(method: string, path: string, headers: Record<string, string>, body = ''): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method, path, headers: { host: 'localhost', ...headers }, agent: false },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        )
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

function delivery(id: string, signWith = secret, extra: Record<string, string> = {}): Promise<Reply> {
  const body = JSON.stringify({ action: 'opened', repository: { full_name: 'knitweb/example' } })
  const signature = `sha256=${createHmac('sha256', signWith).update(body).digest('hex')}`
  return send(
    'POST',
    '/webhooks/github',
    {
      'content-type': 'application/json',
      'x-github-event': 'issues',
      'x-github-delivery': id,
      'x-hub-signature-256': signature,
      ...extra,
    },
    body,
  )
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'control-plane-test-'))
  server = createControlPlaneServer({
    webhookSecret: secret,
    adminToken: 'admin-token',
    outbox: new JsonlOutbox(join(directory, 'outbox.jsonl')),
    trustedHosts: ['localhost:8787'],
    trustedProxies: ['127.0.0.1'],
    webhookFailureLimit: failureLimit,
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

after(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(directory, { recursive: true, force: true })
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
