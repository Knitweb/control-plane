/**
 * Runs the Pulse parsers (`parseGatewayHealth`, `parseGatewayInterpret`) against recorded gateway
 * response bodies — `src/test/fixtures/pulse-gateway.json`, sourced from Knitweb/pulse's own
 * documentation (see the fixture's `source` field) — instead of objects this adapter built itself.
 * This is the path a real, HTTP-backed Pulse adapter runs: fetch, parse the JSON body, hand it to
 * the same `parseGatewayX` function.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { contractIds, observe } from '../adapters/contract.js'
import { parseGatewayHealth, parseGatewayInterpret } from '../adapters/pulse.js'
import { assertFailure, assertOk } from './contracts/events.js'
import { repoRoot, validatorFor } from './contracts/schemas.js'

interface Fixture {
  source: { repository: string; commit: string; paths: string[] }
  gateway_health: unknown
  interpret_ok: unknown
  interpret_not_installed: unknown
  interpret_error: unknown
  malformed: unknown
}

async function loadFixture(): Promise<Fixture> {
  return JSON.parse(await readFile(new URL('src/test/fixtures/pulse-gateway.json', repoRoot), 'utf8')) as Fixture
}

const info = { system: 'pulse' as const, contract: contractIds.pulse, base_uri: 'https://example-node.invalid:8080' }
const validate = validatorFor(contractIds.pulse)

test('a recorded GatewayHealth body (from Knitweb/pulse docs) parses to a valid node_health event', async () => {
  const fixture = await loadFixture()
  assert.equal(fixture.source.repository, 'Knitweb/pulse')
  assert.match(fixture.source.commit, /^[0-9a-f]{40}$/)
  const observed = await observe(info, 'health', { kind: 'pulse.node', id: 'example-node' }, async () => parseGatewayHealth(fixture.gateway_health, 'example-node'), (message) =>
    message.kind === 'node_health' ? [{ type: 'pulse.node.updated', subject: { kind: 'pulse.node', id: message.node_id }, idempotency_key: `pulse:${message.node_id}:health:${message.ok}:${message.app}`, payload: message }] : [],
    { validate },
  )
  const health = assertOk(observed, 'pulse')
  assert.equal(health.app, 'molgang')
})

test('the recorded 200, 501 and 502 /interpret bodies (from docs/LENS_INTERPRET_ENDPOINT.md) each map correctly', async () => {
  const fixture = await loadFixture()
  const describe = (message: ReturnType<typeof parseGatewayInterpret>) => [
    { type: 'pulse.interpretation.recorded' as const, subject: { kind: 'pulse.interpretation', id: message.node_id }, idempotency_key: `pulse:${message.node_id}:interpret:${message.query}`, payload: message },
  ]

  const ok = await observe(info, 'interpret', { kind: 'pulse.interpretation', id: 'example-node' }, async () => parseGatewayInterpret(fixture.interpret_ok, 'example-node'), describe, { validate })
  const interpretation = assertOk(ok, 'pulse')
  assert.equal(typeof interpretation.result, 'object')

  const notInstalled = await observe(info, 'interpret', { kind: 'pulse.interpretation', id: 'example-node' }, async () => parseGatewayInterpret(fixture.interpret_not_installed, 'example-node'), describe, { validate })
  assertFailure(notInstalled, 'pulse', 'waiting_for_evidence', 'not_ready')

  const errored = await observe(info, 'interpret', { kind: 'pulse.interpretation', id: 'example-node' }, async () => parseGatewayInterpret(fixture.interpret_error, 'example-node'), describe, { validate })
  assertFailure(errored, 'pulse', 'blocked', 'unavailable')
})

test('a malformed gateway body is Blocked as invalid_response, not trusted', async () => {
  const fixture = await loadFixture()
  assert.throws(() => parseGatewayInterpret(fixture.malformed, 'example-node'), /GatewayInterpret/)
})
