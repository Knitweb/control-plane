import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JsonlOutbox } from '../outbox.js'
import { normalizeGithubWebhook } from '../webhook.js'

const receivedAt = new Date('2026-12-17T12:00:00.000Z')
const repository = { full_name: 'knitweb/example' }
const headSha = 'A1B2C3D4E5F60718293A4B5C6D7E8F9012345678'

test('issue events carry number, state, labels, the changed label and the payload time', () => {
  const event = normalizeGithubWebhook(
    'issues',
    'delivery-issue',
    {
      action: 'labeled',
      repository,
      sender: { login: 'octocat' },
      label: { name: 'priority:P0' },
      issue: {
        number: 6,
        state: 'open',
        updated_at: '2026-12-17T10:15:30Z',
        labels: [{ name: 'area:github' }, { name: 'priority:P0' }, { name: 'area:github' }, { id: 3 }],
      },
    },
    receivedAt,
  )
  assert.equal(event.type, 'github.issue.updated')
  assert.equal(event.subject.id, 'knitweb/example#6')
  assert.equal(event.occurred_at, '2026-12-17T10:15:30.000Z')
  assert.equal(event.occurred_at_source, 'payload')
  assert.equal(event.received_at, '2026-12-17T12:00:00.000Z')
  assert.equal(event.idempotency_key, 'github:delivery-issue')
  assert.equal(event.payload.sender, 'octocat')
  assert.equal(event.payload.number, 6)
  assert.equal(event.payload.state, 'open')
  assert.deepEqual(event.payload.labels, ['area:github', 'priority:P0'])
  assert.equal(event.payload.label, 'priority:P0')
  assert.equal('commit_sha' in event.payload, false)
})

test('pull request events carry the head commit SHA, branch and merged state', () => {
  const event = normalizeGithubWebhook(
    'pull_request',
    'delivery-pr',
    {
      action: 'closed',
      repository,
      pull_request: {
        number: 42,
        state: 'closed',
        merged: true,
        updated_at: '2026-12-17T11:00:00+01:00',
        head: { sha: headSha, ref: 'feature/x' },
        labels: [{ name: 'kind:security' }],
      },
    },
    receivedAt,
  )
  assert.equal(event.type, 'github.pull_request.updated')
  assert.equal(event.subject.id, 'knitweb/example#42')
  assert.equal(event.payload.state, 'merged')
  assert.equal(event.payload.commit_sha, headSha.toLowerCase())
  assert.deepEqual(event.provenance, [{ uri: 'https://github.com/knitweb/example', sha: headSha.toLowerCase() }])
  assert.equal(event.source.ref, 'feature/x')
  assert.deepEqual(event.payload.labels, ['kind:security'])
  // Offsets are normalised to UTC.
  assert.equal(event.occurred_at, '2026-12-17T10:00:00.000Z')
})

test('workflow runs carry head SHA, branch, conclusion and completion time', () => {
  const event = normalizeGithubWebhook(
    'workflow_run',
    'delivery-run',
    {
      action: 'completed',
      repository,
      workflow_run: {
        id: 9001,
        head_sha: headSha.toLowerCase(),
        head_branch: 'main',
        status: 'completed',
        conclusion: 'failure',
        updated_at: '2026-12-17T09:30:00Z',
      },
    },
    receivedAt,
  )
  assert.equal(event.type, 'github.workflow.completed')
  assert.equal(event.subject.id, 'knitweb/example/workflow/9001')
  assert.equal(event.payload.commit_sha, headSha.toLowerCase())
  assert.equal(event.payload.state, 'failure')
  assert.equal(event.source.ref, 'main')
  assert.equal(event.occurred_at, '2026-12-17T09:30:00.000Z')
})

