/** Runs every adapter contract suite against its in-memory fake. */
import { readFile } from 'node:fs/promises'
import { InMemoryAgentRunner } from '../adapters/agent.js'
import { InMemoryKnowledge } from '../adapters/knowledge.js'
import { InMemoryMolgang, type EngineManifest, type EngineManifestList } from '../adapters/molgang.js'
import { InMemoryNumerai, type ModelMetrics, type SubmissionStatus } from '../adapters/numerai.js'
import { InMemoryPulse } from '../adapters/pulse.js'
import { runAgentRunnerContract } from './contracts/agent.js'
import { runKnowledgeContract } from './contracts/knowledge.js'
import { runMolgangContract } from './contracts/molgang.js'
import { runNumeraiContract } from './contracts/numerai.js'
import { runPulseContract } from './contracts/pulse.js'
import { repoRoot } from './contracts/schemas.js'

async function sample<T>(name: string): Promise<T[]> {
  return JSON.parse(await readFile(new URL(`schemas/examples/${name}`, repoRoot), 'utf8')) as T[]
}

runAgentRunnerContract('in-memory agent runner', () => {
  const runner = new InMemoryAgentRunner()
  return {
    runner,
    injectFailure: (code) => runner.failNext(code),
    settle: async (taskId, outcome) => {
      runner.start(taskId)
      if (outcome === 'failed') {
        runner.finish(taskId, { state: 'failed', error: 'contract check failure' })
        return
      }
      runner.finish(taskId, {
        state: 'succeeded',
        output: { value: 2 },
        artifacts: [{ name: 'report.json', uri: 'memory://agent-runner/artifacts/report.json', sha256: '0'.repeat(64) }],
        evidence: outcome === 'succeeded' ? [{ uri: 'memory://agent-runner/logs/1' }] : [],
      })
    },
  }
})

// The Molgang and Numerai fakes are seeded with the sample payloads, so the samples, the types and
// the schemas are checked against each other.
const molgangSamples = await sample<EngineManifest | EngineManifestList>('molgang.v1.json')
const manifests = molgangSamples.filter((message): message is EngineManifest => message.kind === 'engine_manifest')

runMolgangContract('in-memory Molgang', () => {
  const reader = new InMemoryMolgang(manifests)
  const [first] = manifests
  if (!first) throw new Error('no manifest samples')
  return { reader, known: { engine: first.engine, version: first.version }, injectFailure: (code) => reader.failNext(code) }
})

const numeraiSamples = await sample<SubmissionStatus | ModelMetrics>('numerai.v1.json')

runNumeraiContract('in-memory Numerai', () => {
  const submissions = numeraiSamples.filter((message): message is SubmissionStatus => message.kind === 'submission_status')
  const metrics = numeraiSamples.filter((message): message is ModelMetrics => message.kind === 'model_metrics')
  const reader = new InMemoryNumerai({ submissions, metrics })
  const scored = metrics[0]
  const pending = submissions.find((item) => item.state === 'pending' || item.state === 'validated')
  const scoredWithoutReport = submissions.find(
    (item) => item.state === 'scored' && !metrics.some((m) => m.model_id === item.model_id && m.round === item.round),
  )
  if (!scored || !pending || !scoredWithoutReport) throw new Error('numerai samples need a scored, a pending and an unreported round')
  return {
    reader,
    scored: { model_id: scored.model_id, round: scored.round },
    pending: { model_id: pending.model_id, round: pending.round },
    scoredWithoutReport: { model_id: scoredWithoutReport.model_id, round: scoredWithoutReport.round },
    injectFailure: (code) => reader.failNext(code),
  }
})

runKnowledgeContract('in-memory knowledge store', () => {
  const store = new InMemoryKnowledge()
  return { store, injectFailure: (code) => store.failNext(code) }
})

runPulseContract('in-memory Pulse', () => {
  const reader = new InMemoryPulse()
  reader.addNode('example-node', 'molgang')
  reader.setActor('example-node', 'alice', 'pls1qexampleaddress000000000000000000000', 4200)
  reader.setLens('example-node', (query) => ({ matched_cids: query.length > 0 ? ['bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy'] : [] }))
  return {
    reader,
    known: { nodeId: 'example-node', actorId: 'alice' },
    clearLens: () => reader.setLens('example-node', undefined),
    breakLens: () =>
      reader.setLens('example-node', () => {
        throw new Error('connect ECONNREFUSED 10.0.0.9:9443 token=hunter2')
      }),
    injectFailure: (code) => reader.failNext(code),
  }
})
