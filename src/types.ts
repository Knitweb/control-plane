export type EventType =
  | 'github.issue.updated'
  | 'github.pull_request.updated'
  | 'github.workflow.completed'
  | 'github.project_item.updated'
  | 'agent.task.updated'
  | 'evidence.recorded'
  | 'adapter.health.updated'

export interface ProvenanceRef {
  uri: string
  sha?: string
}

export interface ControlEvent<T = unknown> {
  schema: 'knitweb.control.event/v1'
  id: string
  type: EventType
  /** When the event happened at its source; see `occurred_at_source`. */
  occurred_at: string
  /**
   * `payload` when `occurred_at` was taken from the source payload, `receipt` when the
   * source gave no usable timestamp and `occurred_at` is the time the event was received.
   */
  occurred_at_source?: 'payload' | 'receipt'
  /** When the control plane received the event. */
  received_at?: string
  source: {
    system: string
    repository?: string
    ref?: string
  }
  subject: {
    kind: string
    id: string
  }
  payload: T
  correlation_id?: string
  idempotency_key: string
  provenance: ProvenanceRef[]
}

export interface AppendResult {
  /** True when the event was stored; false when its idempotency key was already stored. */
  accepted: boolean
  /** Id of the stored event: the new one, or for a replay the one stored first. */
  event_id: string
  /** How many times this idempotency key was received again after it was first stored. */
  replay_count: number
}

export interface EventStore {
  append(event: ControlEvent): Promise<AppendResult>
  recent(limit: number): Promise<ControlEvent[]>
  size(): Promise<number>
}
