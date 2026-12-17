import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  bodyWithinLimit,
  FixedWindowRateLimiter,
  isTrustedHost,
  isValidGithubDelivery,
  isValidGithubEventName,
  maxBodyBytes,
  normalizeHost,
  parseRateLimit,
  rateLimitSource,
  safeEqual,
  verifyGithubSignature,
} from '../security.js'
import { defaultBody, deliveryHeaders, sign, testAdminToken, testSecret, TestServer } from './harness.js'

test('GitHub signatures require an exact HMAC match', () => {
  const body = Buffer.from('{"action":"opened"}')
  const secret = 'test-secret'
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
  assert.equal(verifyGithubSignature(body, signature, secret), true)
  assert.equal(verifyGithubSignature(body, `${signature}x`, secret), false)
  assert.equal(verifyGithubSignature(body, signature, undefined), false)
})

test('security comparisons do not accept missing or different-length values', () => {
  assert.equal(safeEqual(undefined, 'secret'), false)
  assert.equal(safeEqual('a', 'b'), false)
  assert.equal(safeEqual('secret', 'secret'), true)
})

test('webhook body limits reject oversized declared lengths', () => {
  assert.equal(bodyWithinLimit('1048576'), true)
  assert.equal(bodyWithinLimit('1048577'), false)
  assert.equal(bodyWithinLimit('not-a-number'), false)
})

test('trusted hosts and delivery identifiers are explicit', () => {
  assert.equal(isTrustedHost('localhost:8787', ['localhost']), true)
  assert.equal(isTrustedHost('evil.example', ['localhost']), false)
  assert.equal(isValidGithubDelivery('abc-123'), true)
  assert.equal(isValidGithubDelivery(''), false)
  assert.equal(isValidGithubDelivery('delivery id'), false)
  assert.equal(isValidGithubEventName('projects_v2_item'), true)
  assert.equal(isValidGithubEventName(undefined), false)
  assert.equal(isValidGithubEventName('Issues'), false)
  assert.equal(isValidGithubEventName('issues; drop'), false)
})

test('webhook rate limiting uses a fixed window', () => {
  const limiter = new FixedWindowRateLimiter(2, 1000)
  assert.equal(limiter.allow('client', 0), true)
  assert.equal(limiter.allow('client', 1), true)
  assert.equal(limiter.allow('client', 2), false)
  assert.equal(limiter.allow('client', 1001), true)
})

test('host allowlist normalises ports on both the header and the entries', () => {
  assert.equal(isTrustedHost('control.example:443', ['control.example:443']), true)
  assert.equal(isTrustedHost('control.example', ['control.example:443']), true)
  assert.equal(isTrustedHost('Control.Example:8443', [' control.example ']), true)
  assert.equal(isTrustedHost('[::1]:8787', ['::1']), true)
  assert.equal(isTrustedHost('[::1]', ['[::1]:8787']), true)
  assert.equal(isTrustedHost('evil.example:443', ['control.example:443']), false)
  assert.equal(normalizeHost('::1'), '::1')
  assert.equal(normalizeHost('localhost:not-a-port'), undefined)
  assert.equal(normalizeHost('[bad'), undefined)
  assert.equal(isTrustedHost('[bad', ['localhost']), false)
  assert.equal(isTrustedHost(undefined, ['localhost']), false)
})

test('invalid webhook rate limits fall back to the default with a warning', () => {
  const warnings: string[] = []
  const warn = (message: string) => warnings.push(message)
  assert.equal(parseRateLimit(undefined, 60, warn), 60)
  assert.equal(parseRateLimit('120', 60, warn), 120)
  assert.equal(warnings.length, 0)
  for (const raw of ['sixty', '', '0', '-5', '1.5', '1e3', 'NaN', '99999999999999999999']) {
    assert.equal(parseRateLimit(raw, 60, warn), 60, raw)
  }
  assert.equal(warnings.length, 8)
  assert.match(warnings[0] ?? '', /"sixty".*default 60/)
})

