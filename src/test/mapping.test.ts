import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

interface MappedIssue {
  number: number
  title: string
  state: 'open' | 'closed'
  state_reason: string | null
  disposition: string
  category: string
  current_implementation: string | null
  evidence: string[]
}

interface Mapping {
  legacy_repository: string
  current_pipeline: string
  categories: Record<string, string>
  live_submission_path: { repository: string; legacy_repository_submits: boolean }
  issues: MappedIssue[]
}

const mapping = JSON.parse(
  await readFile(new URL('../../mappings/numerai_signal-legacy.json', import.meta.url), 'utf8'),
) as Mapping

test('numerai_signal mapping covers legacy issues 1-18 exactly once', () => {
  const numbers = mapping.issues.map((issue) => issue.number).sort((a, b) => a - b)
  assert.deepEqual(numbers, Array.from({ length: 18 }, (_, index) => index + 1))
})

test('every mapped issue has a known category; open means active and closed means not', () => {
  const known = new Set(['superseded', 'stale', 'duplicate', 'rejected', 'active'])
  assert.deepEqual(new Set(Object.keys(mapping.categories)), known)
  for (const issue of mapping.issues) {
    assert.ok(known.has(issue.category), `#${issue.number}: unknown category ${issue.category}`)
    assert.equal(issue.state === 'open', issue.category === 'active', `#${issue.number}: state/category mismatch`)
  }
})

test('every mapped issue links evidence on the legacy issue itself', () => {
  for (const issue of mapping.issues) {
    assert.ok(issue.evidence.length > 0, `#${issue.number}: no evidence`)
    const prefix = `https://github.com/${mapping.legacy_repository}/issues/${issue.number}#issuecomment-`
    for (const url of issue.evidence) assert.ok(url.startsWith(prefix), `#${issue.number}: ${url}`)
  }
})

test('superseded issues name their current implementation', () => {
  for (const issue of mapping.issues.filter((entry) => entry.category === 'superseded')) {
    assert.ok(issue.current_implementation, `#${issue.number}: superseded without an implementation`)
  }
})

test('the current pipeline is the only live submission path', () => {
  assert.equal(mapping.live_submission_path.repository, mapping.current_pipeline)
  assert.equal(mapping.live_submission_path.legacy_repository_submits, false)
})
