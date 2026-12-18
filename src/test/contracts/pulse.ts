/**
 * Contract tests for `knitweb.control.adapter.pulse/v1` (read-only). A real adapter passes these
 * with a harness that names one node and one actor it can read, and that can toggle whether the
 * node has a Lens installed.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type AdapterErrorCode, observe } from '../../adapters/contract.js'
import { PULSE_CONTRACT, pulseObservations, type ActorBalance, type Interpretation, type NodeHealth, type PulseReader } from '../../adapters/pulse.js'
import { assertFailure, assertOk, assertStoredOnce } from './events.js'
import { validatorFor } from './schemas.js'

export interface PulseHarness {
  reader: PulseReader
  known: { nodeId: string; actorId: string }
  /** Removes the node's Lens, so `interpret` answers the gateway's `501` as `not_ready`. */
  clearLens: () => void
  /** Makes the node's Lens raise, so `interpret` answers the gateway's `502` as `unavailable`. */
  breakLens: () => void
  injectFailure?: (code: AdapterErrorCode) => void
}

export function runPulseContract(name: string, setup: () => PulseHarness | Promise<PulseHarness>): void {
  const validate = validatorFor(PULSE_CONTRACT)
  const read = <T extends NodeHealth | ActorBalance | Interpretation>(harness: PulseHarness, operation: string, id: string, call: () => Promise<T>) =>
    observe(harness.reader.info(), operation, { kind: 'pulse.node', id }, call, pulseObservations, { validate })

  test(`${name}: info names the Pulse contract`, async () => {
    const { reader } = await setup()
    assert.equal(reader.info().system, 'pulse')
    assert.equal(reader.info().contract, PULSE_CONTRACT)
  })

  test(`${name}: node health is reported and stored once when seen twice`, async () => {
    const harness = await setup()
    const { nodeId } = harness.known
    const first = await read(harness, 'health', nodeId, () => harness.reader.nodeHealth(nodeId))
    const second = await read(harness, 'health', nodeId, () => harness.reader.nodeHealth(nodeId))
    const health = assertOk(first, 'pulse')
    assert.equal(health.node_id, nodeId)
    assert.equal(health.ok, true)
    await assertStoredOnce(first.events, second.events)
  })

  test(`${name}: a known actor's balance is reported`, async () => {
    const harness = await setup()
    const { nodeId, actorId } = harness.known
    const observed = await read(harness, 'balance', `${nodeId}/${actorId}`, () => harness.reader.actorBalance(nodeId, actorId))
    const balance = assertOk(observed, 'pulse')
    assert.equal(balance.id, actorId)
    assert.ok(balance.address.length > 0, 'address')
    assert.ok(Number.isInteger(balance.pulses) && balance.pulses >= 0, 'pulses')
  })

  test(`${name}: a registered Lens answers an interpretation, stored once when seen twice`, async () => {
    const harness = await setup()
    const { nodeId } = harness.known
    const query = 'what links to water'
    const first = await read(harness, 'interpret', nodeId, () => harness.reader.interpret(nodeId, query))
    const second = await read(harness, 'interpret', nodeId, () => harness.reader.interpret(nodeId, query))
    const interpretation = assertOk(first, 'pulse')
    assert.equal(interpretation.query, query)
    await assertStoredOnce(first.events, second.events)
  })

  test(`${name}: no Lens installed is Waiting for Evidence, not Blocked`, async () => {
    const harness = await setup()
    const { nodeId } = harness.known
    harness.clearLens()
    const observed = await read(harness, 'interpret', nodeId, () => harness.reader.interpret(nodeId, 'anything'))
    assertFailure(observed, 'pulse', 'waiting_for_evidence', 'not_ready')
  })

  test(`${name}: a Lens that raises is Blocked, and its error text is not copied into the event`, async () => {
    const harness = await setup()
    const { nodeId } = harness.known
    harness.breakLens()
    const observed = await read(harness, 'interpret', nodeId, () => harness.reader.interpret(nodeId, 'anything'))
    assertFailure(observed, 'pulse', 'blocked', 'unavailable')
    assert.doesNotMatch(JSON.stringify(observed.events), /secret|password|token/i)
  })

  test(`${name}: an unreachable node is Blocked, without throwing`, async (t) => {
    const harness = await setup()
    if (!harness.injectFailure) return t.skip('harness cannot inject failures')
    const { nodeId } = harness.known
    harness.injectFailure('unavailable')
    assertFailure(await read(harness, 'health', nodeId, () => harness.reader.nodeHealth(nodeId)), 'pulse', 'blocked', 'unavailable')
  })
}