test('rate-limit source uses X-Forwarded-For only behind a trusted proxy', () => {
  // Untrusted peer: the forwarded header is ignored.
  assert.equal(rateLimitSource('203.0.113.9', '198.51.100.1', []), '203.0.113.9')
  assert.equal(rateLimitSource('203.0.113.9', '198.51.100.1', ['10.0.0.1']), '203.0.113.9')
  // Trusted peer: the nearest hop that is not itself a trusted proxy is used.
  assert.equal(rateLimitSource('10.0.0.1', '198.51.100.1', ['10.0.0.1']), '198.51.100.1')
  assert.equal(rateLimitSource('::ffff:10.0.0.1', '198.51.100.1', ['10.0.0.1']), '198.51.100.1')
  assert.equal(rateLimitSource('10.0.0.1', 'spoofed, 198.51.100.1', ['10.0.0.1']), '198.51.100.1')
  assert.equal(rateLimitSource('10.0.0.1', '198.51.100.1, 10.0.0.2', ['10.0.0.1', '10.0.0.2']), '198.51.100.1')
  // Missing or malformed forwarded data falls back to the peer.
  assert.equal(rateLimitSource('10.0.0.1', undefined, ['10.0.0.1']), '10.0.0.1')
  assert.equal(rateLimitSource('10.0.0.1', 'not-an-ip', ['10.0.0.1']), '10.0.0.1')
  assert.equal(rateLimitSource(undefined, '198.51.100.1', ['10.0.0.1']), 'unknown')
})

// HTTP scenarios: each request goes through the real handler and the JSONL outbox.

let harness: TestServer

before(async () => {
  harness = await TestServer.start()
})

after(async () => {
  await harness.close()
})

function json(reply: { body: string }): Record<string, unknown> {
  return JSON.parse(reply.body) as Record<string, unknown>
}

test('a replayed delivery id is accepted once and then reported as a duplicate', async () => {
  const stored = await harness.eventCount()
  const first = await harness.delivery('replay-1')
  assert.equal(first.status, 202, first.body)
  assert.deepEqual({ ...json(first), event_id: undefined }, {
    accepted: true,
    status: 'accepted',
    event_id: undefined,
    replay_count: 0,
  })
  const eventId = json(first).event_id

  for (const replayCount of [1, 2]) {
    const replay = await harness.delivery('replay-1')
    assert.equal(replay.status, 200, replay.body)
    assert.deepEqual(json(replay), { accepted: false, status: 'duplicate', event_id: eventId, replay_count: replayCount })
  }

  // A differently signed body under the same delivery id is a replay too; it overwrites nothing.
  const altered = await harness.delivery('replay-1', {
    body: JSON.stringify({ action: 'deleted', repository: { full_name: 'knitweb/other' } }),
  })
  assert.equal(altered.status, 200)
  assert.equal(json(altered).event_id, eventId)
  assert.equal(json(altered).replay_count, 3)

  assert.equal(await harness.eventCount(), stored + 1)
  const event = (await harness.events()).find((candidate) => candidate.id === eventId)
  assert.equal((event?.payload as { action?: string }).action, 'opened')
  assert.equal((event?.source as { repository?: string }).repository, 'knitweb/example')
})

test('concurrent copies of one delivery store exactly one event', async () => {
  const stored = await harness.eventCount()
  const replies = await Promise.all(Array.from({ length: 8 }, () => harness.delivery('replay-burst')))
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 200, 200, 200, 200, 200, 200, 202])
  assert.equal(new Set(replies.map((reply) => json(reply).event_id)).size, 1)
  assert.deepEqual(replies.map((reply) => json(reply).replay_count).sort(), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.equal(await harness.eventCount(), stored + 1)
})

test('bad signatures are rejected before the body is parsed or stored', async () => {
  const stored = await harness.eventCount()
  // Only the scheme matters here: any sha1= value must be refused.
  const sha1 = `sha1=${'0123456789abcdef'.repeat(2)}01234567`
  const valid = sign(defaultBody)
  const cases: Array<[string, string | undefined]> = [
    ['missing', undefined],
    ['empty', ''],
    ['sha1 scheme', sha1],
    ['wrong secret', sign(defaultBody, 'wrong-secret')],
    ['truncated', valid.slice(0, -1)],
    ['extended', `${valid}0`],
    ['uppercase hex', `sha256=${valid.slice('sha256='.length).toUpperCase()}`],
    ['signature of another body', sign(defaultBody.replace('opened', 'closed'))],
    ['bare digest', valid.slice('sha256='.length)],
  ]
  for (const [name, signature] of cases) {
    const headers = deliveryHeaders(`bad-signature-${name.replaceAll(' ', '-')}`, defaultBody)
    if (signature === undefined) delete headers['x-hub-signature-256']
    else headers['x-hub-signature-256'] = signature
    const reply = await harness.send('POST', '/webhooks/github', headers, defaultBody)
    assert.equal(reply.status, 401, name)
    assert.deepEqual(json(reply), { error: 'invalid signature' }, name)
  }

  // Verification comes first: a bad signature wins over every parse or content error.
  const unsigned = { 'x-hub-signature-256': sign('{}', 'wrong-secret') }
  const malformed = await harness.delivery('bad-signature-json', { body: '{not json', headers: unsigned })
  assert.equal(malformed.status, 401)
  const plain = await harness.delivery('bad-signature-type', { headers: { ...unsigned, 'content-type': 'text/plain' } })
  assert.equal(plain.status, 401)
  const nullBody = await harness.delivery('bad-signature-null', { body: 'null', headers: unsigned })
  assert.equal(nullBody.status, 401)

  assert.equal(await harness.eventCount(), stored)
})

