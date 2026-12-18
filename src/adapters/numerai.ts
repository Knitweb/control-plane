/**
 * Numerai contract (`knitweb.control.adapter.numerai/v1`), read-only: the submission status of
 * a model for a round, and the model's metrics for a scored round with the report they come from.
 */
import type { ProvenanceRef } from '../types.js'
import { AdapterError, type AdapterErrorCode, type AdapterInfo, contractIds, type Observation } from './contract.js'

export const NUMERAI_CONTRACT = contractIds.numerai

export type SubmissionState = 'missing' | 'pending' | 'validated' | 'scored' | 'failed'

export interface SubmissionStatus {
  schema: typeof NUMERAI_CONTRACT
  kind: 'submission_status'
  model_id: string
  round: number
  state: SubmissionState
  updated_at: string
  submitted_at?: string
  file_sha256?: string
}

export interface ModelMetric {
  name: string
  value: number
}

export interface ModelMetrics {
  schema: typeof NUMERAI_CONTRACT
  kind: 'model_metrics'
  model_id: string
  round: number
  as_of: string
  metrics: ModelMetric[]
  /** The report the metrics were read from, with its SHA-256. */
  report: Required<Pick<ProvenanceRef, 'uri' | 'sha'>>
}

export interface NumeraiReader {
  info(): AdapterInfo
  /** State `missing` when a known model has no submission for the round; `not_found` for an unknown model. */
  submissionStatus(modelId: string, round: number): Promise<SubmissionStatus>
  /** Throws `not_ready` before the round is scored, `evidence_missing` when it is scored but has no report. */
  modelMetrics(modelId: string, round: number): Promise<ModelMetrics>
}

const subject = (modelId: string, round: number) => ({ kind: 'numerai.model_round', id: `${modelId}/round/${round}` })

export function numeraiObservations(message: SubmissionStatus | ModelMetrics): Observation[] {
  if (message.kind === 'model_metrics') {
    return [
      {
        type: 'numerai.metrics.updated',
        subject: subject(message.model_id, message.round),
        idempotency_key: `numerai:${message.model_id}:${message.round}:metrics:${message.report.sha}`,
        occurred_at: message.as_of,
        provenance: [message.report],
        payload: message,
      },
    ]
  }
  return [
    {
      type: 'numerai.submission.updated',
      subject: subject(message.model_id, message.round),
      idempotency_key: `numerai:${message.model_id}:${message.round}:submission:${message.state}:${message.updated_at}`,
      occurred_at: message.updated_at,
      payload: message,
    },
  ]
}

/** In-memory Numerai source, seeded with submissions and metrics. */
export class InMemoryNumerai implements NumeraiReader {
  private failure: AdapterError | undefined

  constructor(
    private readonly data: { submissions: SubmissionStatus[]; metrics: ModelMetrics[] },
    private readonly clock: () => Date = () => new Date(),
    private readonly baseUri = 'memory://numerai',
  ) {}

  info(): AdapterInfo {
    return { system: 'numerai', contract: NUMERAI_CONTRACT, base_uri: this.baseUri }
  }

  failNext(code: AdapterErrorCode): void {
    this.failure = new AdapterError(code, `injected ${code}`)
  }

  private check(modelId: string): void {
    const failure = this.failure
    this.failure = undefined
    if (failure) throw failure
    const known = [...this.data.submissions, ...this.data.metrics].some((item) => item.model_id === modelId)
    if (!known) throw new AdapterError('not_found', 'unknown model')
  }

  async submissionStatus(modelId: string, round: number): Promise<SubmissionStatus> {
    this.check(modelId)
    const found = this.data.submissions.find((item) => item.model_id === modelId && item.round === round)
    if (found) return structuredClone(found)
    return { schema: NUMERAI_CONTRACT, kind: 'submission_status', model_id: modelId, round, state: 'missing', updated_at: this.clock().toISOString() }
  }

  async modelMetrics(modelId: string, round: number): Promise<ModelMetrics> {
    this.check(modelId)
    const found = this.data.metrics.find((item) => item.model_id === modelId && item.round === round)
    if (found) return structuredClone(found)
    const submission = this.data.submissions.find((item) => item.model_id === modelId && item.round === round)
    if (submission?.state === 'scored') throw new AdapterError('evidence_missing', 'round scored without a metrics report')
    throw new AdapterError('not_ready', 'round not scored yet')
  }
}
