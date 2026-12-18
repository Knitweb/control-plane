/**
 * Knowledge contract (`knitweb.control.adapter.knowledge/v1`): query and assert records of the
 * five core classes Fact, Source, Method, Attestation and Link. Every record is addressed by its
 * CIDv1 (dag-cbor, sha2-256), so the same record has the same id in every system. `assert` is a
 * write and is not called by the service in v0.1; the read side is `KnowledgeReader`.
 */
import { AdapterError, type AdapterErrorCode, type AdapterInfo, contractIds, type Observation } from './contract.js'
import { CanonicalError, cid } from './cid.js'

export const KNOWLEDGE_CONTRACT = contractIds.knowledge

export const recordClasses = ['Fact', 'Source', 'Method', 'Attestation', 'Link'] as const
export type RecordClass = (typeof recordClasses)[number]

/** Integers only: canonical CBOR has no floats. Scale a measured value into an integer unit instead. */
export type Scalar = string | number | boolean

export interface FactRecord {
  class: 'Fact'
  subject: string
  predicate: string
  object: Scalar
  /** CID of the Source record. */
  source: string
  /** CID of the Method record. */
  method?: string
  observed_at?: string
}

export interface SourceRecord {
  class: 'Source'
  uri: string
  title?: string
  retrieved_at?: string
  sha256?: string
}

export interface MethodRecord {
  class: 'Method'
  name: string
  version?: string
  uri?: string
}

export interface AttestationRecord {
  class: 'Attestation'
  /** CID of the attested record. */
  target: string
  /** Who attests, e.g. a DID or a key id. */
  attester: string
  signature: string
}

export interface LinkRecord {
  class: 'Link'
  src: string
  dst: string
  rel: string
  weight: number
}

export type KnowledgeRecord = FactRecord | SourceRecord | MethodRecord | AttestationRecord | LinkRecord

export interface KnowledgeEntry {
  cid: string
  record: KnowledgeRecord
}

/** One record with its CID: the payload of a `knowledge.record.observed` event. */
export interface KnowledgeEntryMessage extends KnowledgeEntry {
  schema: typeof KNOWLEDGE_CONTRACT
  kind: 'knowledge_entry'
}

export interface FactQuery {
  schema: typeof KNOWLEDGE_CONTRACT
  kind: 'fact_query'
  class?: RecordClass
  subject?: string
  predicate?: string
  cid?: string
  /** 1 to 100. */
  limit: number
}

export interface FactQueryResult {
  schema: typeof KNOWLEDGE_CONTRACT
  kind: 'fact_query_result'
  /** Sorted by CID. */
  entries: KnowledgeEntry[]
  /** True when more records matched than `limit`. */
  truncated: boolean
}

export interface AssertRequest {
  schema: typeof KNOWLEDGE_CONTRACT
  kind: 'assert_request'
  record: KnowledgeRecord
}

export interface AssertReceipt {
  schema: typeof KNOWLEDGE_CONTRACT
  kind: 'assert_receipt'
  cid: string
  class: RecordClass
  /** False when the record was already known. */
  created: boolean
}

export interface KnowledgeReader {
  info(): AdapterInfo
  /** Throws `invalid_request` for a limit outside 1-100. */
  query(query: FactQuery): Promise<FactQueryResult>
}

export interface KnowledgeStore extends KnowledgeReader {
  /** Returns the record's CID; throws `invalid_request` for a record that is not canonical (e.g. a float). */
  assert(request: AssertRequest): Promise<AssertReceipt>
}

export function knowledgeObservations(message: FactQueryResult | AssertReceipt): Observation[] {
  if (message.kind === 'assert_receipt') {
    return [
      {
        type: 'knowledge.record.observed',
        subject: { kind: `knowledge.${message.class.toLowerCase()}`, id: message.cid },
        idempotency_key: `knowledge:${message.cid}`,
        provenance: [{ uri: `cid:${message.cid}`, cid: message.cid }],
        payload: message,
      },
    ]
  }
  return message.entries.map((entry) => ({
    type: 'knowledge.record.observed',
    subject: { kind: `knowledge.${entry.record.class.toLowerCase()}`, id: entry.cid },
    idempotency_key: `knowledge:${entry.cid}`,
    provenance: [
      { uri: `cid:${entry.cid}`, cid: entry.cid },
      ...(entry.record.class === 'Fact' ? [{ uri: `cid:${entry.record.source}`, cid: entry.record.source }] : []),
    ],
    payload: { schema: KNOWLEDGE_CONTRACT, kind: 'knowledge_entry', ...entry } satisfies KnowledgeEntryMessage,
  }))
}

/** In-memory knowledge store: content-addressed, append-only. */
export class InMemoryKnowledge implements KnowledgeStore {
  private readonly records = new Map<string, KnowledgeRecord>()
  private failure: AdapterError | undefined

  constructor(private readonly baseUri = 'memory://knowledge') {}

  info(): AdapterInfo {
    return { system: 'knowledge', contract: KNOWLEDGE_CONTRACT, base_uri: this.baseUri }
  }

  failNext(code: AdapterErrorCode): void {
    this.failure = new AdapterError(code, `injected ${code}`)
  }

  private check(): void {
    const failure = this.failure
    this.failure = undefined
    if (failure) throw failure
  }

  async assert(request: AssertRequest): Promise<AssertReceipt> {
    this.check()
    const record = request.record
    if (!recordClasses.includes(record?.class)) throw new AdapterError('invalid_request', 'unknown record class')
    let id: string
    try {
      id = cid(record)
    } catch (error: unknown) {
      if (error instanceof CanonicalError) throw new AdapterError('invalid_request', error.message)
      throw error
    }
    const created = !this.records.has(id)
    if (created) this.records.set(id, structuredClone(record))
    return { schema: KNOWLEDGE_CONTRACT, kind: 'assert_receipt', cid: id, class: record.class, created }
  }

  async query(query: FactQuery): Promise<FactQueryResult> {
    this.check()
    if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100) {
      throw new AdapterError('invalid_request', 'limit must be 1 to 100')
    }
    const matches = [...this.records.entries()]
      .filter(([id, record]) => {
        if (query.cid !== undefined && id !== query.cid) return false
        if (query.class !== undefined && record.class !== query.class) return false
        if (query.subject !== undefined && (record.class !== 'Fact' || record.subject !== query.subject)) return false
        if (query.predicate !== undefined && (record.class !== 'Fact' || record.predicate !== query.predicate)) return false
        return true
      })
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return {
      schema: KNOWLEDGE_CONTRACT,
      kind: 'fact_query_result',
      entries: matches.slice(0, query.limit).map(([id, record]) => ({ cid: id, record: structuredClone(record) })),
      truncated: matches.length > query.limit,
    }
  }
}
