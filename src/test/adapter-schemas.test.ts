/** Schemas, sample payloads, content ids and the failure mapping shared by every adapter contract. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { CID_PATTERN, cid } from '../adapters/cid.js'
import { AdapterError, type AdapterInfo, contractIds, failureStatus, observe } from '../adapters/contract.js'
import { knowledgeObservations, type AssertReceipt, type AssertRequest, type FactQueryResult } from '../adapters/knowledge.js'
import { eventTypes } from '../types.js'
import { normalizeGithubWebhook } from '../webhook.js'
import { checkSamples, sampleFiles } from './contracts/check-samples.js'
import { assertFailure } from './contracts/events.js'
import { repoRoot, schemaFiles, validateMessage } from './contracts/schemas.js'

async function json<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(new URL(path, repoRoot), 'utf8')) as T
}

test('CIDs match the reference dag-cbor encoder byte for byte', async () => {
  // Generated with Knitweb/pulse src/knitweb/core/canonical.py (commit 8af2f14) from the same records.
  const vectors: { record: unknown; cid: string }[] = [
    { record: {}, cid: 'bafyreigbtj4x7ip5legnfznufuopl4sg4knzc2cof6duas4b3q2fy6swua' },
    {
      record: { class: 'Source', uri: 'https://example.org/datasets/boiling-points', retrieved_at: '2026-12-01T00:00:00Z' },
      cid: 'bafyreiegunjjy3rauuxht57jqscqzl7fois2pmjcpda6z45jbybst56hwa',
    },
    {
      record: {
        class: 'Fact',
        subject: 'example:water',
        predicate: 'example:boilingPointMilliKelvin',
        object: 373150,
        source: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy',
      },
      cid: 'bafyreib57u346mwct5zcjfdedbxvwdzto7rx56uhozpkf3g6in7whlwkum',
    },
    {
      record: {
        class: 'Link',
        src: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy',
        dst: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy',
        rel: 'supports',
        weight: 1,
      },
      cid: 'bafyreiapvdekzds4zjgen35ebphqrdk4awtqn5asdifbwgsawsqqnwenpu',
    },
    {
      record: {
        a: [1, -1, -24, -25, 23, 24, 255, 256, 65535, 65536, 4294967296, 9007199254740991],
        b: null,
        c: true,
        d: false,
        zz: 'é€😀',
        aa: { nested: ['x', {}] },
      },
      cid: 'bafyreibqmmxpzkybtzrkgz5hgjbmuro5qxs5yzhkaas3qyh32ml4wyigwm',
    },
  ]
  for (const vector of vectors) {
    assert.equal(cid(vector.record), vector.cid)
    assert.match(vector.cid, CID_PATTERN)
  }
})

test('CIDs refuse values without a canonical encoding', () => {
  for (const value of [0.5, Number.NaN, 2 ** 53, { x: 1.25 }, [undefined], new Date(0), Symbol('x')]) {
    assert.throws(() => cid(value), /canonical|safe integers|unsupported/, String(value))
  }
})

test('every sample payload validates against its contract schema', () => {
  const results = checkSamples(sampleFiles())
  assert.deepEqual(results.filter((result) => !result.ok), [])
  assert.ok(results.length >= 15)
})

test('the samples cover every message kind of every contract', async () => {
  const results = checkSamples(sampleFiles())
  for (const [system, id] of Object.entries(contractIds)) {
    const schema = await json<{ properties: { kind: { enum: string[] } } }>(schemaFiles[id])
    const seen = new Set(results.filter((result) => result.schema === id).map((result) => result.kind))
    assert.deepEqual(schema.properties.kind.enum.filter((kind) => !seen.has(kind)), [], `${system} samples`)
  }
})

test('knowledge samples carry the CIDs of their own records', async () => {
  const messages = await json<(FactQueryResult | AssertRequest | AssertReceipt | { kind: string })[]>('schemas/examples/knowledge.v1.json')
  const request = messages.find((message): message is AssertRequest => message.kind === 'assert_request')
  const receipt = messages.find((message): message is AssertReceipt => message.kind === 'assert_receipt')
  assert.equal(receipt?.cid, cid(request?.record))
  for (const message of messages) {
    if (message.kind !== 'fact_query_result') continue
    for (const entry of (message as FactQueryResult).entries) assert.equal(entry.cid, cid(entry.record))
  }
})

test('broken payloads fail validation', async () => {
  const [submission, , , result] = await json<Record<string, unknown>[]>('schemas/examples/agent.v1.json')
  const [manifest] = await json<Record<string, unknown>[]>('schemas/examples/molgang.v1.json')
  const knowledge = await json<Record<string, unknown>[]>('schemas/examples/knowledge.v1.json')
  const assertRequest = knowledge.find((message) => message.kind === 'assert_request') as { record: Record<string, unknown> }
  const fact = { schema: contractIds.knowledge, kind: 'assert_request', record: { class: 'Fact', subject: 's', predicate: 'p', object: 1, source: cid({}) } }
  assert.equal(validateMessage(fact).ok, true)
  const broken: [string, unknown][] = [
    ['unknown major version', { ...submission, schema: 'knitweb.control.adapter.agent/v2' }],
    ['unknown field', { ...submission, shell: 'rm -rf /' }],
    ['missing idempotency key', { ...submission, idempotency_key: undefined }],
    ['success without evidence', { ...result, evidence: [] }],
    ['bad artifact digest', { ...manifest, artifacts: [{ name: 'x', sha256: 'abc', size_bytes: 1 }] }],
    ['manifest without artifacts', { ...manifest, artifacts: [] }],
    ['float in a knowledge record', { ...fact, record: { ...fact.record, object: 0.5 } }],
    ['bad CID', { ...fact, record: { ...fact.record, source: 'Qm-not-a-cidv1' } }],
    ['unknown record class', { ...assertRequest, record: { ...assertRequest.record, class: 'Opinion' } }],
  ]
  for (const [name, message] of broken) {
    assert.equal(validateMessage(JSON.parse(JSON.stringify(message))).ok, false, name)
  }
})

test('the event schema lists every event type, and GitHub events validate against it too', async () => {
  const schema = await json<{ properties: { type: { enum: string[] } } }>(schemaFiles['knitweb.control.event/v1'])
  assert.deepEqual(schema.properties.type.enum, [...eventTypes])
  const event = normalizeGithubWebhook(
    'pull_request',
    'delivery-1',
    {
      action: 'opened',
      repository: { full_name: 'example-org/example' },
      pull_request: { number: 1, state: 'open', updated_at: '2026-12-18T10:00:00Z', head: { sha: 'a'.repeat(40), ref: 'feature' } },
    },
    new Date('2026-12-18T10:00:01Z'),
  )
  assert.deepEqual(validateMessage(event), { ok: true, schema: 'knitweb.control.event/v1', errors: '' })
  assert.equal(validateMessage({ ...event, provenance: [] }).ok, false, 'an event without provenance')
  assert.equal(validateMessage({ ...event, idempotency_key: '' }).ok, false, 'an event without an idempotency key')
})

const info: AdapterInfo = { system: 'knowledge', contract: contractIds.knowledge, base_uri: 'memory://knowledge' }

test('failure codes map to Blocked or Waiting for Evidence', () => {
  assert.equal(failureStatus('not_ready'), 'waiting_for_evidence')
  assert.equal(failureStatus('evidence_missing'), 'waiting_for_evidence')
  for (const code of ['unavailable', 'unauthorized', 'invalid_request', 'invalid_response', 'not_found'] as const) {
    assert.equal(failureStatus(code), 'blocked', code)
  }
})

test('a response that does not match the schema is Blocked as invalid_response', async () => {
  const garbage = { schema: contractIds.knowledge, kind: 'fact_query_result', entries: [{ cid: 'nope', record: {} }], truncated: false }
  const observed = await observe(info, 'query', { kind: 'knowledge.query', id: 'q' }, async () => garbage as FactQueryResult, knowledgeObservations, {
    validate: (value) => validateMessage(value).ok,
  })
  assertFailure(observed, 'knowledge', 'blocked', 'invalid_response')
})

test('an upstream exception is Blocked as unavailable, and its text is not copied into the event', async () => {
  const observed = await observe(
    info,
    'query',
    { kind: 'knowledge.query', id: 'q' },
    async (): Promise<FactQueryResult> => {
      throw new Error('connect ECONNREFUSED 10.0.0.7:5432 password=hunter2')
    },
    knowledgeObservations,
  )
  assertFailure(observed, 'knowledge', 'blocked', 'unavailable')
  assert.doesNotMatch(JSON.stringify(observed.events), /hunter2|10\.0\.0\.7/)
  const waiting = await observe(info, 'query', { kind: 'knowledge.query', id: 'q' }, async (): Promise<FactQueryResult> => {
    throw new AdapterError('not_ready')
  }, knowledgeObservations)
  assertFailure(waiting, 'knowledge', 'waiting_for_evidence', 'not_ready')
})

test('adapter modules depend on nothing but node:crypto, each other and the event types', async () => {
  const directory = new URL('src/adapters/', repoRoot)
  const files = (await readdir(directory)).filter((name) => name.endsWith('.ts'))
  assert.deepEqual(files.sort(), ['agent.ts', 'cid.ts', 'contract.ts', 'knowledge.ts', 'molgang.ts', 'numerai.ts', 'pulse.ts'])
  for (const file of files) {
    const source = await readFile(new URL(file, directory), 'utf8')
    const specifiers = [...source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+'([^']+)'/gm)].map((match) => match[1])
    assert.ok(specifiers.length > 0, `${file} has imports`)
    for (const specifier of specifiers) {
      assert.ok(specifier === 'node:crypto' || /^\.\/[a-z-]+\.js$/.test(specifier ?? '') || specifier === '../types.js', `${file} imports ${specifier}`)
    }
    assert.doesNotMatch(source, /\bimport\s*\(|\brequire\s*\(|\bfetch\s*\(|process\.env/, file)
  }
})
