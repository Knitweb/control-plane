/**
 * Agent runner contract (`knitweb.control.adapter.agent/v1`): submit a task, read its status
 * and its result. `submit` is the only write in the adapter contracts; the service does not
 * call it in v0.1. The read side is `AgentRunnerReader`.
 */
import type { ProvenanceRef } from '../types.js'
import { AdapterError, type AdapterErrorCode, type AdapterInfo, contractIds, type Observation } from './contract.js'

export const AGENT_CONTRACT = contractIds.agent

export type JsonObject = { [key: string]: unknown }
export type TaskState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface TaskSubmission {
  schema: typeof AGENT_CONTRACT
  kind: 'task_submission'
  /** Chosen by the caller; submitting the same key again returns the same task. */
  idempotency_key: string
  task_type: string
  input: JsonObject
  requested_at: string
  correlation_id?: string
}

export interface TaskReceipt {
  schema: typeof AGENT_CONTRACT
  kind: 'task_receipt'
  task_id: string
  idempotency_key: string
  state: TaskState
  accepted_at: string
}

export interface TaskStatus {
  schema: typeof AGENT_CONTRACT
  kind: 'task_status'
  task_id: string
  state: TaskState
  updated_at: string
  progress_percent?: number
  message?: string
}

export interface TaskArtifact {
  name: string
  uri: string
  sha256: string
}

export interface TaskResult {
  schema: typeof AGENT_CONTRACT
  kind: 'task_result'
  task_id: string
  state: 'succeeded' | 'failed' | 'cancelled'
  completed_at: string
  output?: JsonObject
  artifacts: TaskArtifact[]
  /** At least one entry when the task succeeded; without it the result is `evidence_missing`. */
  evidence: ProvenanceRef[]
  error?: string
}

export interface AgentRunnerReader {
  info(): AdapterInfo
  /** Throws `not_found` for an unknown task. */
  status(taskId: string): Promise<TaskStatus>
  /** Throws `not_ready` while the task is queued or running, `evidence_missing` for a success without evidence. */
  result(taskId: string): Promise<TaskResult>
}

export interface AgentRunner extends AgentRunnerReader {
  submit(task: TaskSubmission): Promise<TaskReceipt>
}

const subject = (taskId: string) => ({ kind: 'agent.task', id: taskId })

export function agentObservations(message: TaskReceipt | TaskStatus | TaskResult): Observation[] {
  if (message.kind === 'task_result') {
    return [
      {
        type: 'agent.task.updated',
        subject: subject(message.task_id),
        idempotency_key: `agent:${message.task_id}:result:${message.state}:${message.completed_at}`,
        occurred_at: message.completed_at,
        provenance: message.evidence,
        payload: message,
      },
    ]
  }
  const at = message.kind === 'task_receipt' ? message.accepted_at : message.updated_at
  return [
    {
      type: 'agent.task.updated',
      subject: subject(message.task_id),
      idempotency_key: `agent:${message.task_id}:${message.state}:${at}`,
      occurred_at: at,
      payload: message,
    },
  ]
}

interface FakeTask {
  id: string
  key: string
  state: TaskState
  accepted_at: string
  updated_at: string
  result?: Omit<TaskResult, 'schema' | 'kind' | 'task_id'>
}

export type FakeOutcome =
  | { state: 'succeeded'; output?: JsonObject; artifacts?: TaskArtifact[]; evidence: ProvenanceRef[] }
  | { state: 'failed' | 'cancelled'; error: string; evidence?: ProvenanceRef[] }

/** In-memory agent runner for tests and local runs. `start`, `finish` and `failNext` drive it. */
export class InMemoryAgentRunner implements AgentRunner {
  private readonly tasks = new Map<string, FakeTask>()
  private readonly byKey = new Map<string, string>()
  private failure: AdapterError | undefined
  private counter = 0

  constructor(
    private readonly clock: () => Date = () => new Date(),
    private readonly baseUri = 'memory://agent-runner',
  ) {}

  info(): AdapterInfo {
    return { system: 'agent', contract: AGENT_CONTRACT, base_uri: this.baseUri }
  }

  /** The next call fails with `code`. */
  failNext(code: AdapterErrorCode): void {
    this.failure = new AdapterError(code, `injected ${code}`)
  }

  private check(): void {
    const failure = this.failure
    this.failure = undefined
    if (failure) throw failure
  }

  private task(taskId: string): FakeTask {
    const task = this.tasks.get(taskId)
    if (!task) throw new AdapterError('not_found', 'unknown task')
    return task
  }

  private receipt(task: FakeTask): TaskReceipt {
    return { schema: AGENT_CONTRACT, kind: 'task_receipt', task_id: task.id, idempotency_key: task.key, state: task.state, accepted_at: task.accepted_at }
  }

  async submit(submission: TaskSubmission): Promise<TaskReceipt> {
    this.check()
    if (submission.schema !== AGENT_CONTRACT || !submission.idempotency_key) throw new AdapterError('invalid_request', 'not a task submission')
    const known = this.byKey.get(submission.idempotency_key)
    if (known) return this.receipt(this.task(known))
    const now = this.clock().toISOString()
    this.counter += 1
    const task: FakeTask = { id: `task-${this.counter}`, key: submission.idempotency_key, state: 'queued', accepted_at: now, updated_at: now }
    this.tasks.set(task.id, task)
    this.byKey.set(task.key, task.id)
    return this.receipt(task)
  }

  async status(taskId: string): Promise<TaskStatus> {
    this.check()
    const task = this.task(taskId)
    return { schema: AGENT_CONTRACT, kind: 'task_status', task_id: task.id, state: task.state, updated_at: task.updated_at }
  }

  async result(taskId: string): Promise<TaskResult> {
    this.check()
    const task = this.task(taskId)
    if (!task.result) throw new AdapterError('not_ready', `task is ${task.state}`)
    if (task.result.state === 'succeeded' && task.result.evidence.length === 0) {
      throw new AdapterError('evidence_missing', 'task succeeded without evidence')
    }
    return { schema: AGENT_CONTRACT, kind: 'task_result', task_id: task.id, ...task.result }
  }

  start(taskId: string): void {
    const task = this.task(taskId)
    task.state = 'running'
    task.updated_at = this.clock().toISOString()
  }

  finish(taskId: string, outcome: FakeOutcome): void {
    const task = this.task(taskId)
    const now = this.clock().toISOString()
    task.state = outcome.state
    task.updated_at = now
    task.result =
      outcome.state === 'succeeded'
        ? { state: 'succeeded', completed_at: now, ...(outcome.output ? { output: outcome.output } : {}), artifacts: outcome.artifacts ?? [], evidence: outcome.evidence }
        : { state: outcome.state, completed_at: now, artifacts: [], evidence: outcome.evidence ?? [], error: outcome.error }
  }
}
