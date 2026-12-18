/**
 * Contract tests for `knitweb.control.adapter.knowledge/v1`. A real knowledge adapter passes these
 * with a harness around a store it may write test records to; every record here is unique per run.
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { cid } from '../../adapters/cid.js'
import { type AdapterErrorCode, observe } from '../../adapters/contract.js'
import {
  KNOWLEDGE_CONTRACT,
  knowledgeObservations,
  type AssertReceipt,
  type FactQuery,
  type FactQueryResult,
  type KnowledgeRecord,
  type KnowledgeStore,
} from '../../adapters/knowledge.js'
import { assertFailure, assertOk, assertStoredOnce } from './events.js'
import { assertValid, validatorFor } from './schemas.js'

export interface KnowledgeHarness {
  store: KnowledgeStore
  injectFailure?: (code: AdapterErrorCode) => void
}

function query(fields: Omit<FactQuery, 'schema' | 'kind'>): FactQuery {
  return { schema: KNOWLEDGE_CONTRACT, kind: 'fact_query', ...fields }
}

/** A Source, a Method, a Fact citing both, an Attestation of the Fact and a Link between them, unique per call. */
function recordSet(): KnowledgeRecord[] {
  const nonce = randomUUID()
  const source: KnowledgeRecord = { class: 'Source', uri: `https://example.org/contract/${nonce}`, retrieved_at: '2026-12-18T10:00:00Z' }
  const method: KnowledgeRecord = { class: 'Method', name: 'contract-check', version: nonce }
  const fact: KnowledgeRecord = {
    class: 'Fact',
    subject: `example:${nonce}`,
    predicate: 'example:countMilli',
    object: 1500,
    source: cid(source),
    method: cid(method),
  }
  const attestation: KnowledgeRecord = { class: 'Attestation', target: cid(fact), attester: 'did:key:example', signature: 'c2lnbmF0dXJl' }
  const link: KnowledgeRecord = { class: 'Link', src: cid(fact), dst: cid(source), rel: 'supports', weight: 1 }
  return [source, method, fact, attestation, link]
}

export function runKnowledgeContract(name: string, setup: () => KnowledgeHarness | Promise<KnowledgeHarness>): void {
  const validate = validatorFor(KNOWLEDGE_CONTRACT)
  const read = <T extends FactQueryResult | AssertReceipt>(harness: KnowledgeHarness, operation: string, id: string, call: () => Promise<T>) =>
    observe(harness.store.info(), operation, { kind: 'knowledge.query', id }, call, knowledgeObservations, { validate })

  test(`${name}: info names the knowledge contract`, async () => {
    const { store } = await setup()
    assert.equal(store.info().system, 'knowledge')
    assert.equal(store.info().contract, KNOWLEDGE_CONTRACT)
  })

  test(`${name}: assert returns the record's CIDv1 (dag-cbor, sha2-256), and asserting again is idempotent`, async () => {
    const { store } = await setup()
    for (const record of recordSet()) {
      const request = { schema: KNOWLEDGE_CONTRACT, kind: 'assert_request', record } as const
      assertValid(request)
      const receipt = await store.assert(request)
      assertValid(receipt)
      assert.equal(receipt.cid, cid(record))
      assert.equal(receipt.class, record.class)
      assert.equal(receipt.created, true)
      const again = await store.assert(request)
      assert.deepEqual([again.cid, again.created], [receipt.cid, false])
    }
  })

  test(`${name}: a query by CID returns the record, and each entry's CID matches its record`, async () => {
    const harness = await setup()
    const records = recordSet()
    for (const record of records) await harness.store.assert({ schema: KNOWLEDGE_CONTRACT, kind: 'assert_request', record })
    for (const record of records) {
      const id = cid(record)
      const first = await read(harness, 'query', id, () => harness.store.query(query({ cid: id, limit: 1 })))
      const result = assertOk(first, 'knowledge')
      assert.deepEqual(result.entries, [{ cid: id, record }])
      assert.equal(first.events[0]?.idempotency_key, `knowledge:${id}`)
      assert.ok(first.events[0]?.provenance.some((ref) => ref.cid === id))
      const second = await read(harness, 'query', id, () => harness.store.query(query({ cid: id, limit: 1 })))
      await assertStoredOnce(first.events, second.events)
    }
  })

  test(`${name}: a fact query filters on subject and predicate, cites the source and honours the limit`, async () => {
    const harness = await setup()
    const records = recordSet()
    for (const record of records) await harness.store.assert({ schema: KNOWLEDGE_CONTRACT, kind: 'assert_request', record })
    const fact = records.find((record) => record.class === 'Fact')
    assert.ok(fact?.class === 'Fact')
    const observed = await read(harness, 'query', fact.subject, () =>
      harness.store.query(query({ class: 'Fact', subject: fact.subject, predicate: fact.predicate, limit: 10 })),
    )
    const result = assertOk(observed, 'knowledge')
    assert.deepEqual(result.entries.map((entry) => entry.cid), [cid(fact)])
    assert.equal(result.truncated, false)
    assert.ok(observed.events[0]?.provenance.some((ref) => ref.cid === fact.source), 'the fact cites its source')
    const limited = await harness.store.query(query({ class: 'Link', limit: 1 }))
    assertValid(limited)
    assert.ok(limited.entries.length <= 1)
    for (const entry of limited.entries) assert.equal(entry.cid, cid(entry.record))
  })

  test(`${name}: a record with a float is rejected as not canonical, which is Blocked`, async () => {
    const harness = await setup()
    const record = { class: 'Fact', subject: 'example:x', predicate: 'example:ratio', object: 0.5, source: cid({}) } as KnowledgeRecord
    const observed = await observe(
      harness.store.info(),
      'assert',
      { kind: 'knowledge.record', id: 'float' },
      () => harness.store.assert({ schema: KNOWLEDGE_CONTRACT, kind: 'assert_request', record }),
      knowledgeObservations,
    )
    assertFailure(observed, 'knowledge', 'blocked', 'invalid_request')
  })

  test(`${name}: a query limit outside 1-100 is Blocked`, async () => {
    const harness = await setup()
    assertFailure(await read(harness, 'query', 'limit', () => harness.store.query(query({ limit: 0 }))), 'knowledge', 'blocked', 'invalid_request')
  })

  test(`${name}: an unreachable store is Blocked, without throwing`, async (t) => {
    const harness = await setup()
    if (!harness.injectFailure) return t.skip('harness cannot inject failures')
    harness.injectFailure('unavailable')
    assertFailure(await read(harness, 'query', 'any', () => harness.store.query(query({ limit: 1 }))), 'knowledge', 'blocked', 'unavailable')
  })
}
