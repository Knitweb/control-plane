import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AdapterHealthStatus, AdapterSystem, Observed } from '../../adapters/contract.js'
import { JsonlOutbox } from '../../outbox.js'
import type { ControlEvent } from '../../types.js'
import { assertValid } from './schemas.js'

/** Every event is a valid `knitweb.control.event/v1` with source, subject, idempotency key and provenance. */
export function assertEvents(events: ControlEvent[], system: AdapterSystem): void {
  assert.ok(events.length > 0, 'at least one event')
  for (const event of events) {
    assertValid(event)
    assert.equal(event.schema, 'knitweb.control.event/v1')
    assert.equal(event.source.system, system)
    assert.ok(event.subject.kind && event.subject.id, 'subject')
    assert.ok(event.idempotency_key.startsWith(`${system}:`), 'idempotency key is namespaced by system')
    assert.ok(event.provenance.length > 0, 'provenance')
    // A successful call's payload is a valid wire message of the contract.
    if (event.type !== 'adapter.health.updated') assertValid(event.payload)
  }
}

export function assertOk<T>(observed: Observed<T>, system: AdapterSystem): T {
  if (!observed.ok) assert.fail(`expected success, got ${observed.error.code}: ${observed.error.message}`)
  assertEvents(observed.events, system)
  assertValid(observed.value)
  return observed.value
}

export function assertFailure<T>(observed: Observed<T>, system: AdapterSystem, status: AdapterHealthStatus, code: string): void {
  if (observed.ok) assert.fail(`expected ${status}, got a successful call`)
  assertEvents(observed.events, system)
  assert.equal(observed.events.length, 1)
  const [event] = observed.events
  assert.equal(event?.type, 'adapter.health.updated')
  assert.equal(observed.status, status)
  assert.equal(event?.payload.status, status)
  assert.equal(event?.payload.code, code)
}

/** Seeing the same upstream state twice gives the same idempotency keys, so the outbox stores it once. */
export async function assertStoredOnce(first: ControlEvent[], second: ControlEvent[]): Promise<void> {
  assert.deepEqual(
    second.map((event) => event.idempotency_key),
    first.map((event) => event.idempotency_key),
  )
  const directory = await mkdtemp(join(tmpdir(), 'adapter-contract-'))
  try {
    const outbox = new JsonlOutbox(join(directory, 'outbox.jsonl'))
    for (const event of first) assert.equal((await outbox.append(event)).accepted, true)
    for (const event of second) assert.equal((await outbox.append(event)).accepted, false)
    assert.equal(await outbox.size(), first.length)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
