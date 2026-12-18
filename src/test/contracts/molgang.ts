/**
 * Contract tests for `knitweb.control.adapter.molgang/v1` (read-only). A real adapter passes these
 * with a harness that names one engine version it publishes.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type AdapterErrorCode, observe } from '../../adapters/contract.js'
import { MOLGANG_CONTRACT, molgangObservations, type EngineManifest, type EngineManifestList, type MolgangReader } from '../../adapters/molgang.js'
import { assertFailure, assertOk, assertStoredOnce } from './events.js'
import { validatorFor } from './schemas.js'

export interface MolgangHarness {
  reader: MolgangReader
  /** An engine version the source publishes. */
  known: { engine: string; version: string }
  injectFailure?: (code: AdapterErrorCode) => void
}

export function runMolgangContract(name: string, setup: () => MolgangHarness | Promise<MolgangHarness>): void {
  const validate = validatorFor(MOLGANG_CONTRACT)
  const read = <T extends EngineManifest | EngineManifestList>(harness: MolgangHarness, operation: string, id: string, call: () => Promise<T>) =>
    observe(harness.reader.info(), operation, { kind: 'molgang.engine', id }, call, molgangObservations, { validate })

  test(`${name}: info names the Molgang contract`, async () => {
    const { reader } = await setup()
    assert.equal(reader.info().system, 'molgang')
    assert.equal(reader.info().contract, MOLGANG_CONTRACT)
  })

  test(`${name}: the manifest list is valid, sorted, and gives one event per manifest, stored once when seen twice`, async () => {
    const harness = await setup()
    const first = await read(harness, 'list', '*', () => harness.reader.listManifests())
    const second = await read(harness, 'list', '*', () => harness.reader.listManifests())
    const list = assertOk(first, 'molgang')
    assert.equal(first.events.length, list.manifests.length)
    const order = list.manifests.map((manifest) => `${manifest.engine}@${manifest.version}`)
    const sorted = [...list.manifests]
      .sort((a, b) => a.engine.localeCompare(b.engine) || a.version.localeCompare(b.version, 'en', { numeric: true }))
      .map((manifest) => `${manifest.engine}@${manifest.version}`)
    assert.deepEqual(order, sorted)
    await assertStoredOnce(first.events, second.events)
  })

  test(`${name}: a known manifest matches its list entry and names its source commit as provenance`, async () => {
    const harness = await setup()
    const { engine, version } = harness.known
    const observed = await read(harness, 'get', `${engine}@${version}`, () => harness.reader.getManifest(engine, version))
    const manifest = assertOk(observed, 'molgang')
    const list = await harness.reader.listManifests()
    assert.deepEqual(manifest, list.manifests.find((item) => item.engine === engine && item.version === version))
    assert.ok(observed.events[0]?.provenance.some((ref) => ref.uri === manifest.source.uri && ref.sha === manifest.source.commit_sha))
  })

  test(`${name}: an unknown engine version is Blocked`, async () => {
    const harness = await setup()
    const observed = await read(harness, 'get', 'no-such-engine@0.0.0', () => harness.reader.getManifest('no-such-engine', '0.0.0'))
    assertFailure(observed, 'molgang', 'blocked', 'not_found')
  })

  test(`${name}: an unreachable source is Blocked, without throwing`, async (t) => {
    const harness = await setup()
    if (!harness.injectFailure) return t.skip('harness cannot inject failures')
    harness.injectFailure('unavailable')
    assertFailure(await read(harness, 'list', '*', () => harness.reader.listManifests()), 'molgang', 'blocked', 'unavailable')
  })
}
