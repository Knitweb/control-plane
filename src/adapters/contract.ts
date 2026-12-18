/**
 * Shared part of the adapter contracts (docs/adapter-contracts.md).
 *
 * An adapter only returns the wire messages of its contract. The control plane turns them
 * into `knitweb.control.event/v1` events with `observe`, so every adapter, fake or real,
 * yields events with the same source, subject, idempotency key and provenance rules, and
 * every adapter failure becomes a `blocked` or `waiting_for_evidence` health event.
 * This module has no dependencies, so it can ship in the runtime image.
 */
import { randomUUID } from 'node:crypto'
import type { ControlEvent, EventType, ProvenanceRef } from '../types.js'

export type AdapterSystem = 'agent' | 'molgang' | 'numerai' | 'knowledge' | 'pulse'

/** Versioned schema id of each contract; every wire message carries it in `schema`. */
export const contractIds = {
  agent: 'knitweb.control.adapter.agent/v1',
  molgang: 'knitweb.control.adapter.molgang/v1',
  numerai: 'knitweb.control.adapter.numerai/v1',
  knowledge: 'knitweb.control.adapter.knowledge/v1',
  pulse: 'knitweb.control.adapter.pulse/v1',
} as const satisfies Record<AdapterSystem, string>

export interface AdapterInfo {
  system: AdapterSystem
  contract: (typeof contractIds)[AdapterSystem]
  /** Where the adapter reads from: the published endpoint or artifact location. Used as provenance. */
  base_uri: string
}

/**
 * Failure codes an adapter throws as `AdapterError`. `not_ready` and `evidence_missing` mean
 * the work exists but its proof is not there yet; every other code blocks.
 */
export type AdapterErrorCode =
  | 'unavailable'
  | 'unauthorized'
  | 'invalid_request'
  | 'invalid_response'
  | 'not_found'
  | 'not_ready'
  | 'evidence_missing'

export class AdapterError extends Error {
  constructor(
    readonly code: AdapterErrorCode,
    message: string = code,
  ) {
    super(message)
    this.name = 'AdapterError'
  }
}

/** Same names as the backlog views `blocked` and `waiting_for_evidence`. */
export type AdapterHealthStatus = 'blocked' | 'waiting_for_evidence'

export function failureStatus(code: AdapterErrorCode): AdapterHealthStatus {
  return code === 'not_ready' || code === 'evidence_missing' ? 'waiting_for_evidence' : 'blocked'
}

export interface AdapterHealthPayload {
  status: AdapterHealthStatus
  code: AdapterErrorCode
  operation: string
  message: string
}

export interface Subject {
  kind: string
  id: string
}

/** What one wire message says, before it becomes an event. */
export interface Observation {
  type: EventType
  subject: Subject
  /** Deterministic: the same upstream state seen twice gives the same key. */
  idempotency_key: string
  /** The message's own time, when it has one. */
  occurred_at?: string
  /** Provenance beyond the adapter's `base_uri`, which is always included. */
  provenance?: ProvenanceRef[]
  payload: unknown
}

export function adapterEvent(info: AdapterInfo, observation: Observation, receivedAt: Date): ControlEvent {
  const received = receivedAt.toISOString()
  return {
    schema: 'knitweb.control.event/v1',
    id: randomUUID(),
    type: observation.type,
    occurred_at: observation.occurred_at ?? received,
    occurred_at_source: observation.occurred_at ? 'payload' : 'receipt',
    received_at: received,
    source: { system: info.system },
    subject: observation.subject,
    payload: observation.payload,
    idempotency_key: observation.idempotency_key,
    provenance: [{ uri: info.base_uri }, ...(observation.provenance ?? [])],
  }
}

export type Observed<T> =
  | { ok: true; value: T; events: ControlEvent[] }
  | { ok: false; status: AdapterHealthStatus; error: AdapterError; events: ControlEvent<AdapterHealthPayload>[] }

export interface ObserveOptions {
  /** Checks the wire message against its schema; a rejected message blocks as `invalid_response`. */
  validate?: (value: unknown) => boolean
  now?: () => Date
}

const maxMessageLength = 200

function asAdapterError(error: unknown, fallback: AdapterErrorCode): AdapterError {
  // Upstream error text is untrusted; only an AdapterError's own message is kept.
  if (error instanceof AdapterError) return error
  return new AdapterError(fallback, fallback === 'unavailable' ? 'adapter call failed' : 'adapter response not understood')
}

/**
 * Runs one adapter call and returns its events. It never throws: a failure is returned as a
 * single `adapter.health.updated` event whose status is `blocked` or `waiting_for_evidence`.
 */
export async function observe<T>(
  info: AdapterInfo,
  operation: string,
  subject: Subject,
  call: () => Promise<T>,
  describe: (value: T) => Observation[],
  options: ObserveOptions = {},
): Promise<Observed<T>> {
  const now = options.now ?? (() => new Date())
  let failure: AdapterError
  try {
    const value = await call()
    try {
      if (options.validate && !options.validate(value)) throw new AdapterError('invalid_response', 'response does not match the contract schema')
      return { ok: true, value, events: describe(value).map((observation) => adapterEvent(info, observation, now())) }
    } catch (error: unknown) {
      failure = asAdapterError(error, 'invalid_response')
    }
  } catch (error: unknown) {
    failure = asAdapterError(error, 'unavailable')
  }
  const status = failureStatus(failure.code)
  const received = now()
  const payload: AdapterHealthPayload = {
    status,
    code: failure.code,
    operation,
    message: failure.message.slice(0, maxMessageLength),
  }
  const event = adapterEvent(
    info,
    {
      type: 'adapter.health.updated',
      subject,
      // Each failed call is its own observation, so the receipt time is part of the key.
      idempotency_key: `${info.system}:health:${operation}:${subject.id}:${failure.code}:${received.toISOString()}`,
      payload,
    },
    received,
  ) as ControlEvent<AdapterHealthPayload>
  return { ok: false, status, error: failure, events: [event] }
}
