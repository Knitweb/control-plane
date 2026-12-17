import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  bodyWithinLimit,
  FixedWindowRateLimiter,
  isTrustedHost,
  isValidGithubDelivery,
  normalizeHost,
  parseRateLimit,
  rateLimitSource,
  safeEqual,
  verifyGithubSignature,
} from '../security.js'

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