test('a webhook server without a secret fails closed', async () => {
  const unconfigured = await TestServer.start({ webhookSecret: undefined })
  try {
    for (const secret of [testSecret, '']) {
      const reply = await unconfigured.delivery(`no-secret-${secret.length}`, { secret })
      assert.equal(reply.status, 401)
    }
    assert.equal(await unconfigured.eventCount(), 0)
  } finally {
    await unconfigured.close()
  }
})

test('oversized bodies are refused whether declared or streamed', async () => {
  const stored = await harness.eventCount()
  const declared = await harness.send('POST', '/webhooks/github', { 'content-length': String(maxBodyBytes + 1) })
  assert.equal(declared.status, 413)

  // No Content-Length: the streaming check must stop the upload once it passes the cap.
  const chunk = Buffer.alloc(64 * 1024, 0x20)
  const chunks = Array.from({ length: Math.ceil((maxBodyBytes + 1) / chunk.length) + 1 }, () => chunk)
  const streamed = await harness.send(
    'POST',
    '/webhooks/github',
    { 'content-type': 'application/json', 'x-hub-signature-256': sign(Buffer.concat(chunks)) },
    chunks,
  )
  assert.equal(streamed.status, 413)
  assert.deepEqual(json(streamed), { error: 'payload too large' })
  assert.equal(await harness.eventCount(), stored)

  // A signed body of exactly the cap is still accepted.
  const prefix = '{"action":"opened","repository":{"full_name":"knitweb/example"},"pad":"'
  const atLimit = `${prefix}${'x'.repeat(maxBodyBytes - prefix.length - 2)}"}`
  assert.equal(Buffer.byteLength(atLimit), maxBodyBytes)
  const accepted = await harness.delivery('at-limit', { body: atLimit })
  assert.equal(accepted.status, 202, accepted.body)
  assert.equal(await harness.eventCount(), stored + 1)
})

test('event inspection rejects missing, malformed and wrong credentials', async () => {
  const basic = `Basic ${Buffer.from(`admin:${testAdminToken}`).toString('base64')}`
  const credentials: Array<Record<string, string>> = [
    {},
    { authorization: 'Bearer wrong-token' },
    { authorization: `Bearer ${testAdminToken}-extra` },
    { authorization: `Bearer ${testAdminToken.slice(0, -1)}` },
    { authorization: basic },
    { authorization: 'Bearer ' },
    { authorization: `bearer ${testAdminToken}` },
    { authorization: testAdminToken },
    { 'x-admin-token': testAdminToken },
  ]
  for (const headers of credentials) {
    const reply = await harness.send('GET', '/api/events', headers)
    assert.equal(reply.status, 401, JSON.stringify(headers))
    assert.deepEqual(json(reply), { error: 'unauthorized' })
  }
  for (const path of [`/api/events?token=${testAdminToken}`, `/api/events?access_token=${testAdminToken}`]) {
    assert.equal((await harness.send('GET', path)).status, 401, path)
  }
  const authorized = await harness.send('GET', '/api/events', { authorization: `Bearer ${testAdminToken}` })
  assert.equal(authorized.status, 200)
})

test('a server without an admin token refuses all event inspection', async () => {
  const unconfigured = await TestServer.start({ adminToken: undefined })
  try {
    for (const authorization of ['Bearer undefined', 'Bearer ', `Bearer ${testAdminToken}`]) {
      assert.equal((await unconfigured.send('GET', '/api/events', { authorization })).status, 401, authorization)
    }
  } finally {
    await unconfigured.close()
  }
})

test('no state-changing request is accepted on the event or webhook routes outside a signed POST', async () => {
  const stored = await harness.eventCount()
  const event = JSON.stringify({ schema: 'knitweb.control.event/v1', id: 'forged', type: 'evidence.recorded' })
  const admin = { authorization: `Bearer ${testAdminToken}`, 'content-type': 'application/json' }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const reply = await harness.send(method, '/api/events', admin, event)
    assert.equal(reply.status, 404, method)
  }
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const reply = await harness.send(method, '/webhooks/github', deliveryHeaders(`method-${method}`, defaultBody), defaultBody)
    assert.equal(reply.status, 404, method)
  }
  // The admin token does not stand in for a webhook signature.
  const tokenOnly = deliveryHeaders('admin-token-as-signature', defaultBody)
  delete tokenOnly['x-hub-signature-256']
  const reply = await harness.send('POST', '/webhooks/github', { ...tokenOnly, authorization: admin.authorization }, defaultBody)
  assert.equal(reply.status, 401)
  assert.equal(await harness.eventCount(), stored)
})