test('project item events carry the project, item and changed field values', () => {
  const event = normalizeGithubWebhook(
    'projects_v2_item',
    'delivery-project',
    {
      action: 'edited',
      organization: { login: 'knitweb' },
      sender: { login: 'octocat' },
      projects_v2_item: {
        id: 136,
        node_id: 'PVTI_item',
        project_node_id: 'PVT_project',
        content_node_id: 'I_issue',
        content_type: 'Issue',
        updated_at: '2026-12-17T08:00:00Z',
        archived_at: null,
      },
      changes: {
        field_value: {
          field_node_id: 'PVTF_status',
          field_type: 'single_select',
          field_name: 'Status',
          project_number: 1,
          from: { id: 'a', name: 'Todo', color: 'GREEN' },
          to: { id: 'b', name: 'In Progress', color: 'YELLOW' },
        },
      },
    },
    receivedAt,
  )
  assert.equal(event.type, 'github.project_item.updated')
  assert.equal(event.subject.id, 'project/PVT_project/item/PVTI_item')
  assert.deepEqual(event.source, { system: 'github' })
  assert.deepEqual(event.provenance, [{ uri: 'https://github.com/orgs/knitweb/projects/1' }])
  assert.equal(event.occurred_at, '2026-12-17T08:00:00.000Z')
  assert.deepEqual(event.payload.project_item, {
    owner: 'knitweb',
    project_node_id: 'PVT_project',
    project_number: 1,
    item_node_id: 'PVTI_item',
    content_node_id: 'I_issue',
    content_type: 'Issue',
    archived: false,
    field: { node_id: 'PVTF_status', name: 'Status', type: 'single_select', from: 'Todo', to: 'In Progress' },
  })

  const cleared = normalizeGithubWebhook(
    'projects_v2_item',
    'delivery-project-2',
    {
      action: 'archived',
      projects_v2_item: { node_id: 'PVTI_item', project_node_id: 'PVT_project', archived_at: '2026-12-17T08:05:00Z' },
      changes: { field_value: { field_type: 'number', from: 3, to: null } },
    },
    receivedAt,
  )
  assert.equal(cleared.payload.project_item?.archived, true)
  assert.equal(cleared.provenance[0]?.uri, 'https://github.com/')
  assert.deepEqual(cleared.payload.project_item?.field, { type: 'number', from: 3, to: null })
})

test('events without a usable payload time fall back to receipt time with a flag', () => {
  const ping = normalizeGithubWebhook('ping', 'delivery-ping', { zen: 'Keep it logically awesome.' }, receivedAt)
  assert.equal(ping.occurred_at, '2026-12-17T12:00:00.000Z')
  assert.equal(ping.occurred_at_source, 'receipt')
  assert.equal(ping.received_at, ping.occurred_at)

  for (const updatedAt of ['yesterday', '1', '2026-13-45T00:00:00Z', '2026-12-17', 1765965600, null]) {
    const event = normalizeGithubWebhook('issues', 'delivery-bad-time', { issue: { number: 1, updated_at: updatedAt } }, receivedAt)
    assert.equal(event.occurred_at_source, 'receipt', String(updatedAt))
    assert.equal(event.occurred_at, '2026-12-17T12:00:00.000Z')
  }
})

test('malformed commit SHAs and labels are dropped instead of stored', () => {
  for (const sha of ['abc123', '0000000000000000000000000000000000000000', 'g'.repeat(40), 42]) {
    const event = normalizeGithubWebhook(
      'workflow_run',
      'delivery-bad-sha',
      { workflow_run: { id: 1, head_sha: sha } },
      receivedAt,
    )
    assert.equal(event.payload.commit_sha, undefined, String(sha))
    assert.equal(event.provenance[0]?.sha, undefined)
  }
  const event = normalizeGithubWebhook('issues', 'delivery-bad-labels', { issue: { number: 2, labels: 'bug' } }, receivedAt)
  assert.equal(event.payload.labels, undefined)
})

test('the outbox persists replay status and keeps it across a restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'control-plane-outbox-'))
  try {
    const path = join(directory, 'outbox.jsonl')
    const payload = { action: 'opened', repository, issue: { number: 1 } }
    const outbox = new JsonlOutbox(path)
    const first = await outbox.append(normalizeGithubWebhook('issues', 'restart-1', payload, receivedAt))
    assert.deepEqual({ accepted: first.accepted, replay_count: first.replay_count }, { accepted: true, replay_count: 0 })
    const replay = await outbox.append(normalizeGithubWebhook('issues', 'restart-1', payload, receivedAt))
    assert.deepEqual(replay, { accepted: false, event_id: first.event_id, replay_count: 1 })

    // A torn trailing line from a crash must not hide the stored delivery or its replays.
    await writeFile(path, `${await readFile(path, 'utf8')}{"schema":"knitweb.con`, 'utf8')
    const reopened = new JsonlOutbox(path)
    assert.equal(await reopened.size(), 1)
    const later = await reopened.append(
      normalizeGithubWebhook('issues', 'restart-1', payload, new Date('2026-12-18T00:00:00Z')),
    )
    assert.deepEqual(later, { accepted: false, event_id: first.event_id, replay_count: 2 })
    assert.equal(await reopened.size(), 1)
    assert.equal((await reopened.recent(10))[0]?.id, first.event_id)

    const lines = (await readFile(path, 'utf8')).split('\n').filter((line) => line.startsWith('{"schema":"knitweb.control.replay/v1"'))
    assert.equal(lines.length, 2)
    assert.equal(JSON.parse(lines[1] ?? '{}').received_at, '2026-12-18T00:00:00.000Z')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
