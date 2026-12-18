/**
 * Contract tests for `knitweb.control.adapter.agent/v1`. A real agent runner adapter passes these
 * by calling `runAgentRunnerContract` with its own harness. Tests whose hook a harness lacks are skipped.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AGENT_CONTRACT,
  agentObservations,
  type AgentRunner,
  type TaskReceipt,
  type TaskResult,
  type TaskStatus,
  type TaskSubmission,
} from '../../adapters/agent.js'
import { type AdapterErrorCode, observe } from '../../adapters/contract.js'
import { assertFailure, assertOk, assertStoredOnce } from './events.js'
import { assertValid, validatorFor } from './schemas.js'

export interface AgentHarness {
  runner: AgentRunner
  /** Drives a task to a final state. */
  settle?: (taskId: string, outcome: 'succeeded' | 'failed' | 'succeeded_without_evidence') => Promise<void>
  /** Makes the next call fail with `code`, e.g. by pointing at a closed port for `unavailable`. */
  injectFailure?: (code: AdapterErrorCode) => void
}

let counter = 0
function submission(key = `contract-${process.pid}-${Date.now()}-${++counter}`): TaskSubmission {
  return {
    schema: AGENT_CONTRACT,
    kind: 'task_submission',
    idempotency_key: key,
    task_type: 'contract-check',
    input: { value: 1 },
    requested_at: new Date().toISOString(),
  }
}

export function runAgentRunnerContract(name: string, setup: () => AgentHarness | Promise<AgentHarness>): void {
  const validate = validatorFor(AGENT_CONTRACT)
  const read = <T extends TaskReceipt | TaskStatus | TaskResult>(harness: AgentHarness, operation: string, taskId: string, call: () => Promise<T>) =>
    observe(harness.runner.info(), operation, { kind: 'agent.task', id: taskId }, call, agentObservations, { validate })

  test(`${name}: info names the agent contract`, async () => {
    const { runner } = await setup()
    assert.equal(runner.info().system, 'agent')
    assert.equal(runner.info().contract, AGENT_CONTRACT)
  })

  test(`${name}: submit returns a valid receipt, and the same idempotency key returns the same task`, async () => {
    const { runner } = await setup()
    const task = submission()
    const first = await runner.submit(task)
    assertValid(first)
    assert.equal(first.idempotency_key, task.idempotency_key)
    const again = await runner.submit(task)
    assert.equal(again.task_id, first.task_id)
    const other = await runner.submit(submission())
    assert.notEqual(other.task_id, first.task_id)
  })

  test(`${name}: status emits a valid agent.task.updated event that is stored once when seen twice`, async () => {
    const harness = await setup()
    const { task_id } = await harness.runner.submit(submission())
    const first = await read(harness, 'status', task_id, () => harness.runner.status(task_id))
    const second = await read(harness, 'status', task_id, () => harness.runner.status(task_id))
    assert.equal(assertOk(first, 'agent').task_id, task_id)
    assert.equal(first.events[0]?.type, 'agent.task.updated')
    await assertStoredOnce(first.events, second.events)
  })

  test(`${name}: status of an unknown task is Blocked`, async () => {
    const harness = await setup()
    const observed = await read(harness, 'status', 'no-such-task', () => harness.runner.status('no-such-task'))
    assertFailure(observed, 'agent', 'blocked', 'not_found')
  })

  test(`${name}: a result before the task finishes is Waiting for Evidence`, async () => {
    const harness = await setup()
    const { task_id } = await harness.runner.submit(submission())
    const observed = await read(harness, 'result', task_id, () => harness.runner.result(task_id))
    assertFailure(observed, 'agent', 'waiting_for_evidence', 'not_ready')
  })

  test(`${name}: a succeeded result carries evidence, which becomes event provenance`, async (t) => {
    const harness = await setup()
    if (!harness.settle) return t.skip('harness cannot settle tasks')
    const { task_id } = await harness.runner.submit(submission())
    await harness.settle(task_id, 'succeeded')
    const observed = await read(harness, 'result', task_id, () => harness.runner.result(task_id))
    const result = assertOk(observed, 'agent')
    assert.equal(result.state, 'succeeded')
    assert.ok(result.evidence.length > 0)
    const provenance = observed.events[0]?.provenance.map((ref) => ref.uri) ?? []
    for (const ref of result.evidence) assert.ok(provenance.includes(ref.uri), `provenance has ${ref.uri}`)
    const status = assertOk(await read(harness, 'status', task_id, () => harness.runner.status(task_id)), 'agent')
    assert.equal(status.state, 'succeeded')
  })

  test(`${name}: a success without evidence is Waiting for Evidence`, async (t) => {
    const harness = await setup()
    if (!harness.settle) return t.skip('harness cannot settle tasks')
    const { task_id } = await harness.runner.submit(submission())
    await harness.settle(task_id, 'succeeded_without_evidence')
    const observed = await read(harness, 'result', task_id, () => harness.runner.result(task_id))
    assertFailure(observed, 'agent', 'waiting_for_evidence', 'evidence_missing')
  })

  test(`${name}: a failed task returns a valid result with its error`, async (t) => {
    const harness = await setup()
    if (!harness.settle) return t.skip('harness cannot settle tasks')
    const { task_id } = await harness.runner.submit(submission())
    await harness.settle(task_id, 'failed')
    const result = assertOk(await read(harness, 'result', task_id, () => harness.runner.result(task_id)), 'agent')
    assert.equal(result.state, 'failed')
    assert.ok(result.error)
  })

  test(`${name}: an unreachable runner is Blocked, without throwing`, async (t) => {
    const harness = await setup()
    if (!harness.injectFailure) return t.skip('harness cannot inject failures')
    harness.injectFailure('unavailable')
    const observed = await read(harness, 'status', 'any-task', () => harness.runner.status('any-task'))
    assertFailure(observed, 'agent', 'blocked', 'unavailable')
  })
}