test('untrusted hosts are refused before any route runs', async () => {
  const stored = await harness.eventCount()
  const signed = await harness.delivery('untrusted-host', { headers: { host: 'evil.example' } })
  assert.equal(signed.status, 400)
  assert.deepEqual(json(signed), { error: 'untrusted host' })
  const forwarded = await harness.delivery('untrusted-forwarded-host', {
    headers: { host: 'evil.example', 'x-forwarded-host': 'localhost' },
  })
  assert.equal(forwarded.status, 400)
  const inspection = await harness.send('GET', '/api/events', {
    host: 'evil.example',
    authorization: `Bearer ${testAdminToken}`,
  })
  assert.equal(inspection.status, 400)
  assert.doesNotMatch(inspection.body, /events/)
  for (const host of ['localhost.evil.example', 'localhost@evil.example', 'evil.example:8787', 'localhost:8787:1', '']) {
    assert.equal((await harness.send('GET', '/health', { host })).status, 400, host)
  }
  assert.equal(await harness.eventCount(), stored)
})

test('invalid GitHub adapter input is rejected without being stored', async () => {
  const stored = await harness.eventCount()
  for (const body of ['null', '[]', '"text"', '42', 'true']) {
    const reply = await harness.delivery(`not-an-object-${body.length}`, { body })
    assert.equal(reply.status, 400, body)
    assert.deepEqual(json(reply), { error: 'JSON object required' })
  }
  const invalidJson = await harness.delivery('invalid-json', { body: '{"action":' })
  assert.equal(invalidJson.status, 400)
  const wrongType = await harness.delivery('wrong-type', { headers: { 'content-type': 'text/plain' } })
  assert.equal(wrongType.status, 415)

  const missingEvent = deliveryHeaders('missing-event', defaultBody)
  delete missingEvent['x-github-event']
  assert.equal((await harness.send('POST', '/webhooks/github', missingEvent, defaultBody)).status, 400)
  for (const name of ['Issues', 'issues; drop', 'x'.repeat(65)]) {
    const reply = await harness.delivery(`bad-event-${name.length}`, { headers: { 'x-github-event': name } })
    assert.equal(reply.status, 400, name)
    assert.deepEqual(json(reply), { error: 'valid GitHub event name required' })
  }

  const missingDelivery = deliveryHeaders('unused', defaultBody)
  delete missingDelivery['x-github-delivery']
  assert.equal((await harness.send('POST', '/webhooks/github', missingDelivery, defaultBody)).status, 400)
  assert.equal((await harness.delivery('bad delivery id')).status, 400)

  assert.equal(await harness.eventCount(), stored)
})

test('a stale redelivery keeps its own event time and is still deduplicated', async () => {
  const body = JSON.stringify({
    action: 'labeled',
    repository: { full_name: 'knitweb/example' },
    issue: { number: 6, state: 'open', updated_at: '2026-01-02T03:04:05Z', labels: [{ name: 'area:github' }] },
    label: { name: 'area:github' },
  })
  const first = await harness.delivery('stale-1', { body })
  assert.equal(first.status, 202, first.body)
  const event = (await harness.events()).find((candidate) => candidate.id === json(first).event_id)
  assert.equal(event?.occurred_at, '2026-01-02T03:04:05.000Z')
  assert.equal(event?.occurred_at_source, 'payload')
  assert.ok(Date.parse(String(event?.received_at)) > Date.parse('2026-01-02T03:04:05Z'))

  const redelivered = await harness.delivery('stale-1', { body })
  assert.equal(redelivered.status, 200)
  assert.equal(json(redelivered).status, 'duplicate')

  // Without a usable timestamp in the payload, receipt time is used and flagged.
  const ping = await harness.delivery('stale-ping', { body: '{"zen":"hi"}', headers: { 'x-github-event': 'ping' } })
  assert.equal(ping.status, 202, ping.body)
  const pinged = (await harness.events()).find((candidate) => candidate.id === json(ping).event_id)
  assert.equal(pinged?.occurred_at_source, 'receipt')
  assert.equal(pinged?.occurred_at, pinged?.received_at)
})
