/**
 * Contract tests for `knitweb.control.adapter.numerai/v1` (read-only). A real adapter passes these
 * with a harness that names a scored round and a round that is not scored yet.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type AdapterErrorCode, observe } from '../../adapters/contract.js'
import { NUMERAI_CONTRACT, numeraiObservations, type ModelMetrics, type NumeraiReader, type SubmissionStatus } from '../../adapters/numerai.js'
import { assertFailure, assertOk, assertStoredOnce } from './events.js'
import { validatorFor } from './schemas.js'

interface ModelRound {
  model_id: string
  round: number
}

export interface NumeraiHarness {
  reader: NumeraiReader
  /** A round that is scored and has a metrics report. */
  scored: ModelRound
  /** A round with a submission that is not scored yet. */
  pending: ModelRound
  /** A round that is scored but whose report is missing, when the source can show one. */
  scoredWithoutReport?: ModelRound
  injectFailure?: (code: AdapterErrorCode) => void
}

export function runNumeraiContract(name: string, setup: () => NumeraiHarness | Promise<NumeraiHarness>): void {
  const validate = validatorFor(NUMERAI_CONTRACT)
  const read = <T extends SubmissionStatus | ModelMetrics>(harness: NumeraiHarness, operation: string, at: ModelRound, call: () => Promise<T>) =>
    observe(harness.reader.info(), operation, { kind: 'numerai.model_round', id: `${at.model_id}/round/${at.round}` }, call, numeraiObservations, { validate })

  test(`${name}: info names the Numerai contract`, async () => {
    const { reader } = await setup()
    assert.equal(reader.info().system, 'numerai')
    assert.equal(reader.info().contract, NUMERAI_CONTRACT)
  })

  test(`${name}: submission status is valid and stored once when seen twice`, async () => {
    const harness = await setup()
    const { model_id, round } = harness.scored
    const first = await read(harness, 'submission_status', harness.scored, () => harness.reader.submissionStatus(model_id, round))
    const second = await read(harness, 'submission_status', harness.scored, () => harness.reader.submissionStatus(model_id, round))
    const status = assertOk(first, 'numerai')
    assert.deepEqual([status.model_id, status.round, status.state], [model_id, round, 'scored'])
    assert.equal(first.events[0]?.type, 'numerai.submission.updated')
    await assertStoredOnce(first.events, second.events)
  })

  test(`${name}: metrics of a scored round carry their report as provenance`, async () => {
    const harness = await setup()
    const { model_id, round } = harness.scored
    const first = await read(harness, 'model_metrics', harness.scored, () => harness.reader.modelMetrics(model_id, round))
    const metrics = assertOk(first, 'numerai')
    assert.ok(metrics.metrics.length > 0)
    assert.ok(first.events[0]?.provenance.some((ref) => ref.uri === metrics.report.uri && ref.sha === metrics.report.sha))
    const second = await read(harness, 'model_metrics', harness.scored, () => harness.reader.modelMetrics(model_id, round))
    await assertStoredOnce(first.events, second.events)
  })

  test(`${name}: metrics of a round that is not scored yet are Waiting for Evidence`, async () => {
    const harness = await setup()
    const { model_id, round } = harness.pending
    const observed = await read(harness, 'model_metrics', harness.pending, () => harness.reader.modelMetrics(model_id, round))
    assertFailure(observed, 'numerai', 'waiting_for_evidence', 'not_ready')
  })

  test(`${name}: a scored round without a report is Waiting for Evidence`, async (t) => {
    const harness = await setup()
    const at = harness.scoredWithoutReport
    if (!at) return t.skip('harness has no scored round without a report')
    const observed = await read(harness, 'model_metrics', at, () => harness.reader.modelMetrics(at.model_id, at.round))
    assertFailure(observed, 'numerai', 'waiting_for_evidence', 'evidence_missing')
  })

  test(`${name}: an unknown model is Blocked`, async () => {
    const harness = await setup()
    const at = { model_id: 'no-such-model', round: 1 }
    assertFailure(await read(harness, 'submission_status', at, () => harness.reader.submissionStatus(at.model_id, at.round)), 'numerai', 'blocked', 'not_found')
  })

  test(`${name}: an unreachable source is Blocked, without throwing`, async (t) => {
    const harness = await setup()
    if (!harness.injectFailure) return t.skip('harness cannot inject failures')
    harness.injectFailure('unauthorized')
    const { model_id, round } = harness.scored
    assertFailure(await read(harness, 'submission_status', harness.scored, () => harness.reader.submissionStatus(model_id, round)), 'numerai', 'blocked', 'unauthorized')
  })
}
